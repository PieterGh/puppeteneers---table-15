import {TheatrePuppetState} from "../../Marionnette/Scripts/RightHandPuppetStrings"
import {Primitives} from "../../Scripts/SpatialMesh"

/**
 * Visual feedback that happens on the stage: the floating "+10" popups above the puppet
 * and the burst of debris / feathers / tomato bits when something is hit.
 * Everything is pooled and reused.
 */

const POPUP_SECONDS = 1.1
/** Popup text is scaled up so it reads from a distance. */
const POPUP_SCALE = 2.2
const DEBRIS_SECONDS = 1.2
export const DEBRIS_COUNT = 22
const DEBRIS_COLORS: [number, number, number, number][] = [[0.95, 0.2, 0.15, 1], [1, 0.8, 0.2, 1], [0.95, 0.95, 0.9, 1]]

class Popup {
  object: SceneObject
  text: Text
  age = 99
  duration = 1
  scale = 1
  rise = 12
  shake = 0
  x = 0
  y = 0
  z = 0
}

class Debris {
  object: SceneObject
  visual: RenderMeshVisual
  v = vec3.zero()
  pos = vec3.zero()
  spin = vec3.zero()
  rot = vec3.zero()
  size = 1
  age = 99
}

export type PopupOptions = {color?: vec4; duration?: number; scale?: number; rise?: number; shake?: number; offsetY?: number}

export class DodgeEffects {
  private world: SceneObject = null
  private popups: Popup[] = []
  private debris: Debris[] = []
  private debrisMeshes: RenderMesh[] = []

  /** `material` is the vertex-colour material used for the debris pieces. */
  constructor(private readonly material: Material) {}

  /** The object (the placed theatre) the effects live under. */
  setWorld(world: SceneObject) {
    this.world = world
  }

  /** Call every frame while the theatre is up. */
  update(dt: number, state: TheatrePuppetState) {
    this.updatePopups(dt)
    this.updateDebris(dt, state)
  }

  /** Hides everything that is still flying or floating. */
  hide() {
    for (const d of this.debris) {
      d.age = 99
      d.object.enabled = false
    }
    for (const p of this.popups) {
      p.age = 99
      p.object.enabled = false
    }
  }

  // ------------------------------------------------------------------ score popups above the puppet

  /** A floating text above the puppet's hat. `special` = cyan instead of gold. */
  popup(state: TheatrePuppetState, main: string, tag: string, special: boolean, opts: PopupOptions = {}) {
    let p = this.popups.find((q) => q.age >= q.duration)
    if (!p) {
      p = new Popup()
      p.object = global.scene.createSceneObject("DodgePopup")
      p.text = p.object.createComponent("Component.Text") as Text
      p.text.size = 110
      p.text.horizontalAlignment = HorizontalAlignment.Center
      p.text.verticalAlignment = VerticalAlignment.Center
      try {
        p.text.outlineSettings.enabled = true
        p.text.outlineSettings.size = 0.12
        p.text.outlineSettings.fill.color = new vec4(0, 0, 0, 1)
      } catch (e) {}
      this.popups.push(p)
    }
    p.object.setParent(this.world)
    p.text.text = tag ? main + "\n" + tag : main
    p.text.textFill.color = opts.color ?? (special ? new vec4(0.45, 0.95, 1, 1) : new vec4(1, 0.85, 0.25, 1))
    p.duration = opts.duration ?? POPUP_SECONDS
    p.scale = opts.scale ?? 1
    p.rise = opts.rise ?? 12
    p.shake = opts.shake ?? 0
    const feet = Math.max(state.stage.floor, state.top.y - state.length * 0.98)
    p.x = state.top.x
    p.y = feet + state.length * 0.82 + 7 + (opts.offsetY ?? 0)
    p.z = state.stage.z + 8
    p.age = 0
    p.object.enabled = true
    p.object.getTransform().setLocalPosition(new vec3(p.x, p.y, p.z))
  }

