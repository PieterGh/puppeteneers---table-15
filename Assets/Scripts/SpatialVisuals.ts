import { lensVector, MockWall } from "./SurfaceDetector"
import { add, dot, point, scale, subtract, WallFrame } from "./SurfaceValidator"
import { child, Color, Primitives } from "./SpatialMesh"
import { TheatreController } from "./TheatreController"

type WallSection = [left: number, right: number, bottom: number, top: number]

/** Display font of the instruction card (shared with the dodge menus); falls back to the default font. */
function loadCardFont(): Font | null {
  try {
    return requireAsset("../Fonts/Metamorphous.ttf") as Font
  } catch (e) {
    return null
  }
}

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


type P3 = ReturnType<typeof point>

/** Convex polygon helpers for the instruction card (flat shapes drawn back to front). */
function ellipsePts(cx: number, cy: number, rx: number, ry: number, z: number, rot = 0): P3[] {
  const pts: P3[] = []
  const c = Math.cos(rot), s = Math.sin(rot)
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry
    pts.push(point(cx + x * c - y * s, cy + x * s + y * c, z))
  }
  return pts
}

/** Mirrored shapes flip their winding; reverse the points so the face keeps pointing at the viewer. */
function ccw(pts: P3[], sgn: number): P3[] {
  return sgn < 0 ? pts.slice().reverse() : pts
}

function growPts(pts: [number, number][], cx: number, cy: number, k: number): [number, number][] {
  return pts.map(([x, y]) => [x + (x - cx) * k, y + (y - cy) * k * 1.9] as [number, number])
}

/** Little theatre frame: gold border, slate board, red curtain swags with tassels, parchment banner and crown. */
function buildTheatreFrame(card: Primitives, hw: number): void {
  const GOLD: Color = [0.96, 0.7, 0.2, 1], GOLD_DARK: Color = [0.66, 0.4, 0.08, 1], GOLD_LIGHT: Color = [1, 0.84, 0.45, 1]
  const RED: Color = [0.72, 0.13, 0.12, 1], RED_DARK: Color = [0.42, 0.06, 0.08, 1]
  const PARCH: Color = [0.92, 0.77, 0.48, 1], PARCH_DARK: Color = [0.72, 0.52, 0.25, 1]
  const SLATE: Color = [0.24, 0.225, 0.275, 1]
  const top = 3.8, bot = -3.4, cut = 1.6
  const rect = (m: number): P3[] => {
    const l = -hw - m, r = hw + m, t = top + m, b = bot - m, c = cut + m * 0.3
    return [point(l + c, b, 0), point(r - c, b, 0), point(r, b + c, 0), point(r, t - c, 0), point(r - c, t, 0), point(l + c, t, 0), point(l, t - c, 0), point(l, b + c, 0)]
  }
  // Border and board
  card.frontPolygon(rect(0.9), GOLD_DARK)
  card.frontPolygon(rect(0.55), GOLD)
  card.frontPolygon(rect(0.2), GOLD_LIGHT)
  card.frontPolygon(rect(0), SLATE)
  // Red curtain swags hanging from the top edge, each with a gold rim
  const n = 5, span = (2 * hw - 10) / n
  for (let i = 0; i < n; i++) {
    const cx = -hw + 5 + span * (i + 0.5)
    const lower = ellipsePts(cx, top, span / 2 + 0.2, 2.1, 0.02)
    card.frontPolygon(lower, GOLD)
    card.frontPolygon(ellipsePts(cx, top, span / 2 - 0.4, 1.7, 0.03), RED)
    card.frontPolygon(ellipsePts(cx, top, span / 2 - 1.8, 0.9, 0.04), RED_DARK)
  }
  // Gold line under the swags
  card.box(0, 0.9, 0.05, 2 * hw - 6, 0.16, 0.1, GOLD_LIGHT)
  // Corner curtains and tassels
  for (const sgn of [-1, 1]) {
    const x0 = sgn * hw
    card.frontPolygon(ccw([point(x0 - sgn * cut, top, 0.06), point(x0 - sgn * 5.2, top, 0.06), point(x0 - sgn * 2.6, -0.4, 0.06), point(x0, -0.4, 0.06), point(x0, top - cut, 0.06)], sgn), RED)
    card.frontPolygon(ccw([point(x0 - sgn * cut, top, 0.07), point(x0 - sgn * 2.4, top, 0.07), point(x0 - sgn * 1.4, -0.4, 0.07), point(x0, -0.4, 0.07), point(x0, top - cut, 0.07)], sgn), RED_DARK)
    card.box(x0 - sgn * 1.4, -0.7, 0.08, 0.5, 0.5, 0.1, GOLD_DARK)
    card.frontPolygon(ellipsePts(x0 - sgn * 1.4, -1.7, 0.55, 0.9, 0.08), GOLD)
    card.box(x0 - sgn * 1.4, -2.5, 0.08, 1.1, 0.3, 0.1, GOLD_LIGHT)
  }
  // Parchment banner
  const banner: [number, number][] = [[-17, 4.3], [-8, 3.7], [0, 3.55], [8, 3.7], [17, 4.3], [17, 6.4], [8, 7.2], [0, 7.4], [-8, 7.2], [-17, 6.4]]
  card.frontPolygon(growPts(banner, 0, 5.5, 0.03).map(([x, y]) => point(x, y, 0.1)), GOLD)
  card.frontPolygon(banner.map(([x, y]) => point(x, y, 0.11)), PARCH)
  card.box(0, 7.0, 0.12, 30, 0.12, 0.1, GOLD_LIGHT)
  for (const sgn of [-1, 1]) {
    // Scroll ends
    card.frontPolygon(ellipsePts(sgn * 17.8, 5.4, 2.4, 3.0, 0.12), GOLD)
    card.frontPolygon(ellipsePts(sgn * 17.8, 5.4, 1.95, 2.55, 0.13), PARCH)
    card.frontPolygon(ellipsePts(sgn * 17.8, 5.4, 0.9, 1.4, 0.14), PARCH_DARK)
    // Laurel leaves
    card.frontPolygon(ellipsePts(sgn * 15.2, 5.6, 0.45, 1.2, 0.14, sgn * 0.5), GOLD)
    card.frontPolygon(ellipsePts(sgn * 14.2, 5.0, 0.4, 1.0, 0.14, sgn * 1.0), GOLD)
  }
  // Crown ornament
  for (let i = -2; i <= 2; i++) {
    card.frontPolygon(ellipsePts(i * 1.05, 8.5 - Math.abs(i) * 0.3, 0.55, 1.5, 0.15, -i * 0.3), i === 0 ? GOLD_LIGHT : GOLD)
  }
  card.frontPolygon(ellipsePts(0, 7.7, 1.5, 0.9, 0.16), GOLD)
  card.frontPolygon(ellipsePts(0, 7.7, 0.55, 0.55, 0.17), RED)
  // Bottom ornament
  card.frontPolygon(ellipsePts(0, bot - 0.5, 1.2, 0.8, 0.15), GOLD)
  card.frontPolygon(ellipsePts(0, bot - 0.5, 0.45, 0.45, 0.16), RED)
}

