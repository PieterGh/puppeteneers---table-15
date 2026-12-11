import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {ElementContent} from "UIKit.lspkg/Scripts/Components/Content/ElementContent"
import {Primitives} from "../../Scripts/SpatialMesh"
import {point} from "../../Scripts/SurfaceValidator"

/**
 * The look of every button: a carved wooden sign plaque like the reference picture.
 * Chamfered corners, a dark-brown rim with a lit top edge and a shaded bottom edge, a thick body,
 * a parchment face with wood grain, little nail marks in the corners, and dark brown text.
 *
 * It only changes how the UIKit button looks: the button itself (its collider, its events and what
 * happens on a press) is untouched. It also gives feedback: the sign lights up when you point at
 * it and sinks into the board when you press it.
 *
 * To change the style (colours, corner size, grain) edit the PALETTE and `buildPlaque` below.
 */

/**
 * Gives a label the sign font. Call BEFORE `button.initialize()`: the font has to be known when the
 * label is built, otherwise the label is laid out with the wrong text metrics and sits off-centre.
 */
export function applyLabelFont(content: ElementContent, font?: Font) {
  if (font) (content as any)._font = font
}

export interface ButtonStyleSetup {
  /** Vertex-colour material (the same one the wooden boards use). */
  material: Material
  /** Font for the label (optional). */
  font?: Font
}

type RGB = [number, number, number]

const PALETTE = {
  /** Parchment face, normal and while pointed at. */
  face: [0.93, 0.7, 0.34] as RGB,
  faceHover: [1.0, 0.8, 0.44] as RGB,
  /** Rim around the face. */
  rim: [0.5, 0.28, 0.1] as RGB,
  /** Thick body of the sign (its sides). */
  body: [0.34, 0.17, 0.07] as RGB,
  shadow: [0.07, 0.035, 0.02] as RGB,
  nail: [0.3, 0.15, 0.06] as RGB,
  text: new vec4(0.2, 0.085, 0.03, 1),
}

/**
 * The sign's front sits in front of UIKit's own (hidden) button face and behind the label, and the
 * body goes back from there. So the sign covers the default face even if UIKit shows it again.
 */
const FRONT_Z = 0.25
/** Where the label sits, just in front of the sign (also when it is lit or pressed). */
const LABEL_Z = 0.7
const THICKNESS = 0.9
const RIM = 0.55
/** The sign is this much larger than the button (cm). */
const PAD = 0.6

type Pt = [number, number]

function shade(c: RGB, k: number): [number, number, number, number] {
  return [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k), 1]
}

