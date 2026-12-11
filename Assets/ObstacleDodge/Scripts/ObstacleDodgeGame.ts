import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {ElementContent} from "UIKit.lspkg/Scripts/Components/Content/ElementContent"
import {IMAGE_MATERIAL_ASSET} from "UIKit.lspkg/Scripts/Utility/Assets"
import {addContentToElement} from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory"
import {RightHandPuppetStrings, TheatrePuppetState} from "../../Marionnette/Scripts/RightHandPuppetStrings"
import {TooneMilestone} from "../../Scripts/TooneMilestone"
import {Primitives} from "../../Scripts/SpatialMesh"
import {OBSTACLE_SHAPES} from "./MedievalObstacleMeshes"
import {BIRD_HEIGHT, BIRD_WIDTH, buildBird} from "./BirdMeshes"

type Mode = "MENU" | "FREE" | "PLAYING" | "GAME_OVER"

/** Obstacle meshes are about 5 cm; this makes them readable next to the ~58 cm puppet. */
const OBSTACLE_SIZE = 1.5
/** The puppet jumps this much higher while the game runs, so the obstacles can be cleared. */
const GAME_JUMP_SCALE = 1.8
const POPUP_SECONDS = 1.1
/** Seconds the scene freezes on a hit, with debris flying, before the game-over menu shows. */
const HIT_FX_SECONDS = 1.3
const DEBRIS_SECONDS = 1.2
const DEBRIS_COUNT = 22
const DEBRIS_COLORS: [number, number, number, number][] = [[0.95, 0.2, 0.15, 1], [1, 0.8, 0.2, 1], [0.95, 0.95, 0.9, 1]]
/** Popup text is scaled up so it reads from a distance. */
const POPUP_SCALE = 2.2
/** Room in the character panel (one button per puppet). */
const MAX_CHARACTERS = 5
const BEST_KEY = "dodgeBestScore"
/** Text size is in points; this turns it into a readable size in centimetres. */
const TEXT_SCALE = 1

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

class Obstacle {
  object: SceneObject
  visual: RenderMeshVisual
  x = 0
  width = 4
  height = 3
  /** The puppet was in the air while overlapping this obstacle. */
  jumped = false
  passed = false
  /** Birds fly at head height: do not jump into them. */
  bird = false
  y = 0
  flap = 0
  frame = 0
}