const mix = (c: Color, t: number, to: number): Color => [c[0] + (to - c[0]) * t, c[1] + (to - c[1]) * t, c[2] + (to - c[2]) * t, c[3]]

/** Chamfered rectangle ring between two insets, as eight flat quads. */
function ringPolygons(mesh: Primitives, hw: number, hh: number, cut: number, from: number, to: number, z: number, color: Color): void {
  const oct = (inset: number): P3[] => {
    const x = hw - inset, y = hh - inset, c = Math.max(0.2, cut - inset * 0.4)
    return [point(-x + c, -y, z), point(x - c, -y, z), point(x, -y + c, z), point(x, y - c, z), point(x - c, y, z), point(-x + c, y, z), point(-x, y - c, z), point(-x, -y + c, z)]
  }
  const outer = oct(from), inner = oct(to)
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8
    mesh.frontPolygon([outer[i], outer[j], inner[j], inner[i]], color)
  }
}

/** The wall candidate: a chunky bevelled frame in the feedback colour with gold corner studs. */
function buildFootprint(mesh: Primitives, width: number, height: number, color: Color): void {
  const hw = width / 2, hh = height / 2, cut = Math.min(width, height) * 0.06, stroke = 2.6
  const GOLD: Color = [0.98, 0.78, 0.3, 1]
  ringPolygons(mesh, hw + 0.5, hh + 0.5, cut + 0.5, 0, 0.5, -0.05, mix(color, 0.7, 0))       // dark outline
  ringPolygons(mesh, hw, hh, cut, 0, stroke, 0, mix(color, 0.35, 0))                         // body, shaded
  ringPolygons(mesh, hw, hh, cut, 0, stroke * 0.55, 0.1, color)                              // main colour
  ringPolygons(mesh, hw, hh, cut, 0.15, 0.6, 0.2, mix(color, 0.55, 1))                       // lit top edge
  ringPolygons(mesh, hw, hh, cut, stroke - 0.3, stroke, 0.15, mix(color, 0.6, 0))            // inner shadow line
  // Corner studs and side-centre diamonds
  const stud = (x: number, y: number, r: number, c: Color) => {
    mesh.frontPolygon([point(x - r, y, 0.5), point(x, y - r, 0.5), point(x + r, y, 0.5), point(x, y + r, 0.5)], c)
  }
  const inset = stroke * 0.5
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    stud(sx * (hw - inset - 1.2), sy * (hh - inset - 1.2), 3.4, mix(GOLD, 0.5, 0))
    stud(sx * (hw - inset - 1.2), sy * (hh - inset - 1.2), 2.6, GOLD)
    stud(sx * (hw - inset - 1.2), sy * (hh - inset - 1.2), 1.0, color)
  }
  for (const [x, y] of [[0, -hh + inset], [0, hh - inset], [-hw + inset, 0], [hw - inset, 0]]) {
    stud(x, y, 2.2, mix(GOLD, 0.5, 0))
    stud(x, y, 1.6, GOLD)
  }
  // Centre mark: a small diamond with a ring
  stud(0, 0, 3.2, mix(color, 0.5, 0))
  stud(0, 0, 2.5, color)
  stud(0, 0, 0.9, mix(color, 0.6, 1))
}

