import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {addContentToElement} from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory"
import {RightHandPuppetStrings} from "../../Marionnette/Scripts/RightHandPuppetStrings"
import {TooneMilestone} from "../../Scripts/TooneMilestone"
import {Primitives} from "../../Scripts/SpatialMesh"

type Mode = "MENU" | "FREE" | "PLAYING" | "GAME_OVER"

class Obstacle {
  object: SceneObject
  x = 0
  width = 4
  height = 3
}

/**
 * Obstacle-dodge game on top of the theatre puppet.
 * Start menu (Obstacle Dodge / Free Mode) appears once the theatre performance starts.
 * Obstacles slide across the stage from right to left; jump over them (flick the hand up)
 * or step aside. A hit ends the run. Free Mode just hides everything and leaves the puppet alone.
 */
@component
export class ObstacleDodgeGame extends BaseScriptComponent {
  @input
  @hint("RightHandPuppetStrings: gives the theatre puppet position.")
  strings: RightHandPuppetStrings

  @input
  @hint("TooneMilestone: tells when the theatre performance is on.")
  toone: TooneMilestone

  @input
  @hint("Vertex-colour material used for the obstacles (same as the theatre material).")
  obstacleMaterial: Material

  @input
  @hint("Obstacle speed at the start, cm/s.")
  startSpeed: number = 16

  @input
  @hint("Speed gained per second of survival, cm/s.")
  acceleration: number = 0.5

  @input
  @hint("Seconds between obstacles (min).")
  spawnMin: number = 1.5

  @input
  @hint("Seconds between obstacles (max).")
  spawnMax: number = 2.8

