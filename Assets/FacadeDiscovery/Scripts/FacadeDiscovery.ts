import { TooneMilestone } from "../../Scripts/TooneMilestone"
import { lensVector } from "../../Scripts/SurfaceDetector"
import { add, subtract, scale, dot, WallFrame, Point3 } from "../../Scripts/SurfaceValidator"

interface WallGrid { frame: WallFrame; cells: Set<string>; supports: Point3[]; samples: number }
interface TileRecord { object: SceneObject; center: Point3; grid: WallGrid; key: string; started: number }

/** Read-only decorative consumer of the existing displayed detection rectangle. */
@component
export class FacadeDiscovery extends BaseScriptComponent {
  @input placement: TooneMilestone
  @input tilePrefab: ObjectPrefab
  @input tileSize: number = 40
  @input maxTiles: number = 80
  @input @hint("Interval for optional neighboring tiles; the central tile appears immediately.")
  revealInterval: number = 0.08
  @input appearanceSeconds: number = 0.18
  @input staggerSeconds: number = 0.025
  @input generationPerFrame: number = 5

  private grids: WallGrid[] = []
  private meshes: Map<number, RenderMesh> = new Map()
  private tiles: TileRecord[] = []
  private nextReveal = 0
  private size = 40
  private createdThisFrame = 0

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      this.size = Math.max(15,Math.min(100,this.tileSize))
      if (!this.placement || !this.tilePrefab) print("[Facade] Missing placement or tile prefab")
    })
    this.createEvent("LateUpdateEvent").bind(() => this.tick())
    this.createEvent("OnDestroyEvent").bind(() => this.clear())
  }

  getRevealedTileCount(): number { return this.tiles.length }

  private clear(): void {
    this.tiles.forEach(tile => tile.object.destroy())
    this.tiles=[]; this.grids=[]
  }

  private tick(): void {
    if (!this.placement || !this.tilePrefab) return
    const now=getTime()
    this.createdThisFrame=0
    for(const tile of this.tiles) {
      tile.object.enabled=now>=tile.started
      if(!tile.object.enabled) continue
      const t=Math.min(1,Math.max(0,(now-tile.started)/Math.max(.05,this.appearanceSeconds)))
      tile.object.getTransform().setWorldPosition(lensVector(add(tile.center,
        scale(tile.grid.frame.normal,.8+2.2*Math.pow(1-t,3)))))
    }
    const rectangle=this.placement.getFacadeRectangle()
    if(rectangle) this.paintRectangle(rectangle,now)
  }

  private paintRectangle(rectangle: {frame:WallFrame;width:number;height:number}, now:number):void {
    const limit=Math.max(1,Math.min(160,this.maxTiles))
    if (this.tiles.length>=limit) return
    const frame=rectangle.frame
    // Reuse a nearby stamping grid solely for deduplication. No rectangle is rejected.
    let grid=this.grids.find(g => dot(g.frame.normal,frame.normal)>.98 &&
      Math.abs(dot(subtract(frame.center,g.frame.center),g.frame.normal))<this.size*.5)
    if (!grid) {
      // Explicit x/y/z copy: the frame holds native vec3 values, which object spread turns into {} (NaN).
      const copy=(p:Point3):Point3=>({x:p.x,y:p.y,z:p.z})
      grid={frame:{center:copy(frame.center),normal:copy(frame.normal),right:copy(frame.right),up:copy(frame.up)},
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
    const neighborsDue=now>=this.nextReveal
    let spawned=0
    for(let ring=0;ring<=radius;ring++) for(let dy=-ring;dy<=ring;dy++) for(let dx=-ring;dx<=ring;dx++){
      if(ring>0 && !neighborsDue) continue
      if(Math.max(Math.abs(dx),Math.abs(dy))!==ring || Math.abs(dx)>halfColumns || Math.abs(dy)>halfRows) continue
      if(this.createdThisFrame>=Math.max(1,Math.min(9,this.generationPerFrame)) || this.tiles.length>=limit) break
      const cx=x+dx,cy=y+dy,key=cx+":"+cy
      if(grid.cells.has(key)) continue
      const center=add(grid.frame.center,add(scale(grid.frame.right,cx*this.size),scale(grid.frame.up,cy*this.size)))
      // Avoid duplicate stamps when a noisy rectangle produces a neighboring grid.
      if(this.tiles.some(t => dot(t.grid.frame.normal,frame.normal)>.9 &&
        Math.hypot(t.center.x-center.x,t.center.y-center.y,t.center.z-center.z)<this.size*.7)) continue

      this.spawn(grid,key,center,cx,cy,now+spawned*Math.max(0,Math.min(.1,this.staggerSeconds)))
      spawned++
    }
    if(neighborsDue) this.nextReveal=now+Math.max(.03,this.revealInterval)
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
    object.enabled=started<=getTime()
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