  private updatePopups(dt: number) {
    for (const p of this.popups) {
      if (p.age >= p.duration) continue
      p.age += dt
      if (p.age >= p.duration) {
        p.object.enabled = false
        continue
      }
      const t = p.age / p.duration
      // Pops in, floats up, fades out over the last 40 %.
      const pop = POPUP_SCALE * p.scale * (t < 0.15 ? 0.6 + (t / 0.15) * 0.6 : 1.2 - Math.min(0.2, (t - 0.15) * 0.5))
      p.object.getTransform().setLocalPosition(new vec3(p.x + Math.sin(p.age * 55) * p.shake * (1 - t), p.y + t * p.rise, p.z))
      p.object.getTransform().setLocalScale(new vec3(pop, pop, pop))
      const c = p.text.textFill.color
      p.text.textFill.color = new vec4(c.r, c.g, c.b, t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4)
    }
  }

  // ------------------------------------------------------------------ hit burst (debris / feathers / tomato bits)

  private getDebrisMesh(i: number): RenderMesh {
    if (!this.debrisMeshes[i]) {
      const prim = new Primitives()
      prim.box(0, 0, 0, 1, 1, 1, DEBRIS_COLORS[i])
      const holder = global.scene.createSceneObject("DodgeMeshBuilder")
      const visual = holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      prim.render(visual)
      this.debrisMeshes[i] = visual.mesh
      holder.destroy()
    }
    return this.debrisMeshes[i]
  }

  /**
   * Small pieces fly out of (x, y, z) in theatre space. `colorIndex` picks one colour
   * (0 red, 1 gold, 2 white); -1 mixes them. `feathers` = white pieces.
   */
  burst(state: TheatrePuppetState, x: number, y: number, feathers: boolean, colorIndex = -1, count = DEBRIS_COUNT, z = state.stage.z) {
    for (let i = 0; i < count; i++) {
      let d = this.debris.find((q) => q.age >= DEBRIS_SECONDS)
      if (!d) {
        d = new Debris()
        d.object = global.scene.createSceneObject("DodgeDebris")
        d.visual = d.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
        d.visual.mainMaterial = this.material
        this.debris.push(d)
      }
      d.visual.mesh = this.getDebrisMesh(colorIndex >= 0 ? colorIndex : feathers ? 2 : i % DEBRIS_COLORS.length)
      d.object.setParent(this.world)
      d.object.enabled = true
      d.age = 0
      d.size = 1.6 + Math.random() * 1.8
      d.pos = new vec3(x, y, z)
      const a = Math.random() * Math.PI * 2
      const speed = 25 + Math.random() * 45
      d.v = new vec3(Math.cos(a) * speed, 25 + Math.random() * 55, Math.sin(a) * speed * 0.5)
      d.spin = new vec3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14)
      d.rot = vec3.zero()
      d.object.getTransform().setLocalPosition(d.pos)
    }
  }

  private updateDebris(dt: number, state: TheatrePuppetState) {
    for (const d of this.debris) {
      if (d.age >= DEBRIS_SECONDS) continue
      d.age += dt
      if (d.age >= DEBRIS_SECONDS) {
        d.object.enabled = false
        continue
      }
      d.v = new vec3(d.v.x, d.v.y - 120 * dt, d.v.z)
      d.pos = d.pos.add(d.v.uniformScale(dt))
      if (d.pos.y < state.stage.floor + 0.4) {
        d.pos = new vec3(d.pos.x, state.stage.floor + 0.4, d.pos.z)
        d.v = new vec3(d.v.x * 0.6, -d.v.y * 0.35, d.v.z * 0.6)
      }
      d.rot = d.rot.add(d.spin.uniformScale(dt))
      const tr = d.object.getTransform()
      tr.setLocalPosition(d.pos)
      tr.setLocalRotation(quat.fromEulerVec(d.rot))
      // Shrinks away over the last 40 %.
      const t = d.age / DEBRIS_SECONDS
      const sc = d.size * (t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4)
      tr.setLocalScale(new vec3(sc, sc, sc))
    }
  }
}