  private mode: Mode = "MENU"
  private menuRoot: SceneObject = null
  private menuTitle: Text = null
  private modeButtons: SceneObject = null
  private menuButton: SceneObject = null
  private hud: Text = null
  private hudObject: SceneObject = null
  private camera: Transform = null
  private menuBuilt = false
  private obstacles: Obstacle[] = []
  private pool: Obstacle[] = []
  private mesh: RenderMesh = null
  private world: SceneObject = null
  private spawnTimer = 0
  private elapsed = 0
  private speed = 16
  private score = 0
  private best = 0
  private hitFlash = 0
  private lastPhase = ""

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => {
      this.camera = WorldCameraFinderProvider.getInstance().getComponent().getTransform()
      this.createEvent("UpdateEvent").bind(() => this.update(Math.min(getDeltaTime(), 1 / 20)))
    })
  }

  // ------------------------------------------------------------------ main loop

  private update(dt: number) {
    if (!this.strings || !this.toone) return
    const state = this.strings.getTheatrePuppetState()
    const phase = this.toone.getExperiencePhase()
    const live = (phase === "PERFORMANCE" || this.strings.debugMode) && state !== null
    if (phase !== this.lastPhase) {
      this.lastPhase = phase
      print("[Dodge] phase " + phase + " puppetState=" + (state !== null))
    }
    if (!live) {
      // Theatre not up (yet, or restarted): everything hidden, back to the menu next time.
      if (this.menuBuilt) {
        this.menuRoot.enabled = false
        this.clearObstacles()
        this.setHud(false)
        this.mode = "MENU"
      }
      return
    }
    if (!this.menuBuilt) {
      try {
        this.buildMenu()
        print("[Dodge] menu built")
      } catch (e) {
        this.menuBuilt = false
        print("[Dodge] menu build failed: " + e)
        return
      }
    }
    if (this.world !== state.anchor) {
      this.world = state.anchor
      this.clearObstacles()
      this.setHud(false)
    }
    if (this.mode === "MENU" && !this.menuRoot.enabled) this.showMenu("PUPPET THEATRE")
    if (this.mode !== "PLAYING") {
      if (this.mode === "GAME_OVER" || this.mode === "MENU") this.stepObstacles(dt, state, false)
      return
    }
    this.elapsed += dt
    this.speed = this.startSpeed + this.acceleration * this.elapsed
    this.score += dt * 10
    this.spawnTimer -= dt
    if (this.spawnTimer <= 0) {
      this.spawn(state)
      const f = Math.max(0.45, 1 - this.elapsed / 90)
      this.spawnTimer = (this.spawnMin + Math.random() * (this.spawnMax - this.spawnMin)) * f
    }
    if (this.stepObstacles(dt, state, true)) this.gameOver()
    this.hud.text = "Score " + Math.floor(this.score)
  }

  /** Moves obstacles left, removes the ones that left the stage. Returns true when the puppet is hit. */
  private stepObstacles(dt: number, state: {top: vec3; length: number; stage: {width: number; floor: number}}, collide: boolean): boolean {
    const left = -state.stage.width / 2 - 6
    const feet = Math.max(state.stage.floor, state.top.y - state.length * 0.98)
    const puppetHalf = state.length * 0.05
    let hit = false
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i]
      o.x -= this.speed * dt
      const tr = o.object.getTransform()
      const p = tr.getLocalPosition()
      tr.setLocalPosition(new vec3(o.x, p.y, p.z))
      if (collide && Math.abs(o.x - state.top.x) < o.width / 2 + puppetHalf && feet < state.stage.floor + o.height) hit = true
      if (o.x < left) {
        o.object.enabled = false
        this.pool.push(o)
        this.obstacles.splice(i, 1)
        if (collide) this.score += 5
      }
    }
    return hit
  }

  private spawn(state: {length: number; stage: {width: number; floor: number; z: number}}) {
    const o = this.pool.pop() ?? this.makeObstacle()
    const scale = 0.8 + Math.random() * 0.5
    o.width = 4 * scale
    o.height = Math.min(state.length * 0.065, 4.2) * scale
    o.x = state.stage.width / 2 + 4
    o.object.setParent(this.world)
    o.object.enabled = true
    const tr = o.object.getTransform()
    tr.setLocalScale(new vec3(scale, scale, scale))
    // The mesh is a unit block sitting on its base; the stage floor is its origin plane.
    tr.setLocalPosition(new vec3(o.x, state.stage.floor, state.stage.z))
    this.obstacles.push(o)
  }

  private makeObstacle(): Obstacle {
    const o = new Obstacle()
    o.object = global.scene.createSceneObject("DodgeObstacle")
    const visual = o.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    if (!this.mesh) {
      const prim = new Primitives()
      // Red block (4 x 4.2 x 4 cm) with a lighter top stripe, sitting on y = 0.
      prim.box(0, 2.1, 0, 4, 4.2, 4, [0.85, 0.12, 0.1, 1])
      prim.box(0, 4.0, 0, 4.2, 0.5, 4.2, [1, 0.75, 0.2, 1])
      prim.render(visual)
      this.mesh = visual.mesh
    } else {
      visual.mesh = this.mesh
    }
    visual.mainMaterial = this.obstacleMaterial
    return o
  }

  private clearObstacles() {
    for (const o of this.obstacles) {
      o.object.enabled = false
      this.pool.push(o)
    }
    this.obstacles = []
  }

  // ------------------------------------------------------------------ flow

  private startGame() {
    this.mode = "PLAYING"
    this.menuRoot.enabled = false
    this.placeInFront(this.menuButton, -22, 0)
    this.menuButton.enabled = true
    this.clearObstacles()
    this.elapsed = 0
    this.score = 0
    this.speed = this.startSpeed
    this.spawnTimer = 1.2
    this.setHud(true)
  }

  private startFree() {
    this.mode = "FREE"
    this.menuRoot.enabled = false
    this.placeInFront(this.menuButton, -22, 0)
    this.menuButton.enabled = true
    this.clearObstacles()
    this.setHud(false)
  }

  private gameOver() {
    this.mode = "GAME_OVER"
    this.best = Math.max(this.best, Math.floor(this.score))
    this.showMenu("GAME OVER  " + Math.floor(this.score) + "  (best " + this.best + ")")
  }

  private showMenu(title: string) {
    this.placeInFront(this.menuRoot, -6, 0)
    this.menuTitle.text = title
    this.menuRoot.enabled = true
    this.menuButton.enabled = false
    this.setHud(false)
  }

  /** Puts an object in front of the viewer, below eye level, facing them. */
  private placeInFront(obj: SceneObject, down: number, side: number) {
    const eye = this.camera.getWorldPosition()
    const back = this.camera.back
    const flat = new vec3(back.x, 0, back.z)
    const dir = flat.length > 1e-3 ? flat.normalize().uniformScale(-1) : new vec3(0, 0, -1)
    const right = dir.cross(vec3.up())
    const tr = obj.getTransform()
    tr.setWorldPosition(eye.add(dir.uniformScale(60)).add(right.uniformScale(side)).add(new vec3(0, down, 0)))
    tr.setWorldRotation(quat.lookAt(dir.uniformScale(-1), vec3.up()))
  }

  private setHud(on: boolean) {
    this.hudObject.enabled = on && this.world !== null
    if (on && this.world) {
      this.hudObject.setParent(this.world)
      const s = this.strings.getTheatrePuppetState()
      if (s) this.hudObject.getTransform().setLocalPosition(new vec3(0, s.stage.ceiling - 4, s.stage.z + 8))
    }
  }

  // ------------------------------------------------------------------ UI

  private buildMenu() {
    this.menuBuilt = true
    this.menuRoot = global.scene.createSceneObject("DodgeMenu")
    const titleObj = global.scene.createSceneObject("DodgeMenuTitle")
    titleObj.setParent(this.menuRoot)
    titleObj.getTransform().setLocalPosition(new vec3(0, 9, 0))
    this.menuTitle = titleObj.createComponent("Component.Text") as Text
    this.menuTitle.size = 48
    this.menuTitle.horizontalAlignment = HorizontalAlignment.Center
    this.menuTitle.text = "PUPPET THEATRE"
    titleObj.getTransform().setLocalScale(new vec3(0.5, 0.5, 0.5))

    this.makeButton(this.menuRoot, "Obstacle Dodge", new vec3(-9, 0, 0), new vec3(16, 6, 1), () => this.startGame())
    this.makeButton(this.menuRoot, "Free Mode", new vec3(9, 0, 0), new vec3(16, 6, 1), () => this.startFree())

    // Small "Menu" button, shown while playing; it lives at the left of the viewer's hand area via showMenu position.
    this.menuButton = global.scene.createSceneObject("DodgeMenuButtonRoot")
    this.makeButton(this.menuButton, "Menu", vec3.zero(), new vec3(10, 4, 1), () => {
      this.mode = "MENU"
      this.clearObstacles()
      this.showMenu("PUPPET THEATRE")
    })
    this.menuButton.enabled = false

    this.hudObject = global.scene.createSceneObject("DodgeScore")
    this.hud = this.hudObject.createComponent("Component.Text") as Text
    this.hud.size = 60
    this.hud.horizontalAlignment = HorizontalAlignment.Center
    this.hud.text = "Score 0"
    this.hudObject.getTransform().setLocalScale(new vec3(0.3, 0.3, 0.3))
    this.hudObject.enabled = false
    this.menuRoot.enabled = false
  }

  private makeButton(parent: SceneObject, label: string, pos: vec3, size: vec3, onPress: () => void): SceneObject {
    const obj = global.scene.createSceneObject("DodgeButton_" + label)
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(pos)
    const button = obj.createComponent(Button.getTypeName()) as Button
    ;(button as any)._size = size
    addContentToElement(obj, {text: label, textSize: 14})
    button.initialize()
    button.onTriggerUp.add(() => onPress())
    return obj
  }
}
