import { lensVector, MockWall } from "./SurfaceDetector"
import { add, dot, scale, subtract, WallFrame } from "./SurfaceValidator"
import { child, Color, Primitives } from "./SpatialMesh"
import { TheatreController } from "./TheatreController"

type WallSection = [left: number, right: number, bottom: number, top: number]

export const feedback = {
  neutral: [0.7, 0.82, 0.72, 1] as Color,
  amber: [1, 0.55, 0.07, 1] as Color,
  red: [1, 0.16, 0.25, 1] as Color,
  green: [0.24, 1, 0.45, 1] as Color,
}

export function spatialRotation(frame: WallFrame): quat {
  const horizontalNormal = new vec3(frame.normal.x, 0, frame.normal.z).normalize()
  return quat.lookAt(horizontalNormal, vec3.up())
}

export class SpatialVisuals {
  readonly preview: SceneObject
  readonly theatre: SceneObject
  private readonly outlines: RenderMeshVisual
  private readonly stage: TheatreController
  private readonly labelObject: SceneObject
  private readonly label: Text
  private readonly credits: SceneObject
  private readonly creditsAction: SceneObject
  private readonly replayLabel: Text
  private wall: MockWall | null = null
  private solidWall: RenderMeshVisual | null = null
  private cutWall: RenderMeshVisual | null = null
  private mode = 0
  private color: Color | null = null
  private shownText = ""

  constructor(
    private readonly parent: SceneObject, private readonly camera: SceneObject, private readonly material: Material,
    private readonly width: number, private readonly height: number, depth: number, revealDuration: number,
    performanceAudio: AudioTrackAsset | null,
  ) {
    this.preview = child(parent, "Toone Footprint")
    this.outlines = this.preview.createComponent("Component.RenderMeshVisual")
    this.outlines.mainMaterial = this.material
    this.preview.enabled = false

    this.theatre = child(parent, "Toone Theatre")
    this.theatre.enabled = false
    this.stage = new TheatreController(this.theatre, camera, material, width, height, depth, revealDuration, performanceAudio)

    this.credits = child(this.theatre, "Toone Cultural Ending")
    this.credits.getTransform().setLocalPosition(new vec3(0, 0, 2))
    this.creditText("Toone Ending Title", height * 0.19, 170, "Théâtre Royal de Toone", true)
    this.creditText("Toone Ending Text", -height * 0.025, 132,
      "Né dans les Marolles vers 1830.\nDans l’Îlot sacré depuis 1966.\n6, impasse Schuddeveld · Bruxelles", false)
    this.replayLabel = this.creditText("Toone Replay", -height * 0.28, 132, "", true)
    this.creditsAction = this.replayLabel.getSceneObject()
    this.credits.enabled = false

    this.labelObject = child(camera, "Toone Instructions")
    this.labelObject.getTransform().setLocalPosition(new vec3(0, 24, -95))
    this.label = this.labelObject.createComponent("Component.Text")
    this.label.size = 95
    this.label.layoutRect = Rect.create(-31, 31, -3, 3)
    this.label.horizontalAlignment = HorizontalAlignment.Center
    this.label.depthTest = false
    this.label.textFill.color = new vec4(0.86, 0.86, 0.86, 1)
  }

  destroy(): void {
    this.labelObject.destroy()
  }

  showText(message: string): void {
    if (message === this.shownText) return
    this.shownText = message
    this.label.text = message
    this.labelObject.enabled = message !== ""
  }

  showCandidate(frame: WallFrame, color: Color, deltaTime: number): void {
    if (color !== this.color) {
      this.color = color
      const mesh = new Primitives()
      const x = this.width / 2
      const y = this.height / 2
      const stroke = 1
      mesh.box(-x, 0, 0, stroke, this.height, stroke, color)
      mesh.box(x, 0, 0, stroke, this.height, stroke, color)
      mesh.box(0, -y, 0, this.width, stroke, stroke, color)
      mesh.box(0, y, 0, this.width, stroke, stroke, color)
      mesh.box(0, 0, 0, 4, 0.6, stroke, color)
      mesh.box(0, 0, 0, 0.6, 4, stroke, color)
      mesh.render(this.outlines)
    }
    const transform = this.preview.getTransform()
    const position = lensVector(add(frame.center, scale(frame.normal, 1)))
    const rotation = spatialRotation(frame)
    const blend = 1 - Math.exp(-14 * deltaTime)
    transform.setWorldPosition(this.preview.enabled ? vec3.lerp(transform.getWorldPosition(), position, blend) : position)
    transform.setWorldRotation(this.preview.enabled ? quat.slerp(transform.getWorldRotation(), rotation, blend) : rotation)
    this.preview.enabled = true
  }

  place(frame: WallFrame): void {
    this.preview.enabled = false
    const transform = this.theatre.getTransform()
    transform.setWorldPosition(lensVector(frame.center))
    transform.setWorldRotation(spatialRotation(frame))
    this.stage.reveal()
    this.theatre.enabled = true
    if (this.wall && this.cutWall) {
      const offset = subtract(frame.center, this.wall.frame.center)
      const x = dot(offset, this.wall.frame.right)
      const y = dot(offset, this.wall.frame.up)
      const edgeX = this.wall.width / 2
      const edgeY = this.wall.height / 2
      const openingWidth = this.width / 2 - 0.6
      const openingHeight = this.height / 2 - 0.6
      const left = Math.max(-edgeX, x - openingWidth)
      const right = Math.min(edgeX, x + openingWidth)
      const bottom = Math.max(-edgeY, y - openingHeight)
      const top = Math.min(edgeY, y + openingHeight)
      this.renderWall(this.cutWall, [
        [-edgeX, left, -edgeY, edgeY],
        [right, edgeX, -edgeY, edgeY],
        [left, right, -edgeY, bottom],
        [left, right, top, edgeY],
      ])
      this.updateWallVisibility()
    }
  }

