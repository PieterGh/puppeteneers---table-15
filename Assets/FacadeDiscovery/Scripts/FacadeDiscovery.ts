import { TooneMilestone } from "../../Scripts/TooneMilestone"
import { lensVector } from "../../Scripts/SurfaceDetector"
import { spatialRotation } from "../../Scripts/SpatialVisuals"
import {
  add, subtract, scale, dot, unit, point, cross, wallFrame, rejectCandidate,
  evaluateSample, SurfaceHit, SurfaceSettings, WallFrame, Point3,
} from "../../Scripts/SurfaceValidator"

interface WallGrid { frame: WallFrame; cells: Set<string> }
interface PendingCell { grid: WallGrid; key: string; center: Point3; x: number; y: number; sample: number; started: number }
interface TileMotion { object: SceneObject; center: Point3; normal: Point3; started: number }

/** Persistent for this Lens session. All surface samples use the existing placement query service. */
@component
export class FacadeDiscovery extends BaseScriptComponent {
  @input placement: TooneMilestone
  @input tilePrefab: ObjectPrefab
  @input tileSize: number = 40
  @input maxTiles: number = 80
  @input maxWalls: number = 6
  @input queryInterval: number = 0.06
  @input revealInterval: number = 0.3
  @input appearanceSeconds: number = 0.35

