import { TooneMilestone } from "../../Scripts/TooneMilestone"
import { lensVector } from "../../Scripts/SurfaceDetector"
import { spatialRotation } from "../../Scripts/SpatialVisuals"
import { add, subtract, scale, dot, unit, point, cross, wallFrame,
  SurfaceHit, SurfaceSettings, WallFrame, Point3 } from "../../Scripts/SurfaceValidator"

interface WallGrid { frame: WallFrame; cells: Set<string>; supports: Point3[]; samples: number }
interface TileRecord { object: SceneObject; center: Point3; grid: WallGrid; key: string; started: number }

/** Decorative planes are independent of the theatre's strict footprint validator. */
@component
export class FacadeDiscovery extends BaseScriptComponent {
  @input placement: TooneMilestone
  @input tilePrefab: ObjectPrefab
  @input tileSize: number = 40
  @input maxTiles: number = 80
  @input maxWalls: number = 6
  @input queryInterval: number = 0.06
  @input @hint("Minimum seconds between gaze-driven clusters.")
  revealInterval: number = 0.08
  @input @hint("Reliable wall hits needed to establish a decorative plane. Theatre validation is unchanged.")
  requiredSurfaceSamples: number = 1
  @input @hint("Allowed wall depth noise in centimetres.")
  surfaceTolerance: number = 25
  @input @hint("Neighbor radius in grid cells. 1 produces a five-tile cross.")
  neighborRadius: number = 1
  @input @hint("Maximum extrapolation from a measured point, in centimetres.")
  extrapolationDistance: number = 160
  @input appearanceSeconds: number = 0.18
  @input staggerSeconds: number = 0.025