/**
 * Obstacle-dodge game for the theatre puppet.
 * The start menu, score board and "Menu" button sit beside the theatre, on the facade plane
 * (same depth as the theatre front), so they never cover the stage.
 * Medieval obstacles (barrels, stone walls, spike fences, hay bales, banners) slide across the
 * stage from right to left. Jump over them (flick the hand up) or step aside.
 * Birds cross the sky at head height: jumping into one hurts, so time your jumps (or stay low).
 * Score: only dodges count. Points per obstacle or bird dodged, a bonus for jumping an obstacle,
 * and a streak multiplier. A floating "+points" shows above the puppet each time you score.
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

  @input
  @hint("Points for each bird dodged (before the streak multiplier).")
  birdPoints: number = 15

  @input
  @hint("Seconds before the first bird appears.")
  birdsStartAfter: number = 8

  @input
  @hint("Seconds between birds (min).")
  birdMin: number = 3.5

  @input
  @hint("Seconds between birds (max).")
  birdMax: number = 7

  // ---- sound effects (all optional: a missing sound is simply skipped)
  @ui.separator
  @ui.label("Sound effects")
  @input
  @allowUndefined
  sfxClick: AudioTrackAsset
  @input
  @allowUndefined
  sfxCharacter: AudioTrackAsset
  @input
  @allowUndefined
  sfxStart: AudioTrackAsset
  @input
  @allowUndefined
  sfxJump: AudioTrackAsset
  @input
  @allowUndefined
  sfxDodge: AudioTrackAsset
  @input
  @allowUndefined
  sfxStreak: AudioTrackAsset
  @input
  @allowUndefined
  sfxBird: AudioTrackAsset
  @input
  @allowUndefined
  sfxHit: AudioTrackAsset
  @input
  @allowUndefined
  sfxGameOver: AudioTrackAsset
  @input
  @allowUndefined
  sfxNewBest: AudioTrackAsset

  private voices: AudioComponent[] = []
  private nextVoice = 0
  private wasAirborne = false

  @ui.separator
  @ui.label("Character pictures (same order as the puppets: Toone, Jester, Princess, Witch, Monster)")
  @input
  @allowUndefined
  portraits: Texture[]

  private charFrames: SceneObject[] = []
  private charSub: Text = null
  private overRoot: SceneObject = null
  private overTitle: Text = null
  private overSub: Text = null
  private charLabels: Text[] = []

  private mode: Mode = "MENU"
  private menuRoot: SceneObject = null
  private charRoot: SceneObject = null
  private charButtons: SceneObject[] = []
  private contentOf = new Map<SceneObject, ElementContent>()
  private charHeader: Text = null
  private puppetButton: SceneObject = null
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
  private birdTimer = 0
  private fxTimer = 0
  private pendingMenu: {title: string; sub: string; record: boolean} | null = null
  private hitObstacle: Obstacle = null
  private hitShake = 0
  private debris: Debris[] = []
  private debrisMeshes: RenderMesh[] = []
  private popups: Popup[] = []
  private birdMeshes: RenderMesh[] = []
  private streak = 0
  private dodged = 0
  private best = 0
  private lastPhase = ""

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => {
      this.best = this.loadBest()
      // A few audio voices so quick sounds (dodge + jump + bird) can overlap.
      for (let i = 0; i < 4; i++) this.voices.push(this.getSceneObject().createComponent("Component.AudioComponent") as AudioComponent)
      this.createEvent("UpdateEvent").bind(() => this.update(Math.min(getDeltaTime(), 1 / 20)))
    })
  }

  // ------------------------------------------------------------------ sound

  private sfx(track: AudioTrackAsset, volume = 1) {
    if (!track || this.voices.length === 0) return
    const v = this.voices[this.nextVoice]
    this.nextVoice = (this.nextVoice + 1) % this.voices.length
    try {
      v.audioTrack = track
      v.volume = volume
      v.play(1)
    } catch (e) {
      print("[Dodge] sound failed: " + e)
    }
  }

  /** Plays the jump sound when the puppet leaves the ground. */
  private jumpSound(state: TheatrePuppetState) {
    const feet = state.top.y - state.length * 0.98
    const airborne = feet > state.stage.floor + 2
    if (airborne && !this.wasAirborne && (this.mode === "PLAYING" || this.mode === "FREE")) this.sfx(this.sfxJump, 0.8)
    this.wasAirborne = airborne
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
      this.charRoot.setParent(this.world)
      this.scoreRoot.setParent(this.world)
      this.menuButton.setParent(this.world)
      this.overRoot.setParent(this.world)
      this.layoutUi(state)
      this.mode = "MENU"
      this.showMenu("PUPPET THEATRE", "Choose a mode")
    }
    this.updatePopups(dt)
    this.updateDebris(dt, state)
    this.jumpSound(state)
    if (this.mode === "GAME_OVER" && this.fxTimer > 0) {
      this.updateHitFx(dt)
      return
    }
    if (this.mode !== "PLAYING") {
      if (this.mode === "GAME_OVER" || this.mode === "MENU") this.stepObstacles(dt, state, false)
      return
    }
    this.elapsed += dt
    this.speed = this.startSpeed + this.acceleration * this.elapsed
    this.spawnTimer -= dt
    if (this.spawnTimer <= 0) {
      this.spawn(state)
      const f = Math.max(0.45, 1 - this.elapsed / 90)
      this.spawnTimer = (this.spawnMin + Math.random() * (this.spawnMax - this.spawnMin)) * f
    }
    if (this.elapsed > this.birdsStartAfter) {
      this.birdTimer -= dt
      if (this.birdTimer <= 0) {
        this.spawnBird(state)
        this.birdTimer = (this.birdMin + Math.random() * (this.birdMax - this.birdMin)) * Math.max(0.6, 1 - this.elapsed / 120)
      }
    }
    if (this.stepObstacles(dt, state, true)) {
      this.gameOver(state)
      return
    }
    this.score = this.dodgedPoints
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
      o.x -= this.speed * (o.bird ? 1.15 : 1) * dt
      if (o.bird) {
        o.flap += dt
        const frame = Math.floor(o.flap / 0.13) % 2
        if (frame !== o.frame) {
          o.frame = frame
          o.visual.mesh = this.getBirdMesh(frame as 0 | 1)
        }
      }
      const tr = o.object.getTransform()
      const p = tr.getLocalPosition()
      tr.setLocalPosition(new vec3(o.x, p.y, p.z))
      if (collide) {
        const overlapX = Math.abs(o.x - state.top.x) < o.width / 2 + puppetHalf
        if (o.bird) {
          // The bird hits the head and hat region of the puppet.
          const headTop = feet + state.length * 0.82
          const headBottom = feet + state.length * 0.55
          if (overlapX && o.y - o.height / 2 < headTop && o.y + o.height / 2 > headBottom) {
            hit = true
            this.hitObstacle = o
          }
        } else {
          if (overlapX && feet < state.stage.floor + o.height) {
            hit = true
            this.hitObstacle = o
          }
          if (overlapX && airborne) o.jumped = true
        }
        if (!o.passed && o.x + o.width / 2 < state.top.x - puppetHalf) {
          o.passed = true
          this.streak++
          this.dodged++
          const before = Math.min(5, 1 + Math.floor((this.streak - 1) / 3))
          const mult = this.multiplier()
          this.sfx(mult > before ? this.sfxStreak : this.sfxDodge, mult > before ? 0.9 : 0.7)
          const base = o.bird ? this.birdPoints : this.dodgePoints + (o.jumped ? this.jumpBonus : 0)
          const pts = base * mult
          this.dodgedPoints += pts
          this.showPopup(state, "+" + pts + (mult > 1 ? "  x" + mult : ""), o.bird ? "BIRD" : o.jumped ? "JUMP" : "", o.bird || o.jumped)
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
    o.bird = false
    o.object.setParent(this.world)
    o.object.enabled = true
    const tr = o.object.getTransform()
    tr.setLocalScale(new vec3(scale, scale, scale))
    // Meshes sit on y = 0; the stage floor is the origin plane.
    tr.setLocalPosition(new vec3(o.x, state.stage.floor, state.stage.z))
    this.obstacles.push(o)
  }

  private spawnBird(state: TheatrePuppetState) {
    this.sfx(this.sfxBird, 0.6)
    const o = this.pool.pop() ?? this.makeObstacle()
    const scale = 1.5
    o.bird = true
    o.jumped = false
    o.passed = false
    o.flap = 0
    o.frame = 0
    o.width = BIRD_WIDTH * scale
    o.height = BIRD_HEIGHT * scale
    o.visual.mesh = this.getBirdMesh(0)
    o.x = state.stage.width / 2 + 4
    // Just above a standing puppet's hat; some fly higher and only catch big jumps.
    const offset = Math.random() < 0.7 ? 4 : 11
    o.y = Math.min(state.stage.floor + state.length * 0.82 + offset, state.stage.ceiling - 4)
    o.object.setParent(this.world)
    o.object.enabled = true
    const tr = o.object.getTransform()
    tr.setLocalScale(new vec3(scale, scale, scale))
    tr.setLocalPosition(new vec3(o.x, o.y, state.stage.z))
    this.obstacles.push(o)
  }

  private getBirdMesh(pose: 0 | 1): RenderMesh {
    if (!this.birdMeshes[pose]) {
      const prim = new Primitives()
      buildBird(prim, pose)
      const holder = global.scene.createSceneObject("DodgeMeshBuilder")
      const visual = holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      prim.render(visual)
      this.birdMeshes[pose] = visual.mesh
      holder.destroy()
    }
    return this.birdMeshes[pose]
  }

  // ------------------------------------------------------------------ score popups above the puppet

  private showPopup(
    state: TheatrePuppetState, main: string, tag: string, special: boolean,
    opts: {color?: vec4; duration?: number; scale?: number; rise?: number; shake?: number; offsetY?: number} = {}
  ) {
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

  private hidePopups() {
    this.hideDebris()
    this.fxTimer = 0
    this.pendingMenu = null
    for (const p of this.popups) {
      p.age = 99
      p.object.enabled = false
    }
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
    this.overRoot.enabled = false
    this.sfx(this.sfxStart, 0.9)
    this.mode = "PLAYING"
    this.strings.jumpScale = GAME_JUMP_SCALE
    this.menuRoot.enabled = false
    this.menuButton.enabled = true
    this.scoreRoot.enabled = true
    this.clearObstacles()
    this.hidePopups()
    this.scoreText.textFill.color = new vec4(1, 1, 1, 1)
    this.elapsed = 0
    this.birdTimer = 0
    this.dodgedPoints = 0
    this.score = 0
    this.streak = 0
    this.dodged = 0
    this.speed = this.startSpeed
    this.spawnTimer = 1.2
    this.updateScoreText()
  }

  private startFree() {
    this.overRoot.enabled = false
    this.mode = "FREE"
    this.strings.jumpScale = 1
    this.menuRoot.enabled = false
    this.menuButton.enabled = true
    this.scoreRoot.enabled = false
    this.clearObstacles()
  }

  private gameOver(state: TheatrePuppetState) {
    this.mode = "GAME_OVER"
    this.strings.jumpScale = 1
    const record = this.score > this.best
    if (record) {
      this.best = this.score
      this.saveBest(this.best)
    }
    this.scoreRoot.enabled = true
    this.updateScoreText()
    // Freeze, burst, shake, and only then show the menu.
    this.pendingMenu = {
      title: "GAME OVER",
      sub: "Score " + this.score + (record ? "   NEW BEST!" : "   Best " + this.best) + "   Dodged " + this.dodged,
      record,
    }
    this.sfx(this.sfxHit, 1)
    this.fxTimer = HIT_FX_SECONDS
    this.hitShake = 0
    this.startHitFx(state)
  }

  private startHitFx(state: TheatrePuppetState) {
    const o = this.hitObstacle
    const feet = Math.max(state.stage.floor, state.top.y - state.length * 0.98)
    const hitX = o ? o.x : state.top.x
    const hitY = o ? (o.bird ? o.y : state.stage.floor + o.height * 0.6) : feet + 10
    this.burst(state, hitX, hitY, o && o.bird)
    this.showPopup(state, "OUCH!", "", false, {color: new vec4(1, 0.2, 0.15, 1), duration: 1.5, scale: 2, rise: 6, shake: 1.2})
    if (this.streak >= 3) {
      this.showPopup(state, "STREAK LOST", "x" + this.streak, false, {color: new vec4(0.8, 0.8, 0.85, 1), duration: 1.5, scale: 1.4, rise: -4, shake: 0, offsetY: -16})
    }
    this.scoreText.textFill.color = new vec4(1, 0.25, 0.2, 1)
  }

  /** Runs while the scene is frozen after a hit: the obstacle that hit you shakes, then the menu appears. */
  private updateHitFx(dt: number) {
    this.fxTimer -= dt
    this.hitShake += dt
    const o = this.hitObstacle
    if (o && o.object.enabled) {
      const k = Math.max(0, this.fxTimer / HIT_FX_SECONDS)
      const tr = o.object.getTransform()
      const p = tr.getLocalPosition()
      tr.setLocalPosition(new vec3(o.x + Math.sin(this.hitShake * 70) * 0.7 * k, p.y, p.z))
    }
    if (this.fxTimer <= 0 && this.pendingMenu) {
      this.scoreText.textFill.color = new vec4(1, 1, 1, 1)
      this.showGameOver(this.pendingMenu.title, this.pendingMenu.sub)
      this.sfx(this.pendingMenu.record ? this.sfxNewBest : this.sfxGameOver, 0.9)
      this.pendingMenu = null
      this.hitObstacle = null
    }
  }

  // ------------------------------------------------------------------ hit burst (debris / feathers)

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

  private burst(state: TheatrePuppetState, x: number, y: number, feathers: boolean) {
    for (let i = 0; i < DEBRIS_COUNT; i++) {
      let d = this.debris.find((q) => q.age >= DEBRIS_SECONDS)
      if (!d) {
        d = new Debris()
        d.object = global.scene.createSceneObject("DodgeDebris")
        d.visual = d.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
        d.visual.mainMaterial = this.obstacleMaterial
        this.debris.push(d)
      }
      // Birds burst into dark feathers' colours: reuse the white/gold pieces for sparks, red for impact.
      d.visual.mesh = this.getDebrisMesh(feathers ? 2 : i % DEBRIS_COLORS.length)
      d.object.setParent(this.world)
      d.object.enabled = true
      d.age = 0
      d.size = 1.6 + Math.random() * 1.8
      d.pos = new vec3(x, y, state.stage.z)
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

  private hideDebris() {
    for (const d of this.debris) {
      d.age = 99
      d.object.enabled = false
    }
  }

  /** The "Game over" panel with Retry and Menu, under the theatre. */
  private showGameOver(title: string, sub: string) {
    this.overTitle.text = title
    this.overSub.text = sub
    this.menuRoot.enabled = false
    this.charRoot.enabled = false
    this.menuButton.enabled = false
    this.overRoot.enabled = true
  }

  private showMenu(title: string, sub: string) {
    this.overRoot.enabled = false
    this.menuTitle.text = title
    this.menuSub.text = sub
    this.menuRoot.enabled = true
    this.charRoot.enabled = false
    this.menuButton.enabled = false
  }

  /** Opens the "choose your puppet" panel in place of the menu. */
  private showCharacters() {
    this.refreshCharacterLabels()
    this.menuRoot.enabled = false
    this.charRoot.enabled = true
  }

  private chooseCharacter(index: number) {
    this.sfx(this.sfxCharacter, 0.9)
    this.strings.selectCharacter(index)
    // Stay in this panel so characters are easy to try one after the other.
    this.refreshCharacterLabels()
  }

  private refreshCharacterLabels() {
    const names = this.strings.getCharacterNames()
    const current = this.strings.getCharacterIndex()
    this.charHeader.text = "CHOOSE PUPPET"
    this.charSub.text = "Playing: " + names[current]
    for (let i = 0; i < this.charButtons.length; i++) {
      const holder = this.charButtons[i]
      holder.enabled = i < names.length
      this.charFrames[i].enabled = i === current
    }
  }

  private hideAll() {
    this.overRoot.enabled = false
    this.strings.jumpScale = 1
    this.menuRoot.enabled = false
    this.charRoot.enabled = false
    this.menuButton.enabled = false
    this.scoreRoot.enabled = false
    this.clearObstacles()
    this.hidePopups()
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
    this.charRoot.getTransform().setLocalPosition(new vec3(-side, y, 1.5))
    this.scoreRoot.getTransform().setLocalPosition(new vec3(side, y + 8, 1.5))
    this.menuButton.getTransform().setLocalPosition(new vec3(side, y - 13, 1.5))
    // Under the theatre: the facade bottom is at -79.4 / 53.2 of the (negative) stage floor height.
    const bottom = (-state.stage.floor / 53.2) * -79.4
    this.overRoot.getTransform().setLocalPosition(new vec3(0, bottom - 16, 1.5))
  }

  private buildUi() {
    this.menuBuilt = true
    this.menuRoot = global.scene.createSceneObject("DodgeMenu")
    this.makeBoard(this.menuRoot, 30, 48)
    this.menuTitle = this.makeText(this.menuRoot, "PUPPET THEATRE", new vec3(0, 19, 0), 120)
    this.menuSub = this.makeText(this.menuRoot, "Choose a mode", new vec3(0, 14, 0), 90)
    this.makeButton(this.menuRoot, "Dodge Game", new vec3(0, 5, 0), new vec3(24, 7, 1), () => this.startGame())
    this.makeButton(this.menuRoot, "Free Mode", new vec3(0, -5, 0), new vec3(24, 7, 1), () => this.startFree())
    this.puppetButton = this.makeButton(this.menuRoot, "Character selection", new vec3(0, -15, 0), new vec3(24, 7, 1), () => this.showCharacters())

    // Character selection panel (same place as the menu).
    this.charRoot = global.scene.createSceneObject("DodgeCharacters")
    this.makeBoard(this.charRoot, 30, 96)
    this.charHeader = this.makeText(this.charRoot, "CHOOSE PUPPET", new vec3(0, 43, 0), 120)
    this.charSub = this.makeText(this.charRoot, "", new vec3(0, 38.5, 0), 90)
    const names = this.strings.getCharacterNames()
    // Pictures in a 2-column grid; a lone last tile is centred.
    const count = Math.min(MAX_CHARACTERS, names.length)
    for (let i = 0; i < MAX_CHARACTERS; i++) {
      const row = Math.floor(i / 2)
      const lone = i === count - 1 && count % 2 === 1
      const x = lone ? 0 : i % 2 === 0 ? -7.2 : 7.2
      const y = 25 - row * 22
      const frame = this.makeFrame(this.charRoot, 14.8, 21, new vec3(x, y, 0))
      // The tile is an empty button; the picture and the name sit on top of it.
      const holder = this.makeButton(this.charRoot, "", new vec3(x, y, 0), new vec3(13, 19.4, 1), () => this.chooseCharacter(i))
      this.makePicture(this.charRoot, this.portraits ? this.portraits[i] : null, new vec3(x, y + 2.6, 0.3), 9.6)
      this.charLabels.push(this.makeText(this.charRoot, names[i] ?? "", new vec3(x, y - 6.8, 0.3), 80))
      this.charButtons.push(holder)
      this.charFrames.push(frame)
      holder.enabled = i < names.length
      frame.enabled = false
    }
    this.makeButton(this.charRoot, "Back", new vec3(0, -41, 0), new vec3(24, 6, 1), () => this.showMenu("PUPPET THEATRE", "Choose a mode"))
    this.charRoot.enabled = false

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

    // Game-over panel under the theatre: a clear Retry button.
    this.overRoot = global.scene.createSceneObject("DodgeGameOver")
    this.makeBoard(this.overRoot, 56, 28)
    this.overTitle = this.makeText(this.overRoot, "GAME OVER", new vec3(0, 9.5, 0), 170)
    this.overSub = this.makeText(this.overRoot, "", new vec3(0, 3.5, 0), 100)
    this.makeButton(this.overRoot, "Retry", new vec3(-13, -6.5, 0), new vec3(24, 8, 1), () => this.startGame())
    this.makeButton(this.overRoot, "Menu", new vec3(13, -6.5, 0), new vec3(24, 8, 1), () => {
      this.mode = "MENU"
      this.strings.jumpScale = 1
      this.clearObstacles()
      this.scoreRoot.enabled = false
      this.showMenu("PUPPET THEATRE", "Choose a mode")
    })
    this.overRoot.enabled = false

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

  /** A square picture in the panel (world-space UIKit image material). */
  private makePicture(parent: SceneObject, texture: Texture | null, pos: vec3, size: number) {
    if (!texture) return
    const obj = global.scene.createSceneObject("CharacterPicture")
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(pos)
    obj.getTransform().setLocalScale(new vec3(size, size, 1))
    const image = obj.createComponent("Component.Image") as Image
    image.mainMaterial = IMAGE_MATERIAL_ASSET.clone()
    image.mainPass.baseTex = texture
    image.stretchMode = StretchMode.Stretch
    image.renderOrder = 20
  }

  /** Gold frame that lights up behind the selected character. */
  private makeFrame(parent: SceneObject, w: number, h: number, pos: vec3): SceneObject {
    const obj = global.scene.createSceneObject("SelectionFrame")
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(new vec3(pos.x, pos.y, -0.1))
    const visual = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    const prim = new Primitives()
    prim.box(0, 0, 0, w, h, 0.1, [1, 0.8, 0.2, 1])
    prim.render(visual)
    visual.mainMaterial = this.obstacleMaterial
    return obj
  }

  private makeButton(parent: SceneObject, label: string, pos: vec3, size: vec3, onPress: () => void): SceneObject {
    const obj = global.scene.createSceneObject("DodgeButton_" + label)
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(pos)
    const button = obj.createComponent(Button.getTypeName()) as Button
    ;(button as any)._size = size
    this.contentOf.set(obj, addContentToElement(obj, {text: label, textSize: 100}))
    button.initialize()
    button.onTriggerUp.add(() => {
      this.sfx(this.sfxClick, 0.8)
      onPress()
    })
    return obj
  }
}