  private grids: WallGrid[] = []
  private meshes: Map<number, RenderMesh> = new Map()
  private tiles: SceneObject[] = []
  private motions: TileMotion[] = []
  private pending: PendingCell | null = null
  private busyUntil = 0
  private request = 0
  private nextQuery = 0
  private nextReveal = 0
  private anchor: SceneObject | null = null
  private anchorPosition: Point3 | null = null
  private theatreFrame: WallFrame | null = null
  private size = 40
  private hidden = false

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      this.size = Math.max(15, Math.min(100, this.tileSize))
      if (!this.placement || !this.tilePrefab) print("[Facade] Missing placement or tile prefab")
    })
    this.createEvent("LateUpdateEvent").bind(() => this.tick())
    this.createEvent("OnDestroyEvent").bind(() => this.clear())
  }

  getRevealedTileCount(): number { return this.tiles.length }

  private clear(): void {
    this.request++
    this.tiles.forEach(tile => tile.destroy())
    this.tiles = []; this.grids = []; this.motions = []; this.pending = null
    this.anchor = null; this.anchorPosition = null; this.theatreFrame = null; this.busyUntil = 0
  }

  private frameOf(object: SceneObject): WallFrame {
    const t = object.getTransform()
    const normal = t.getWorldRotation().multiplyVec3(vec3.forward())
    const right = unit(cross(point(0, 1, 0), normal))!
    return { center: t.getWorldPosition(), normal, right, up: cross(normal, right) }
  }

  private tick(): void {
    if (!this.placement || !this.tilePrefab) return
    const placed = this.placement.getPlacedObject()
    if (!placed) { if (this.anchor) this.clear(); return }
    const position = placed.getTransform().getWorldPosition()
    if (this.anchor !== placed || !this.anchorPosition ||
        Math.hypot(position.x-this.anchorPosition.x, position.y-this.anchorPosition.y, position.z-this.anchorPosition.z) > 1) {
      this.clear()
      this.anchor = placed; this.anchorPosition = point(position.x, position.y, position.z)
      this.theatreFrame = this.frameOf(placed)
      this.grids.push({ frame: this.theatreFrame, cells: new Set<string>() })
    }
    const tracked = this.placement.isDiscoveryTracked()
    if (this.hidden === tracked) {
      this.hidden = !tracked
      this.tiles.forEach(tile => { tile.enabled = tracked })
    }
    if (!tracked) { this.pending = null; this.request++; this.busyUntil = 0; return }
    const now = getTime()
    this.animate(now)
    if (this.tiles.length >= Math.max(1, Math.min(160, this.maxTiles)) || now < this.nextQuery || now < this.nextReveal) return
    if (this.busyUntil > now) return
    if (this.busyUntil !== 0) { this.request++; this.pending = null; this.busyUntil = 0 }
    if (this.pending && now - this.pending.started > 1.5) this.pending = null
    const camera = this.placement.tracking.getSceneObject().getTransform()
    const start = camera.getWorldPosition()
    const settings = this.placement.getDiscoverySettings()
    if (!settings) return
    const pending = this.pending
    let end: Point3
    if (pending) {
      // Center and four inset corners: never extrapolate a whole tile from just one ray hit.
      const offsets = [[0,0],[-.48,-.48],[.48,-.48],[.48,.48],[-.48,.48]]
      const o = offsets[pending.sample]
      const target = add(pending.center, add(scale(pending.grid.frame.right, o[0]*this.size), scale(pending.grid.frame.up,o[1]*this.size)))
      const direction = unit(subtract(target,start))
      if (!direction) { this.pending = null; return }
      end = add(target,scale(direction,30))
    } else end = add(start,scale(camera.back,settings.maxDistance + 50))
    const token = ++this.request
    this.busyUntil = now + 1
    const accepted = this.placement.queryFacadeSurface({start,end}, hit => {
      if (token !== this.request) return
      this.busyUntil = 0
      if (!this.placement.isDiscoveryTracked() || this.placement.getPlacedObject() !== this.anchor) return
      if (pending) this.validateCell(pending,hit,settings)
      else this.observe(hit,start,settings)
    })
    if (!accepted) this.busyUntil = 0
    this.nextQuery = now + Math.max(.04,this.queryInterval)
  }

  private observe(hit: SurfaceHit | null, viewer: Point3, settings: SurfaceSettings): void {
    if (!hit || rejectCandidate(hit,viewer,settings)) return
    const observed = wallFrame(hit,viewer)
    if (!observed) return
    let grid = this.grids.find(g => dot(g.frame.normal,observed.normal) > .985 &&
      Math.abs(dot(subtract(hit.position,g.frame.center),g.frame.normal)) <= settings.maxDeviation)
    if (!grid) {
      if (this.grids.length >= Math.max(1,Math.min(12,this.maxWalls))) return
      grid = { frame: observed, cells: new Set<string>() }
      this.grids.push(grid)
    }
    const offset = subtract(hit.position,grid.frame.center)
    const x = Math.round(dot(offset,grid.frame.right)/this.size)
    const y = Math.round(dot(offset,grid.frame.up)/this.size)
    const key = x + ":" + y
    if (grid.cells.has(key)) return
    const center = add(grid.frame.center,add(scale(grid.frame.right,x*this.size),scale(grid.frame.up,y*this.size)))
    if (this.overlapsTheatre(center,grid.frame,settings)) return
    this.pending = {grid,key,center,x,y,sample:0,started:getTime()}
  }

  private overlapsTheatre(center: Point3, frame: WallFrame, settings: SurfaceSettings): boolean {
    const theatre = this.theatreFrame!
    const offset = subtract(center,theatre.center)
    // Conservative projected tile extents also reserve corners on adjacent walls.
    const half = this.size/2
    const extent = (axis: Point3) => half*(Math.abs(dot(frame.right,axis))+Math.abs(dot(frame.up,axis)))
    return Math.abs(dot(offset,theatre.normal)) < extent(theatre.normal)+Math.max(10,this.placement.theatreDepth) &&
      Math.abs(dot(offset,theatre.right)) < settings.width/2+extent(theatre.right)+2 &&
      Math.abs(dot(offset,theatre.up)) < settings.height/2+extent(theatre.up)+2
  }

  private validateCell(cell: PendingCell, hit: SurfaceHit | null, settings: SurfaceSettings): void {
    if (this.pending !== cell) return
    if (evaluateSample({...cell.grid.frame,center:cell.center},hit,settings,20).kind !== "valid") {
      this.pending = null; return
    }
    if (++cell.sample < 5) return
    this.pending = null
    if (cell.grid.cells.has(cell.key)) return
    cell.grid.cells.add(cell.key)
    const tile = this.tilePrefab.instantiate(this.sceneObject)
    tile.name = "Brussels Facade " + this.grids.indexOf(cell.grid) + " " + cell.key
    tile.layer = this.placement.getSceneObject().layer
    const visual = tile.getComponent("Component.RenderMeshVisual")
    const column = ((cell.x % 6) + 6) % 6
    // Continuous shopfront level, residential windows above; variation is stable per column.
    const row = cell.y <= 0 ? (cell.y === 0 && column === 0 ? 0 : 1) : 2 + ((cell.y-1)%2)
    visual.mesh = this.mesh(row*6+column)
    const transform = tile.getTransform()
    transform.setWorldRotation(spatialRotation(cell.grid.frame))
    transform.setWorldScale(new vec3(this.size,this.size,1))
    transform.setWorldPosition(lensVector(add(cell.center,scale(cell.grid.frame.normal,3))))
    tile.enabled = true
    this.tiles.push(tile)
    this.motions.push({object:tile,center:cell.center,normal:cell.grid.frame.normal,started:getTime()})
    this.nextReveal = getTime()+Math.max(.15,this.revealInterval)
  }

  private animate(now: number): void {
    this.motions = this.motions.filter(motion => {
      const t = Math.min(1,(now-motion.started)/Math.max(.1,this.appearanceSeconds))
      const remaining = (1-t)*(1-t)*(1-t)
      motion.object.getTransform().setWorldPosition(lensVector(add(motion.center,scale(motion.normal,.8+2.2*remaining))))
      return t < 1
    })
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
