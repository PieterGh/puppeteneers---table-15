import { add, Point3, point, scale } from "./SurfaceValidator"

export type Color = [number, number, number, number]

export class Primitives {
  private vertices: number[] = []
  private indices: number[] = []

  box(x: number, y: number, z: number, width: number, height: number, depth: number, color: Color): void {
    const center = point(x, y, z)
    const right = point(width / 2, 0, 0)
    const up = point(0, height / 2, 0)
    const front = point(0, 0, depth / 2)
    this.face(add(center, front), right, up, color)
    this.face(add(center, scale(front, -1)), scale(right, -1), up, color)
    this.face(add(center, right), scale(front, -1), up, color)
    this.face(add(center, scale(right, -1)), front, up, color)
    this.face(add(center, up), right, scale(front, -1), color)
    this.face(add(center, scale(up, -1)), right, front, color)
  }

  private face(center: Point3, u: Point3, v: Point3, color: Color): void {
    this.frontPolygon([
      add(center, add(scale(u, -1), scale(v, -1))),
      add(center, add(u, scale(v, -1))),
      add(center, add(u, v)),
      add(center, add(scale(u, -1), v)),
    ], color)
  }

  /** Vertices of a convex face in counterclockwise order from its visible side. */
  frontPolygon(points: Point3[], color: Color): void {
    const index = this.vertices.length / 7
    for (const p of points) {
      this.vertices.push(p.x, p.y, p.z, ...color)
    }
    for (let next = 1; next < points.length - 1; next++) {
      this.indices.push(index, index + next, index + next + 1)
    }
  }

  render(visual: RenderMeshVisual): void {
    const builder = new MeshBuilder([{ name: "position", components: 3 }, { name: "color", components: 4 }])
    builder.topology = MeshTopology.Triangles
    builder.indexType = MeshIndexType.UInt16
    builder.appendVerticesInterleaved(this.vertices)
    builder.appendIndices(this.indices)
    visual.mesh = builder.getMesh()
    builder.updateMesh()
  }
}

export function child(parent: SceneObject, name: string): SceneObject {
  const object = global.scene.createSceneObject(name)
  object.setParent(parent)
  object.layer = parent.layer
  return object
}