  private grids: WallGrid[] = []
  private meshes: Map<number, RenderMesh> = new Map()
  private tiles: TileRecord[] = []
  private busyUntil = 0
  private request = 0
  private nextQuery = 0
  private nextReveal = 0
  private lastObservation = -Infinity
  private session = -1
  private reservation: WallFrame | null = null
  private size = 40

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      this.size = Math.max(15,Math.min(100,this.tileSize))
      if (this.placement && this.tilePrefab) this.placement.registerFacadeDiscovery()
      else print("[Facade] Missing placement or tile prefab")
    })
    this.createEvent("LateUpdateEvent").bind(() => this.tick())
    this.createEvent("OnDestroyEvent").bind(() => this.clear())
  }

  getRevealedTileCount(): number { return this.tiles.length }

  private clear(): void {
    this.request++
    this.tiles.forEach(tile => tile.object.destroy())
    this.tiles = []; this.grids = []; this.reservation = null
    this.busyUntil = 0; this.lastObservation = -Infinity
    this.nextQuery = 0; this.nextReveal = 0
  }

  private tick(): void {
    if (!this.placement || !this.tilePrefab) return
    const session = this.placement.getFacadeSession()
    if (session !== this.session) { this.clear(); this.session = session }
    const settings = this.placement.getDiscoverySettings()
    if (!settings) return
    const now = getTime()
    const tracked = this.placement.isDiscoveryTracked()
    const reservation = this.placement.getFacadeReservation()
    if (reservation !== this.reservation) {
      this.reservation = reservation
      // Only clear tiles intersecting the final strict footprint; preserve every surrounding tile.
      this.tiles = this.tiles.filter(tile => {
        if (!this.overlapsTheatre(tile.center,tile.grid.frame,settings)) return true
        tile.object.destroy()
        return false // keep its cell reserved so it cannot respawn over the theatre
      })
    }
    let visible = 0
    for (const tile of this.tiles) {
      tile.object.enabled = tracked && now >= tile.started
      if (!tile.object.enabled) continue
      const t = Math.min(1,Math.max(0,(now-tile.started)/Math.max(.05,this.appearanceSeconds)))
      const remaining = Math.pow(1-t,3)
      if (t < 1 || now-tile.started < this.appearanceSeconds+.1) {
        tile.object.getTransform().setWorldPosition(lensVector(add(tile.center,scale(tile.grid.frame.normal,.8+2.2*remaining))))
      }
      if (t >= 1) visible++
    }
    this.placement.reportFacadeVisible(visible)
    if (!tracked) { this.request++; this.busyUntil = 0; return }
    const camera = this.placement.tracking.getSceneObject().getTransform()
    const start = camera.getWorldPosition(), direction = camera.back
    // Reuse the theatre's center samples before placement: no competing World Query session.
    const observation = this.placement.getFacadeObservation()
    if (observation && observation.time > this.lastObservation) {
      this.lastObservation = observation.time
      if (now-observation.time < .5) this.observe(observation.hit,start,settings)
    }
    if (now >= this.nextReveal) this.paintGaze(start,direction,settings,now)
    // After locking, the same service remains available for discovering additional walls.
    if (!reservation || now < this.nextQuery || now < this.busyUntil) return
    const token = ++this.request
    this.busyUntil = now+1
    const accepted = this.placement.queryFacadeSurface({start,end:add(start,scale(direction,settings.maxDistance+150))},hit => {
      if (token !== this.request) return
      this.busyUntil = 0
      if (this.placement.isDiscoveryTracked()) this.observe(hit,start,settings)
    })
    if (!accepted) this.busyUntil = 0
    this.nextQuery = now+Math.max(.03,this.queryInterval)
  }

  private observe(hit: SurfaceHit | null, viewer: Point3, settings: SurfaceSettings): void {
    if (!hit || hit.classification === "other") return
    const n = unit(hit.normal)
    if (!n || Math.abs(n.y) > .75) return
    const distance = Math.hypot(hit.position.x-viewer.x,hit.position.y-viewer.y,hit.position.z-viewer.z)
    if (!Number.isFinite(distance) || distance < 25 || distance > settings.maxDistance+150) return
    const observed = wallFrame(hit,viewer)
    if (!observed) return
    // Flatten noisy wall normals; never change a grid after its first observation.
    observed.normal = unit(point(observed.normal.x,0,observed.normal.z))!
    observed.right = cross(point(0,1,0),observed.normal)
    observed.up = point(0,1,0)
    const tolerance = Math.max(1,this.surfaceTolerance)
    let grid = this.grids.find(g => dot(g.frame.normal,observed.normal) > .7 &&
      Math.abs(dot(subtract(hit.position,g.frame.center),g.frame.normal)) <= tolerance)
    if (!grid) {
      if (this.grids.length >= Math.max(1,Math.min(12,this.maxWalls))) return
      grid = {frame:observed,cells:new Set<string>(),supports:[],samples:0}
      this.grids.push(grid)
    }
    grid.samples++
    // Keep bounded spatial evidence, not merely the last hit (looking back must still work).
    if (!grid.supports.some(p => Math.hypot(p.x-hit.position.x,p.y-hit.position.y,p.z-hit.position.z)<this.size/2)) {
      if (grid.supports.length < 128) grid.supports.push({...hit.position})
    }
  }

  private paintGaze(start: Point3, direction: Point3, settings: SurfaceSettings, now: number): void {
    const limit = Math.max(1,Math.min(160,this.maxTiles))
    if (this.tiles.length >= limit) return
    let selected: {grid: WallGrid; target: Point3; distance:number} | null = null
    const reach = Math.max(this.size,Math.min(600,this.extrapolationDistance))
    for (const grid of this.grids) {
      if (grid.samples < Math.max(1,Math.round(this.requiredSurfaceSamples))) continue
      const denominator = dot(direction,grid.frame.normal)
      if (denominator > -.15) continue
      const distance = dot(subtract(grid.frame.center,start),grid.frame.normal)/denominator
      if (distance < 25 || distance > settings.maxDistance+150) continue
      const target = add(start,scale(direction,distance))
      if (!grid.supports.some(p => Math.hypot(p.x-target.x,p.y-target.y,p.z-target.z) <= reach)) continue
      if (!selected || distance < selected.distance) selected = {grid,target,distance}
    }
    if (!selected) return
    const {grid,target} = selected
    const offset = subtract(target,grid.frame.center)
    const x = Math.round(dot(offset,grid.frame.right)/this.size)
    const y = Math.round(dot(offset,grid.frame.up)/this.size)
    const radius = Math.max(0,Math.min(3,Math.round(this.neighborRadius)))
    let spawned = 0
    // Center-out diamond; at most nine instances per interval prevents frame spikes.
    for (let ring=0; ring<=radius; ring++) for (let dy=-ring; dy<=ring; dy++) for (let dx=-ring; dx<=ring; dx++) {
      if (Math.abs(dx)+Math.abs(dy) !== ring || spawned>=9 || this.tiles.length>=limit) continue
      const cx=x+dx, cy=y+dy, key=cx+":"+cy
      if (grid.cells.has(key)) continue
      const center=add(grid.frame.center,add(scale(grid.frame.right,cx*this.size),scale(grid.frame.up,cy*this.size)))
      if (!grid.supports.some(p => Math.hypot(p.x-center.x,p.y-center.y,p.z-center.z)<=reach)) continue
      if (this.overlapsTheatre(center,grid.frame,settings)) continue
      this.spawn(grid,key,center,cx,cy,now+spawned*Math.max(0,Math.min(.1,this.staggerSeconds)))
      spawned++
    }
    this.nextReveal=now+Math.max(.03,this.revealInterval)
  }

  private overlapsTheatre(center: Point3, frame: WallFrame, settings: SurfaceSettings): boolean {
    const theatre=this.reservation
    if (!theatre) return false
    const offset=subtract(center,theatre.center), half=this.size/2
    const extent=(axis:Point3)=>half*(Math.abs(dot(frame.right,axis))+Math.abs(dot(frame.up,axis)))
    return Math.abs(dot(offset,theatre.normal))<extent(theatre.normal)+Math.max(10,this.placement.theatreDepth) &&
      Math.abs(dot(offset,theatre.right))<settings.width/2+extent(theatre.right)+2 &&
      Math.abs(dot(offset,theatre.up))<settings.height/2+extent(theatre.up)+2
  }

  private spawn(grid:WallGrid,key:string,center:Point3,x:number,y:number,started:number):void {
    grid.cells.add(key)
    const object=this.tilePrefab.instantiate(this.sceneObject)
    object.name="Brussels Facade "+this.grids.indexOf(grid)+" "+key
    object.layer=this.placement.getSceneObject().layer
    const column=((x%6)+6)%6, row=y<=0?(y===0&&column===0?0:1):2+((y-1)%2)
    object.getComponent("Component.RenderMeshVisual").mesh=this.mesh(row*6+column)
    const transform=object.getTransform()
    transform.setWorldRotation(spatialRotation(grid.frame))
    transform.setWorldScale(new vec3(this.size,this.size,1))
    transform.setWorldPosition(lensVector(add(center,scale(grid.frame.normal,3))))
    object.enabled=false
    this.tiles.push({object,center,grid,key,started})
  }

  private mesh(variant: number): RenderMesh {
    const cached = this.meshes.get(variant)
    if (cached) return cached
    const column = variant%6, row = Math.floor(variant/6)
    // Half-texel inset prevents adjacent atlas cells bleeding into the front face.
    const u0 = column/6+.5/1536, u1 = (column+1)/6-.5/1536
    const v0 = 1-(row+1)/4+.5/1024, v1 = 1-row/4-.5/1024
    const vertices: number[] = [], indices: number[] = []
    const face = (p: number[][], uv: number[][]) => {
      const first = vertices.length/5
      p.forEach((v,i) => vertices.push(...v,...uv[i]))
      indices.push(first,first+1,first+2,first,first+2,first+3)
    }
    const uv = [[u0,v0],[u1,v0],[u1,v1],[u0,v1]]
    const edge = [[u0,v0],[u0,v0],[u0,v1],[u0,v1]]
    face([[-.5,-.5,.25],[.5,-.5,.25],[.5,.5,.25],[-.5,.5,.25]],uv)
    face([[.5,-.5,-.25],[-.5,-.5,-.25],[-.5,.5,-.25],[.5,.5,-.25]],uv)
    face([[.5,-.5,.25],[.5,-.5,-.25],[.5,.5,-.25],[.5,.5,.25]],edge)
    face([[-.5,-.5,-.25],[-.5,-.5,.25],[-.5,.5,.25],[-.5,.5,-.25]],edge)
    face([[-.5,.5,.25],[.5,.5,.25],[.5,.5,-.25],[-.5,.5,-.25]],edge)
    face([[-.5,-.5,-.25],[.5,-.5,-.25],[.5,-.5,.25],[-.5,-.5,.25]],edge)
    const builder = new MeshBuilder([{name:"position",components:3},{name:"texture0",components:2}])
    builder.topology = MeshTopology.Triangles; builder.indexType = MeshIndexType.UInt16
    builder.appendVerticesInterleaved(vertices); builder.appendIndices(indices)
    const mesh = builder.getMesh(); builder.updateMesh(); this.meshes.set(variant,mesh)
    return mesh
  }
}
