import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {addContentToElement} from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory"
import {RightHandPuppetStrings, TheatrePuppetState} from "../../Marionnette/Scripts/RightHandPuppetStrings"
import {TooneMilestone} from "../../Scripts/TooneMilestone"
import {Primitives} from "../../Scripts/SpatialMesh"
import {OBSTACLE_SHAPES} from "./MedievalObstacleMeshes"

type Mode = "MENU" | "FREE" | "PLAYING" | "GAME_OVER"

/** Obstacle meshes are about 5 cm; this makes them readable next to the ~58 cm puppet. */
const OBSTACLE_SIZE = 1.5
/** The puppet jumps this much higher while the game runs, so the obstacles can be cleared. */
const GAME_JUMP_SCALE = 1.8
const BEST_KEY = "dodgeBestScore"
/** Text size is in points; this turns it into a readable size in centimetres. */
const TEXT_SCALE = 1

class Obstacle {
  object: SceneObject
  visual: RenderMeshVisual
  x = 0
  width = 4
  height = 3
  /** The puppet was in the air while overlapping this obstacle. */
  jumped = false
  passed = false
}

/**
 * Obstacle-dodge game for the theatre puppet.
 * The start menu, score board and "Menu" button sit beside the theatre, on the facade plane
 * (same depth as the theatre front), so they never cover the stage.
 * Medieval obstacles (barrels, stone walls, spike fences, hay bales, banners) slide across the
 * stage from right to left. Jump over them (flick the hand up) or step aside.
 * Score: survival time + points per obstacle dodged, a bonus for jumping it, and a streak multiplier.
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
  @hint("Vertex-colour material used for the obstacles and the wooden boards (same as the theatre material).")
  obstacleMaterial: Material

  @input
  @hint("Obstacle speed at the start, cm/s.")
  startSpeed: number = 24

  @input
  @hint("Speed gained per second of survival, cm/s.")
  acceleration: number = 0.4

  @input
  @hint("Seconds between obstacles (min).")
  spawnMin: number = 1.5

  @input
  @hint("Seconds between obstacles (max).")
  spawnMax: number = 2.8

  @input
  @hint("Points for each obstacle dodged (before the streak multiplier).")
  dodgePoints: number = 10

  @input
  @hint("Extra points when the obstacle was jumped over.")
  jumpBonus: number = 5

  private mode: Mode = "MENU"
  private menuRoot: SceneObject = null
  private menuTitle: Text = null
  private menuSub: Text = null
  private scoreRoot: SceneObject = null
  private scoreText: Text = null
  private menuButton: SceneObject = null
  private menuBuilt = false
  private obstacles: Obstacle[] = []
  private pool: Obstacle[] = []
  private meshes: RenderMesh[] = []
  private world: SceneObject = null
  private spawnTimer = 0
  private elapsed = 0
  private speed = 24
  private score = 0
  private survival = 0
  private streak = 0
  private dodged = 0
  private best = 0
  private lastPhase = ""

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => {
      this.best = this.loadBest()
      this.createEvent("UpdateEvent").bind(() => this.update(Math.min(getDeltaTime(), 1 / 20)))
    })
  }

  // ------------------------------------------------------------------ main loop

  private update(dt: number) {
    if (!this.strings || !this.toone) return
    const state = this.strings.getTheatrePuppetState()
    const phase = this.toone.getExperiencePhase()
    const live = phase === "PERFORMANCE" && state !== null
    if (phase !== this.lastPhase) {
      this.lastPhase = phase
      print("[Dodge] phase " + phase + " puppetState=" + (state !== null))
    }
    if (!live) {
      // Theatre not up (yet, or restarted): hide everything, back to the menu next time.
      if (this.menuBuilt) {
        this.hideAll()
        this.mode = "MENU"
      }
      return
    }
    if (!this.menuBuilt) {
      try {
        this.buildUi()
        print("[Dodge] ui built")
      } catch (e) {
        this.menuBuilt = false
        print("[Dodge] ui build failed: " + e)
        return
      }
    }
    if (this.world !== state.anchor) {
      this.world = state.anchor
      this.clearObstacles()
      this.menuRoot.setParent(this.world)
      this.scoreRoot.setParent(this.world)
      this.menuButton.setParent(this.world)
      this.layoutUi(state)
      this.mode = "MENU"
      this.showMenu("PUPPET THEATRE", "Choose a mode")
    }
    if (this.mode !== "PLAYING") {
      if (this.mode === "GAME_OVER" || this.mode === "MENU") this.stepObstacles(dt, state, false)
      return
    }
    this.elapsed += dt
    this.speed = this.startSpeed + this.acceleration * this.elapsed
    this.survival += dt * 5
    this.spawnTimer -= dt
    if (this.spawnTimer <= 0) {
      this.spawn(state)
      const f = Math.max(0.45, 1 - this.elapsed / 90)
      this.spawnTimer = (this.spawnMin + Math.random() * (this.spawnMax - this.spawnMin)) * f
    }
    if (this.stepObstacles(dt, state, true)) {
      this.gameOver()
      return
    }
    this.score = Math.floor(this.survival) + this.dodgedPoints
    this.updateScoreText()
  }

  private dodgedPoints = 0

  private multiplier(): number {
    return Math.min(5, 1 + Math.floor(this.streak / 3))
  }

  /** Moves obstacles left, scores the ones passed, removes the ones that left. Returns true when the puppet is hit. */
  private stepObstacles(dt: number, state: TheatrePuppetState, collide: boolean): boolean {
    const left = -state.stage.width / 2 - 6
    const feet = Math.max(state.stage.floor, state.top.y - state.length * 0.98)
    const airborne = feet > state.stage.floor + 0.8
    const puppetHalf = state.length * 0.03
    let hit = false
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i]
      o.x -= this.speed * dt
      const tr = o.object.getTransform()
      const p = tr.getLocalPosition()
      tr.setLocalPosition(new vec3(o.x, p.y, p.z))
      if (collide) {
        const overlapX = Math.abs(o.x - state.top.x) < o.width / 2 + puppetHalf
        if (overlapX && feet < state.stage.floor + o.height) hit = true
        if (overlapX && airborne) o.jumped = true
        if (!o.passed && o.x + o.width / 2 < state.top.x - puppetHalf) {
          o.passed = true
          this.streak++
          this.dodged++
          const pts = (this.dodgePoints + (o.jumped ? this.jumpBonus : 0)) * this.multiplier()
          this.dodgedPoints += pts
        }
      }
      if (o.x < left) {
        o.object.enabled = false
        this.pool.push(o)
        this.obstacles.splice(i, 1)
      }
    }
    return hit
  }

  private spawn(state: TheatrePuppetState) {
    const o = this.pool.pop() ?? this.makeObstacle()
    const kind = Math.floor(Math.random() * OBSTACLE_SHAPES.length)
    const shape = OBSTACLE_SHAPES[kind]
    const scale = OBSTACLE_SIZE * (0.95 + Math.random() * 0.25)
    o.visual.mesh = this.getMesh(kind)
    o.width = shape.width * scale
    o.height = shape.height * scale
    o.x = state.stage.width / 2 + 4
    o.jumped = false
    o.passed = false
    o.object.setParent(this.world)
    o.object.enabled = true
    const tr = o.object.getTransform()
    tr.setLocalScale(new vec3(scale, scale, scale))
    // Meshes sit on y = 0; the stage floor is the origin plane.
    tr.setLocalPosition(new vec3(o.x, state.stage.floor, state.stage.z))
    this.obstacles.push(o)
  }

  private getMesh(kind: number): RenderMesh {
    if (!this.meshes[kind]) {
      const prim = new Primitives()
      OBSTACLE_SHAPES[kind].build(prim)
      const holder = global.scene.createSceneObject("DodgeMeshBuilder")
      const visual = holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      prim.render(visual)
      this.meshes[kind] = visual.mesh
      holder.destroy()
    }
    return this.meshes[kind]
  }

  private makeObstacle(): Obstacle {
    const o = new Obstacle()
    o.object = global.scene.createSceneObject("DodgeObstacle")
    o.visual = o.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    o.visual.mainMaterial = this.obstacleMaterial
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
    this.strings.jumpScale = GAME_JUMP_SCALE
    this.menuRoot.enabled = false
    this.menuButton.enabled = true
    this.scoreRoot.enabled = true
    this.clearObstacles()
    this.elapsed = 0
    this.survival = 0
    this.dodgedPoints = 0
    this.score = 0
    this.streak = 0
    this.dodged = 0
    this.speed = this.startSpeed
    this.spawnTimer = 1.2
    this.updateScoreText()
  }

  private startFree() {
    this.mode = "FREE"
    this.strings.jumpScale = 1
    this.menuRoot.enabled = false
    this.menuButton.enabled = true
    this.scoreRoot.enabled = false
    this.clearObstacles()
  }

  private gameOver() {
    this.mode = "GAME_OVER"
    this.strings.jumpScale = 1
    const record = this.score > this.best
    if (record) {
      this.best = this.score
      this.saveBest(this.best)
    }
    this.scoreRoot.enabled = true
    this.updateScoreText()
    this.showMenu(
      "GAME OVER",
      "Score " + this.score + (record ? "  NEW BEST!" : "  (best " + this.best + ")") + "\n" + this.dodged + " obstacles dodged"
    )
  }

  private showMenu(title: string, sub: string) {
    this.menuTitle.text = title
    this.menuSub.text = sub
    this.menuRoot.enabled = true
    this.menuButton.enabled = false
  }

  private hideAll() {
    this.strings.jumpScale = 1
    this.menuRoot.enabled = false
    this.menuButton.enabled = false
    this.scoreRoot.enabled = false
    this.clearObstacles()
  }

  private updateScoreText() {
    const mult = this.multiplier()
    this.scoreText.text =
      "SCORE " + this.score + "\nBEST " + Math.max(this.best, this.score) +
      "\nSTREAK " + this.streak + (mult > 1 ? "  x" + mult : "")
  }

  private loadBest(): number {
    try {
      return global.persistentStorageSystem.store.getInt(BEST_KEY) || 0
    } catch (e) {
      return 0
    }
  }

  private saveBest(value: number) {
    try {
      global.persistentStorageSystem.store.putInt(BEST_KEY, value)
    } catch (e) {
      print("[Dodge] could not save best score: " + e)
    }
  }

  // ------------------------------------------------------------------ UI (beside the theatre, on the facade plane)

  /** Left of the facade: the menu. Right of the facade: score board and the Menu button. */
  private layoutUi(state: TheatrePuppetState) {
    // Half the facade width: the facade is 210 wide, the stage opening 156 (model proportions).
    const half = (state.stage.width / 2) * (105 / 78)
    const side = half + 17
    const y = (state.stage.floor + state.stage.ceiling) / 2
    this.menuRoot.getTransform().setLocalPosition(new vec3(-side, y, 1.5))
    this.scoreRoot.getTransform().setLocalPosition(new vec3(side, y + 8, 1.5))
    this.menuButton.getTransform().setLocalPosition(new vec3(side, y - 13, 1.5))
  }

  private buildUi() {
    this.menuBuilt = true
    this.menuRoot = global.scene.createSceneObject("DodgeMenu")
    this.makeBoard(this.menuRoot, 30, 38)
    this.menuTitle = this.makeText(this.menuRoot, "PUPPET THEATRE", new vec3(0, 14, 0), 120)
    this.menuSub = this.makeText(this.menuRoot, "Choose a mode", new vec3(0, 9, 0), 90)
    this.makeButton(this.menuRoot, "Dodge Game", new vec3(0, 1, 0), new vec3(24, 7, 1), () => this.startGame())
    this.makeButton(this.menuRoot, "Free Mode", new vec3(0, -9, 0), new vec3(24, 7, 1), () => this.startFree())

    this.scoreRoot = global.scene.createSceneObject("DodgeScore")
    this.makeBoard(this.scoreRoot, 30, 17)
    this.scoreText = this.makeText(this.scoreRoot, "SCORE 0", new vec3(0, 0, 0), 120)
    this.scoreRoot.enabled = false

    this.menuButton = global.scene.createSceneObject("DodgeMenuButton")
    this.makeButton(this.menuButton, "Menu", vec3.zero(), new vec3(18, 6, 1), () => {
      this.mode = "MENU"
      this.strings.jumpScale = 1
      this.clearObstacles()
      this.scoreRoot.enabled = false
      this.showMenu("PUPPET THEATRE", "Choose a mode")
    })

    this.menuRoot.enabled = false
    this.menuButton.enabled = false
  }

  /** A wooden board with a gold border, behind a panel. */
  private makeBoard(parent: SceneObject, w: number, h: number) {
    const obj = global.scene.createSceneObject("Board")
    obj.setParent(parent)
    const visual = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    const prim = new Primitives()
    prim.box(0, 0, -0.9, w + 1.6, h + 1.6, 0.6, [0.85, 0.6, 0.18, 1])
    prim.box(0, 0, -0.5, w, h, 0.6, [0.24, 0.12, 0.05, 1])
    prim.render(visual)
    visual.mainMaterial = this.obstacleMaterial
  }

  private makeText(parent: SceneObject, text: string, pos: vec3, size: number): Text {
    const obj = global.scene.createSceneObject("DodgeText")
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(pos)
    obj.getTransform().setLocalScale(new vec3(TEXT_SCALE, TEXT_SCALE, TEXT_SCALE))
    const t = obj.createComponent("Component.Text") as Text
    t.size = size
    t.horizontalAlignment = HorizontalAlignment.Center
    t.verticalAlignment = VerticalAlignment.Center
    t.text = text
    return t
  }

  private makeButton(parent: SceneObject, label: string, pos: vec3, size: vec3, onPress: () => void): SceneObject {
    const obj = global.scene.createSceneObject("DodgeButton_" + label)
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(pos)
    const button = obj.createComponent(Button.getTypeName()) as Button
    ;(button as any)._size = size
    addContentToElement(obj, {text: label, textSize: 100})
    button.initialize()
    button.onTriggerUp.add(() => onPress())
    return obj
  }
}