  setPresentation(mode: number): void {
    this.mode = mode
    this.stage.setPresentation(mode)
    this.updateWallVisibility()
  }

  showSimulatedWall(wall: MockWall | null): void {
    this.wall = wall
    if (!wall) {
      this.updateWallVisibility()
      return
    }
    if (!this.solidWall || !this.cutWall) {
      this.solidWall = this.makeWallVisual("Toone Simulated Wall")
      this.cutWall = this.makeWallVisual("Toone Wall Opening")
    }
    for (const visual of [this.solidWall, this.cutWall]) {
      const transform = visual.getTransform()
      transform.setWorldPosition(lensVector(wall.frame.center))
      transform.setWorldRotation(spatialRotation(wall.frame))
    }
    this.renderWall(this.solidWall, [[-wall.width / 2, wall.width / 2, -wall.height / 2, wall.height / 2]])
    this.updateWallVisibility()
  }

  private makeWallVisual(name: string): RenderMeshVisual {
    const object = child(this.parent, name)
    const visual = object.createComponent("Component.RenderMeshVisual")
    visual.mainMaterial = this.material
    return visual
  }

  private updateWallVisibility(): void {
    const opening = this.wall !== null && this.theatre.enabled && this.mode !== 2
    if (this.solidWall) this.solidWall.enabled = this.wall !== null && !opening
    if (this.cutWall) this.cutWall.enabled = opening
  }

  private renderWall(visual: RenderMeshVisual, sections: WallSection[]): void {
    if (!this.wall) return
    const mesh = new Primitives()
    const mortar: Color = [0.33, 0.29, 0.25, 1]
    const stones: Color[] = [
      [0.48, 0.41, 0.34, 1],
      [0.52, 0.45, 0.38, 1],
      [0.43, 0.37, 0.31, 1],
    ]
    const baseX = -this.wall.width / 2
    const baseY = -this.wall.height / 2
    for (const [left, right, bottom, top] of sections) {
      if (right <= left || top <= bottom) continue
      mesh.box((left + right) / 2, (bottom + top) / 2, -5, right - left, top - bottom, 9.2, mortar)
      for (let row = Math.floor((bottom - baseY) / 24); baseY + row * 24 < top; row++) {
        const rowBase = baseY + row * 24
        const y0 = Math.max(bottom, rowBase + 0.3)
        const y1 = Math.min(top, rowBase + 23.7)
        const columnBase = baseX - (row % 2) * 26
        if (y1 <= y0) continue
        for (let column = Math.floor((left - columnBase) / 52); columnBase + column * 52 < right; column++) {
          const x = columnBase + column * 52
          const x0 = Math.max(left, x + 0.3)
          const x1 = Math.min(right, x + 51.7)
          if (x1 <= x0) continue
          const stone = stones[(row * 5 + column * 7) % stones.length]
          mesh.box((x0 + x1) / 2, (y0 + y1) / 2, -0.25, x1 - x0, y1 - y0, 0.5, stone)
        }
      }
    }
    mesh.render(visual)
  }

  updateTheatre(deltaTime: number): void {
    this.stage.update(deltaTime)
  }

  setPerformancePaused(paused: boolean): void {
    this.stage.setPerformancePaused(paused)
  }

  get revealComplete(): boolean {
    return this.stage.revealComplete
  }

  get performanceComplete(): boolean {
    return this.stage.performanceComplete
  }

  closeTheatre(seconds: number): boolean {
    this.stage.close(seconds)
    return seconds >= TheatreController.closingDuration
  }

  showEnding(desktop: boolean, replayReady: boolean): void {
    const anchor = this.theatre.getTransform()
    const viewer = anchor.getInvertedWorldTransform().multiplyPoint(this.camera.getTransform().getWorldPosition())
    const visible = viewer.z > 3
    if (this.credits.enabled !== visible) this.credits.enabled = visible
    if (this.creditsAction.enabled !== replayReady) {
      this.creditsAction.enabled = replayReady
      this.replayLabel.text = desktop ? "Cliquez pour rejouer." : "Pincez les doigts pour rejouer."
    }
  }

  resetExperience(): void {
    this.theatre.enabled = false
    this.credits.enabled = false
    this.creditsAction.enabled = false
    this.preview.enabled = false
    this.stage.reveal()
  }

  private creditText(name: string, y: number, size: number, copy: string, gold: boolean): Text {
    const object = child(this.credits, name)
    object.getTransform().setLocalPosition(new vec3(0, y, 0))
    const label = object.createComponent("Component.Text")
    const scale = Math.min(1, this.width / 80, this.height / 60)
    label.size = Math.max(12, size * scale)
    label.layoutRect = Rect.create(-this.width * 0.47, this.width * 0.47, -this.height * 0.13, this.height * 0.13)
    label.horizontalAlignment = HorizontalAlignment.Center
    label.horizontalOverflow = HorizontalOverflow.Shrink
    label.textFill.color = gold ? new vec4(0.98, 0.71, 0.34, 1) : new vec4(0.93, 0.88, 0.78, 1)
    label.text = copy
    return label
  }
}