/** Deterministic pseudo-random 0..1, so every button gets the same texture. */
function rnd(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

function poly(prim: Primitives, pts: [number, number, number][], color: [number, number, number, number]) {
  const p = pts.map(([x, y, z]) => point(x, y, z))
  prim.frontPolygon(p, color)
  prim.frontPolygon(p.slice().reverse(), color) // both sides, whichever way the material culls
}

/** A rectangle with its four corners cut off, counter-clockwise from the bottom-left. */
function octagon(hw: number, hh: number, c: number): Pt[] {
  return [
    [-hw + c, -hh], [hw - c, -hh], [hw, -hh + c], [hw, hh - c],
    [hw - c, hh], [-hw + c, hh], [-hw, hh - c], [-hw, -hh + c],
  ]
}

/** Half-width of the octagon at height y. */
function halfWidthAt(y: number, hw: number, hh: number, c: number): number {
  const edge = hh - c
  return Math.abs(y) <= edge ? hw : hw - (Math.abs(y) - edge)
}

/** Builds the sign. `hover` makes it lighter. */
function buildPlaque(w: number, h: number, hover: boolean): Primitives {
  const prim = new Primitives()
  const hw = w / 2
  const hh = h / 2
  // Corner cut. Kept small enough that the sign fully covers UIKit's own rounded face behind it.
  const c = Math.min(0.8, h * 0.2)
  const face = hover ? PALETTE.faceHover : PALETTE.face
  const rim = hover ? ([0.62, 0.36, 0.14] as RGB) : PALETTE.rim

  // 1. Soft shadow on the board, a little down and to the right.
  const shadow = octagon(hw + 0.15, hh + 0.15, c)
  poly(prim, shadow.map(([x, y]) => [x + 0.35, y - 0.55, FRONT_Z - THICKNESS - 0.05]), shade(PALETTE.shadow, 1))

  // 2. The thick body: one wall per edge, bottom walls darkest.
  const outer = octagon(hw, hh, c)
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i]
    const b = outer[(i + 1) % outer.length]
    const down = i === 0 || i === 1 || i === 7
    const up = i === 3 || i === 4 || i === 5
    const k = down ? 0.7 : up ? 1.1 : 0.9
    poly(prim, [[a[0], a[1], FRONT_Z], [b[0], b[1], FRONT_Z], [b[0], b[1], FRONT_Z - THICKNESS], [a[0], a[1], FRONT_Z - THICKNESS]], shade(PALETTE.body, k))
  }

  // 3. The rim: lit on top, shaded at the bottom, so the sign looks bevelled.
  const inner = octagon(hw - RIM, hh - RIM, c - RIM * 0.41)
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i]
    const b = outer[(i + 1) % outer.length]
    const ia = inner[i]
    const ib = inner[(i + 1) % inner.length]
    const down = i === 0 || i === 1 || i === 7
    const up = i === 3 || i === 4 || i === 5
    const k = down ? 0.72 : up ? 1.22 : 0.95
    poly(prim, [[a[0], a[1], FRONT_Z], [b[0], b[1], FRONT_Z], [ib[0], ib[1], FRONT_Z], [ia[0], ia[1], FRONT_Z]], shade(rim, k))
  }

  // 4. The face: horizontal strips cut into cells with slightly different tones (parchment texture),
  //    lighter towards the top and darker towards the bottom.
  const hwi = hw - RIM
  const hhi = hh - RIM
  const ci = c - RIM * 0.41
  const ys: number[] = [-hhi, -(hhi - ci)]
  const strips = 5
  for (let s = 1; s < strips; s++) ys.push(-(hhi - ci) + (s / strips) * 2 * (hhi - ci))
  ys.push(hhi - ci, hhi)
  const zf = FRONT_Z + 0.005
  for (let r = 0; r < ys.length - 1; r++) {
    const y0 = ys[r]
    const y1 = ys[r + 1]
    const x0 = halfWidthAt(y0, hwi, hhi, ci)
    const x1 = halfWidthAt(y1, hwi, hhi, ci)
    const cells = 7
    for (let j = 0; j < cells; j++) {
      const f0 = -1 + (2 * j) / cells
      const f1 = -1 + (2 * (j + 1)) / cells
      const vertical = 1.07 - 0.16 * ((y0 + y1) / 2 / hhi * 0.5 + 0.5) // top lighter, bottom darker
      const noise = 0.94 + 0.1 * rnd(r * 31 + j * 7 + w * 3)
      poly(prim, [[f0 * x0, y0, zf], [f1 * x0, y0, zf], [f1 * x1, y1, zf], [f0 * x1, y1, zf]], shade(face, vertical * noise))
    }
  }

  // 5. Wood grain: a few long thin darker lines across the face.
  const lines = 6
  for (let g = 0; g < lines; g++) {
    const y = -hhi * 0.8 + (g / (lines - 1)) * hhi * 1.6 + (rnd(g + w) - 0.5) * 0.3
    const span = halfWidthAt(y, hwi, hhi, ci) - 0.5
    const xa = -span + rnd(g * 5 + 1) * span * 0.6
    const xb = span - rnd(g * 5 + 2) * span * 0.6
    poly(prim, [[xa, y, zf + 0.004], [xb, y, zf + 0.004], [xb, y + 0.07, zf + 0.004], [xa, y + 0.07, zf + 0.004]], shade(face, 0.8))
  }

  // 6. A thin highlight just under the top rim.
  const ty = hhi - 0.12
  const tw = halfWidthAt(ty, hwi, hhi, ci) - 0.3
  poly(prim, [[-tw, ty, zf + 0.006], [tw, ty, zf + 0.006], [tw, ty - 0.16, zf + 0.006], [-tw, ty - 0.16, zf + 0.006]], shade(face, 1.14))

  // 7. Little leaf-shaped nail marks in the four corners, like the reference.
  const nx = hwi - c * 0.55 - 0.3
  const ny = hhi - 0.55
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = sx * nx
      const cy = sy * ny
      poly(prim, [[cx - 0.28, cy, zf + 0.008], [cx, cy + 0.14, zf + 0.008], [cx + 0.28, cy, zf + 0.008], [cx, cy - 0.14, zf + 0.008]], shade(PALETTE.nail, 1))
    }
  }
  return prim
}

