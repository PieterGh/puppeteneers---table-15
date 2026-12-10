import { child, Color } from "./SpatialMesh"

const folds = 18
const levels = [0, 1 / 3, 2 / 3, 1, .953, .97]
const velvet: Color[] = [
  [.44, .030, .076, 1], [.77, .100, .170, 1], [.35, .022, .060, 1],
]
const trim: Color = [.61, .30, .08, 1]

/** Suspended rows transfer the rail motion down to the free hem through damped springs. */
export class CurtainPanel {
  private readonly builder: MeshBuilder
  private readonly transform: Transform
  private readonly widths = [1, 1, 1, 1]
  private readonly velocities = [0, 0, 0, 0]
  private lastWidth = 1
  private depth = 0
  private depthVelocity = 0
  private readonly vertex = [0, 0, 0, 0, 0, 0, 1]

  constructor(
    parent: SceneObject, material: Material, private readonly side: number, private readonly width: number,
    private readonly bottom: number, private readonly top: number, z: number, private readonly amplitude: number,
  ) {
    const object = child(parent, side < 0 ? "Toone Left Curtain" : "Toone Right Curtain")
    this.transform = object.getTransform()
    this.transform.setLocalPosition(new vec3(side * width, 0, z))
    this.builder = new MeshBuilder([{ name: "position", components: 3 }, { name: "color", components: 4 }])
    this.builder.topology = MeshTopology.Triangles
    this.builder.indexType = MeshIndexType.UInt16
    this.builder.appendVerticesInterleaved(new Array(levels.length * (folds + 1) * 7).fill(0))
    const indices: number[] = []
    for (const [upper, lower] of [[0, 1], [1, 2], [2, 3], [4, 5]]) {
      for (let column = 0; column < folds; column++) {
        const left = this.side < 0 ? column : column + 1
        const right = this.side < 0 ? column + 1 : column
        const a = lower * (folds + 1) + left
        const b = lower * (folds + 1) + right
        const c = upper * (folds + 1) + right
        const d = upper * (folds + 1) + left
        indices.push(a, b, c, a, c, d)
      }
    }
    this.builder.appendIndices(indices)
    const visual = object.createComponent("Component.RenderMeshVisual")
    visual.mainMaterial = material
    visual.mesh = this.builder.getMesh()
    this.render()
  }

  reset(width: number): void {
    this.widths.fill(width)
    this.velocities.fill(0)
    this.depth = 0
    this.depthVelocity = 0
    this.lastWidth = width
    this.render()
  }

  update(width: number, seconds: number): void {
    if (width === this.lastWidth && Math.abs(this.depth) + Math.abs(this.depthVelocity) < .001 &&
        this.widths.every((value, row) => Math.abs(value - width) + Math.abs(this.velocities[row]) < .001)) return

    const elapsed = Math.min(.12, Math.max(0, seconds))
    const steps = Math.max(1, Math.ceil(elapsed * 120))
    const dt = elapsed / steps
    const stiffness = this.side < 0 ? 82 : 74
    for (let step = 1; step <= steps; step++) {
      this.widths[0] = this.lastWidth + (width - this.lastWidth) * step / steps
      for (let row = 1; row < this.widths.length; row++) {
        this.velocities[row] += (stiffness * (this.widths[row - 1] - this.widths[row])
          - 12 * this.velocities[row]) * dt
        const next = this.widths[row] + this.velocities[row] * dt
        this.widths[row] = Math.min(1, Math.max(.19, next))
        if (next !== this.widths[row]) this.velocities[row] = 0
      }
      this.depthVelocity += (26 * this.velocities[3] - 34 * this.depth - 8 * this.depthVelocity) * dt
      this.depth += this.depthVelocity * dt
    }
    this.lastWidth = width
    this.render()
  }

  private render(): void {
    this.transform.setLocalScale(new vec3(this.lastWidth, 1, 1))
    const height = this.top - this.bottom
    for (let row = 0; row < levels.length; row++) {
      const level = levels[row]
      const levelIndex = Math.min(2, Math.floor(level * 3))
      const mix = level * 3 - levelIndex
      const rowWidth = this.widths[levelIndex] * (1 - mix) + this.widths[levelIndex + 1] * mix
      for (let column = 0; column <= folds; column++) {
        const spread = column / folds
        const fold = Math.sin(column * 2 * Math.PI / 3)
        const slack = level * level * spread
        const color = row < 4 ? velvet[column % 3] : trim
        this.vertex[0] = -this.side * this.width * spread * rowWidth / this.lastWidth
        this.vertex[1] = this.top - height * level
          + slack * (this.amplitude * .48 * (1 + fold) + Math.abs(rowWidth - this.lastWidth) * height * .38)
        this.vertex[2] = this.amplitude * (
          fold * (1.38 - .38 * rowWidth) + this.depth * slack + (row < 4 ? 0 : .10)
        )
        this.vertex[3] = color[0]
        this.vertex[4] = color[1]
        this.vertex[5] = color[2]
        this.builder.setVertexInterleaved(row * (folds + 1) + column, this.vertex)
      }
    }
    this.builder.updateMesh()
  }
}
