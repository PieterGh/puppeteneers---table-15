import { TooneMilestone } from "../../Scripts/TooneMilestone"
import { lensVector } from "../../Scripts/SurfaceDetector"
import { spatialRotation } from "../../Scripts/SpatialVisuals"
import { add, subtract, scale, dot, unit, point, cross, wallFrame,
  SurfaceHit, SurfaceSettings, WallFrame, Point3 } from "../../Scripts/SurfaceValidator"

interface WallGrid { frame: WallFrame; cells: Set<string>; supports: Point3[]; samples: number }
interface TileRecord { object: SceneObject; center: Point3; grid: WallGrid; key: string; started: number }
interface BurstPiece { tile: TileRecord; rotation: quat; size: vec3; direction: Point3; spin: number }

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
  @input @hint("Seconds of playful shaking before the cardboard flies out.")
  breakthroughShakeSeconds: number = 0.22
  @input @hint("Seconds for cardboard to fly out, turn and disappear.")
  breakthroughBurstSeconds: number = 0.65
  @input @hint("Outward travel in centimetres; no physics bodies are used.")
  breakthroughDistance: number = 35
  @input @hint("Maximum tile instances created in one frame, including reveal filler.")
  generationPerFrame: number = 5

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
  private burst: BurstPiece[] = []
  private burstStarted = -1
  private burstElapsed = 0
  private burstLastTime = 0
  private filler: {x:number;y:number}[] = []
  private fillerGrid: WallGrid | null = null
  private createdThisFrame = 0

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
    this.burst.forEach(piece => piece.tile.object.destroy())
    this.burst = []; this.filler = []; this.fillerGrid = null; this.burstStarted = -1
    this.burstElapsed = 0; this.burstLastTime = 0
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
    this.createdThisFrame = 0
    const tracked = this.placement.isDiscoveryTracked()
    const reservation = this.placement.getFacadeReservation()
    if (reservation !== this.reservation) {
      this.reservation = reservation
      // Move only overlapping tiles into the breakthrough animation. Never move surrounding scenery.
      this.tiles = this.tiles.filter(tile => {
        if (!this.overlapsTheatre(tile.center,tile.grid.frame,settings)) return true
        this.addBurstPiece(tile)
        return false // keep its cell reserved so it cannot respawn over the theatre
      })
      if (reservation) {
        this.burstStarted = now; this.burstLastTime = now; this.burstElapsed = 0
        if (this.burst.length === 0) {
          this.fillerGrid = {frame:reservation,cells:new Set<string>(),supports:[reservation.center],samples:1}
          // A bounded 3x3 decorative cover, created over multiple frames if necessary.
          for (let y=-1;y<=1;y++) for (let x=-1;x<=1;x++) this.filler.push({x,y})
        }
      }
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
    this.updateBreakthrough(now,tracked,settings)
    if (!tracked) return
    const rectangle = this.placement.getFacadeRectangle()
    if (rectangle && now >= this.nextReveal) this.paintRectangle(rectangle,settings,now)
  }

  private paintRectangle(rectangle: {frame:WallFrame;width:number;height:number}, settings:SurfaceSettings, now:number):void {
    const limit=Math.max(1,Math.min(160,this.maxTiles))
    if (this.tiles.length>=limit) return
    const frame=rectangle.frame
    // Reuse a nearby stamping grid solely for deduplication. No rectangle is rejected.
    let grid=this.grids.find(g => dot(g.frame.normal,frame.normal)>.98 &&
      Math.abs(dot(subtract(frame.center,g.frame.center),g.frame.normal))<this.size*.5)
    if (!grid) {
      grid={frame:{center:{...frame.center},normal:{...frame.normal},right:{...frame.right},up:{...frame.up}},
        cells:new Set<string>(),supports:[],samples:1}
      this.grids.push(grid)
    }
    const offset=subtract(frame.center,grid.frame.center)
    const x=Math.round(dot(offset,grid.frame.right)/this.size)
    const y=Math.round(dot(offset,grid.frame.up)/this.size)
    // The rectangle's real dimensions determine the stamp footprint.
    const halfColumns=Math.max(0,Math.floor((rectangle.width/this.size-1)/2))
    const halfRows=Math.max(0,Math.floor((rectangle.height/this.size-1)/2))
    const radius=Math.min(8,Math.max(halfColumns,halfRows))
    let spawned=0
    for(let ring=0;ring<=radius;ring++) for(let dy=-ring;dy<=ring;dy++) for(let dx=-ring;dx<=ring;dx++){
      if(Math.max(Math.abs(dx),Math.abs(dy))!==ring || Math.abs(dx)>halfColumns || Math.abs(dy)>halfRows) continue
      if(this.createdThisFrame>=Math.max(1,Math.min(9,this.generationPerFrame)) || this.tiles.length>=limit) break
      const cx=x+dx,cy=y+dy,key=cx+":"+cy
      if(grid.cells.has(key)) continue
      const center=add(grid.frame.center,add(scale(grid.frame.right,cx*this.size),scale(grid.frame.up,cy*this.size)))
      // Avoid duplicate stamps when a noisy rectangle produces a neighboring grid.
      if(this.tiles.some(t => dot(t.grid.frame.normal,frame.normal)>.9 &&
        Math.hypot(t.center.x-center.x,t.center.y-center.y,t.center.z-center.z)<this.size*.7)) continue
      if(this.overlapsTheatre(center,grid.frame,settings)) continue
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
    this.createdThisFrame++
    grid.cells.add(key)
    const object=this.tilePrefab.instantiate(this.sceneObject)
    object.name="Brussels Facade "+this.grids.indexOf(grid)+" "+key
    object.layer=this.placement.getSceneObject().layer
    const column=((x%6)+6)%6, row=y<=0?(y===0&&column===0?0:1):2+((y-1)%2)
    object.getComponent("Component.RenderMeshVisual").mesh=this.mesh(row*6+column)
    const transform=object.getTransform()
    transform.setWorldRotation(quat.lookAt(lensVector(grid.frame.normal),lensVector(grid.frame.up)))
    transform.setWorldScale(new vec3(this.size,this.size,1))
    transform.setWorldPosition(lensVector(add(center,scale(grid.frame.normal,3))))
    object.enabled=false
    this.tiles.push({object,center,grid,key,started})
  }

  private addBurstPiece(tile: TileRecord): void {
    const frame = this.reservation!
    const offset = subtract(tile.center,frame.center)
    let sideways = unit(add(scale(frame.right,dot(offset,frame.right)),scale(frame.up,dot(offset,frame.up))))
    if (!sideways) sideways = frame.up
    const transform = tile.object.getTransform()
    this.burst.push({tile,rotation:transform.getWorldRotation(),size:transform.getWorldScale(),
      direction:add(scale(frame.normal,.8),scale(sideways,.7)),spin:this.burst.length%2===0?1:-1})
  }

  private updateBreakthrough(now:number,tracked:boolean,settings:SurfaceSettings):void {
    if (this.burstStarted<0) return
    const delta = Math.min(.1,Math.max(0,now-this.burstLastTime))
    this.burstLastTime = now
    this.burst.forEach(p => { p.tile.object.enabled=tracked })
    if (!tracked) return
    const cap=Math.max(1,Math.min(9,this.generationPerFrame))
    while (this.filler.length && this.createdThisFrame<cap) {
      const cell=this.filler.shift()!, grid=this.fillerGrid!
      const coverSize=Math.max(settings.width,settings.height)/3
      const center=add(grid.frame.center,add(scale(grid.frame.right,cell.x*coverSize),scale(grid.frame.up,cell.y*coverSize)))
      this.spawn(grid,"cover:"+cell.x+":"+cell.y,center,cell.x,cell.y,now)
      const tile=this.tiles.pop()!
      tile.object.getTransform().setWorldScale(new vec3(coverSize,coverSize,1))
      this.addBurstPiece(tile)
    }
    // Start the shake only once every fallback cover tile is present.
    if (!this.filler.length) this.burstElapsed+=delta
    const shake=Math.max(.08,this.breakthroughShakeSeconds)
    const duration=Math.max(.15,this.breakthroughBurstSeconds)
    const t=Math.max(0,Math.min(1,(this.burstElapsed-shake)/duration))
    for (const piece of this.burst) {
      const tile=piece.tile, transform=tile.object.getTransform()
      tile.object.enabled=true
      const wobble=this.burstElapsed<shake ? Math.sin(this.burstElapsed*65)*1.1 : 0
      const travel=(1-Math.pow(1-t,2))*Math.max(5,Math.min(100,this.breakthroughDistance))
      transform.setWorldPosition(lensVector(add(tile.center,add(scale(tile.grid.frame.normal,.8+wobble),scale(piece.direction,travel)))))
      transform.setWorldRotation(quat.angleAxis(piece.spin*(wobble*.04+t*2.6),lensVector(tile.grid.frame.up)).multiply(piece.rotation))
      const shrink=1-Math.pow(t,3)
      transform.setWorldScale(piece.size.uniformScale(Math.max(.001,shrink)))
    }
    if (t>=1) {
      this.burst.forEach(piece=>piece.tile.object.destroy())
      this.burst=[];this.fillerGrid=null;this.burstStarted=-1
      this.placement.reportFacadeBreakthroughComplete()
    }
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