const meshCache = new Map<string, RenderMesh>()

const styledButtons: {obj: SceneObject; button: Button; label: SceneObject | null}[] = []

/**
 * Call once with any script component. Keeps every button label in front of its sign (UIKit lays the
 * label out again from time to time and would put it back behind).
 */
export function registerButtonStyleHost(host: BaseScriptComponent) {
  host.createEvent("LateUpdateEvent").bind(() => {
    for (const entry of styledButtons) {
      // The label object is created by UIKit a little after the button, so it is looked up here.
      if (!entry.label) {
        for (let i = 0; i < entry.obj.getChildrenCount(); i++) {
          const child = entry.obj.getChild(i)
          if (child.name.indexOf("Content") >= 0) entry.label = child
        }
      }
      // UIKit lays the label out again from time to time and puts it back behind the sign.
      if (entry.label) {
        const p = entry.label.getTransform().getLocalPosition()
        if (Math.abs(p.z - LABEL_Z) > 0.001) entry.label.getTransform().setLocalPosition(new vec3(p.x, p.y, LABEL_Z))
      }
    }
  })
}

function plaqueMesh(w: number, h: number, hover: boolean): RenderMesh {
  const key = w.toFixed(1) + "x" + h.toFixed(1) + (hover ? "h" : "n")
  let mesh = meshCache.get(key)
  if (!mesh) {
    const holder = global.scene.createSceneObject("PlaqueMeshBuilder")
    const visual = holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    buildPlaque(w, h, hover).render(visual)
    mesh = visual.mesh
    holder.destroy()
    meshCache.set(key, mesh)
  }
  return mesh
}

/**
 * Gives a UIKit button the wooden-sign look. Call after `button.initialize()`.
 * `content` is the button's label (dark brown text, optional font). `size` is the button's size in cm.
 */
export function styleButton(
  obj: SceneObject, button: Button, content: ElementContent | null, size: vec3, setup: ButtonStyleSetup
) {
  // UIKit's own grey face stays where it is (the label's visibility is tied to it): the sign is larger and
  // sits in front of it, so it is fully covered.

  // The sign.
  const sign = global.scene.createSceneObject("ButtonSign")
  sign.setParent(obj)
  const visual = sign.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
  visual.mainMaterial = setup.material
  // A hair larger than the button, so it hides UIKit's own face completely.
  const normal = plaqueMesh(size.x + PAD, size.y + PAD, false)
  const lit = plaqueMesh(size.x + PAD, size.y + PAD, true)
  visual.mesh = normal
  // Draw order: UIKit's face, then the sign, then the label (the sign's material is blended, so depth alone
  // would not keep the label on top).
  const base = (button as any).renderOrder ?? 0
  visual.renderOrder = base + 1
  if (content) content.renderOrder = base + 3
  const tr = sign.getTransform()

  // The label has to sit in front of the sign (kept there every frame, see registerButtonStyleHost).
  styledButtons.push({obj, button, label: null})

  // Label: dark brown ink.
  if (content) {
    content.useTextColorOverride = true
    content.textColorOverride = PALETTE.text
  }

  // Feedback: lit when pointed at, sinks and shrinks a little when pressed.
  let hovered = false
  let pressed = false
  const apply = () => {
    visual.mesh = hovered || pressed ? lit : normal
    const s = pressed ? 0.965 : hovered ? 1.03 : 1
    tr.setLocalScale(new vec3(s, s, 1))
    tr.setLocalPosition(new vec3(0, pressed ? -0.1 : 0, pressed ? -0.35 : hovered ? 0.15 : 0))
  }
  button.onHoverEnter.add(() => {
    hovered = true
    apply()
  })
  button.onHoverExit.add(() => {
    hovered = false
    apply()
  })
  button.onTriggerDown.add(() => {
    pressed = true
    apply()
  })
  const release = () => {
    pressed = false
    apply()
  }
  button.onTriggerUp.add(release)
  button.onTriggerEndOutside.add(release)
  button.onTriggerCanceled.add(release)
}