export class SpatialVisuals {
  readonly preview: SceneObject
  readonly theatre: SceneObject
  private readonly outlines: RenderMeshVisual
  private readonly stage: TheatreController
  private readonly labelObject: SceneObject
  private readonly label: Text
  private readonly hint: Text
  private readonly panel: SceneObject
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
    performanceAudio: AudioTrackAsset | null, theatreModel: ObjectPrefab | null = null,
  ) {
    this.preview = child(parent, "Toone Footprint")
    this.outlines = this.preview.createComponent("Component.RenderMeshVisual")
    // The frame is built from stacked flat layers a fraction of a millimetre apart: with depth testing they
    // z-fight (flicker). Draw them in order instead, like the instruction card.
    const outlineMaterial = this.material.clone()
    outlineMaterial.mainPass.depthWrite = false
    outlineMaterial.mainPass.depthTest = false
    this.outlines.mainMaterial = outlineMaterial
    this.outlines.setRenderOrder(50)
    this.preview.enabled = false

    this.theatre = child(parent, "Toone Theatre")
    this.theatre.enabled = false
    this.stage = new TheatreController(this.theatre, camera, material, width, height, depth, revealDuration, performanceAudio, theatreModel)

    this.credits = child(this.theatre, "Toone Cultural Ending")
    this.credits.getTransform().setLocalPosition(new vec3(0, 0, 2))
    this.creditText("Toone Ending Title", height * 0.19, 170, "Royal Toone Theatre", true)
    this.creditText("Toone Ending Text", -height * 0.025, 132,
      "Born in the Marolles around 1830.\nIn the Îlot Sacré since 1966.\n6 Impasse Schuddeveld · Brussels", false)
    this.replayLabel = this.creditText("Toone Replay", -height * 0.28, 132, "", true)
    this.creditsAction = this.replayLabel.getSceneObject()
    this.credits.enabled = false

    // Instruction card: dark rounded panel, gold accent line, one short headline and one hint line.
    this.labelObject = child(camera, "Toone Instructions")
    this.labelObject.getTransform().setLocalPosition(new vec3(0, 22, -95))
    this.panel = child(this.labelObject, "Toone Instructions Panel")
    const panelMaterial = this.material.clone()
    panelMaterial.mainPass.depthTest = false
    panelMaterial.mainPass.depthWrite = false
    const card = new Primitives()
    const hw = 23
    buildTheatreFrame(card, hw)
    const cardVisual = this.panel.createComponent("Component.RenderMeshVisual")
    cardVisual.mainMaterial = panelMaterial
    card.render(cardVisual)
    cardVisual.setRenderOrder(100)

    const title = child(this.labelObject, "Toone Instructions Title")
    title.getTransform().setLocalPosition(new vec3(0, 5.5, 0.3))
    this.label = title.createComponent("Component.Text")
    this.label.size = 100
    this.label.layoutRect = Rect.create(-14, 14, -1.6, 1.6)
    this.label.horizontalAlignment = HorizontalAlignment.Center
    this.label.horizontalOverflow = HorizontalOverflow.Shrink
    this.label.depthTest = false
    this.label.renderOrder = 101
    this.label.textFill.color = new vec4(0.25, 0.1, 0.03, 1)
    const font = loadCardFont()
    if (font) this.label.font = font

    const sub = child(this.labelObject, "Toone Instructions Hint")
    sub.getTransform().setLocalPosition(new vec3(0, -0.6, 0.3))
    this.hint = sub.createComponent("Component.Text")
    this.hint.size = 58
    this.hint.layoutRect = Rect.create(-hw + 3, hw - 3, -1.3, 1.3)
    this.hint.horizontalAlignment = HorizontalAlignment.Center
    this.hint.horizontalOverflow = HorizontalOverflow.Shrink
    this.hint.depthTest = false
    this.hint.renderOrder = 101
    this.hint.textFill.color = new vec4(0.96, 0.9, 0.74, 1)
    if (font) this.hint.font = font
  }

  /** Stage measurements of the theatre_toone model (null with the procedural theatre). */
  get stageMetrics() {
    return this.stage.stageMetrics
  }

  destroy(): void {
    this.labelObject.destroy()
  }

  showText(message: string): void {
    if (message === this.shownText) return
    this.shownText = message
    const lines = message.split("\n")
    this.label.text = lines[0]
    this.hint.text = lines.slice(1).join(" ")
    this.labelObject.enabled = message !== ""
  }

  showCandidate(frame: WallFrame, color: Color, deltaTime: number): void {
    if (color !== this.color) {
      this.color = color
      const mesh = new Primitives()
      buildFootprint(mesh, this.width, this.height, color)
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
      this.replayLabel.text = desktop ? "Click to replay." : "Pinch your fingers to replay."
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
