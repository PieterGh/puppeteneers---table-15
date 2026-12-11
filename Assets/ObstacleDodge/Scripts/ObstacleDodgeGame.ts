import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {RightHandPuppetStrings, TheatrePuppetState} from "../../Marionnette/Scripts/RightHandPuppetStrings"
import {TooneMilestone} from "../../Scripts/TooneMilestone"
import {Primitives} from "../../Scripts/SpatialMesh"
import {OBSTACLE_SHAPES} from "./MedievalObstacleMeshes"
import {buildMarker, buildTomato} from "./TomatoMeshes"
import {BIRD_HEIGHT, BIRD_WIDTH, buildBird} from "./BirdMeshes"
import {DodgeUi} from "./DodgeUi"
import {registerButtonStyleHost} from "./ButtonStyle"
import {DEBRIS_COUNT, DodgeEffects} from "./DodgeEffects"
import {DodgeSound} from "./DodgeSound"
import {LearnUi} from "./LearnUi"
import {LearnMode} from "./LearnMode"
import {duckMusicFor, isIntroDone, releaseMusicDuck} from "../../Scripts/MusicDuck"
import {loadBestScore, loadBestTime, saveBestScore, saveBestTime} from "./DodgeStorage"

/** Applaudissements du public à la fin d'une partie (son généré dans Assets/GeneratedSFX). */
const APPLAUSE: AudioTrackAsset = (() => {
  try {
    return requireAsset("../../Toone_Applaudissements.wav") as AudioTrackAsset
  } catch (e) {
    print("[Dodge] applaudissements introuvables")
    return null
  }
})()

/** Crowd sounds: boo when you lose, applause when the streak multiplier goes up. */
function loadTrack(load: () => unknown, name: string): AudioTrackAsset | null {
  try {
    return load() as AudioTrackAsset
  } catch (e) {
    print("[Dodge] sound not found: " + name)
    return null
  }
}
/** Voix du présentateur (même voix que l'ouverture) quand on lance le mode Learn. */
const LEARN_VOICE = loadTrack(() => requireAsset("../Audio/Toone_Voix_Learn.mp3"), "Toone_Voix_Learn")
const LEARN_VOICE_SECONDS = 7.9
// « Watch out, my friend! Obstacles lie ahead. Keep your puppet moving! » — même voix, au bouton Obstacle Dodge.
const OBSTACLE_VOICE = loadTrack(() => requireAsset("../Audio/Toone_Voix_Obstacles.mp3"), "Toone_Voix_Obstacles")
const OBSTACLE_VOICE_SECONDS = 5.2
/** Si le discours d'ouverture ne signale jamais sa fin, le menu apparaît quand même après ce délai. */
const MENU_WAIT_MAX_SECONDS = 45
// « Oh dear! A rather unhappy audience! Dodge those tomatoes and save the show! » — au bouton Tomato Dodge.
const TOMATO_VOICE = loadTrack(() => requireAsset("../Audio/Toone_Voix_Tomates.mp3"), "Toone_Voix_Tomates")
const TOMATO_VOICE_SECONDS = 6.2
// « The stage is yours! Step into the world of Toone, and let the magic of theatre unfold! » — au bouton Experience Mode.
const EXPERIENCE_VOICE = loadTrack(() => requireAsset("../Audio/Toone_Voix_Experience.mp3"), "Toone_Voix_Experience")
const EXPERIENCE_VOICE_SECONDS = 7.2
// « Every great story needs a hero! Choose your puppet, and let the adventure begin! » — au bouton Character selection.
const CHARACTER_VOICE = loadTrack(() => requireAsset("../Audio/Toone_Voix_Personnages.mp3"), "Toone_Voix_Personnages")
const CHARACTER_VOICE_SECONDS = 6.9
const CROWD_BOO = loadTrack(() => requireAsset("../Audio/Crowd_Boo_Vrai.wav"), "Crowd_Boo_Vrai")
const CROWD_CHEER = loadTrack(() => requireAsset("../Audio/Crowd_Applause.wav"), "Crowd_Applause")

type Mode = "MENU" | "FREE" | "PLAYING" | "GAME_OVER" | "LEARN"
type Kind = "OBSTACLES" | "TOMATO"

/** Obstacle meshes are about 5 cm; this makes them readable next to the ~58 cm puppet. */
const OBSTACLE_SIZE = 1.5
/** The puppet jumps this much higher while the game runs, so the obstacles can be cleared. */
const GAME_JUMP_SCALE = 1.8
/** Seconds the scene freezes on a hit, with debris flying, before the game-over menu shows. */
const HIT_FX_SECONDS = 1.3
/** Birds fly this much faster than the obstacles slide. */
const BIRD_SPEED = 1.15
/** Minimum seconds between a bird and a ground obstacle reaching the puppet, so both can always be dodged. */
const BIRD_OBSTACLE_GAP = 1.3
/** Tomatoes start this far in front of the theatre facade (the invisible crowd), in cm. */
const CROWD_Z = 45

class Tomato {
  object: SceneObject
  marker: SceneObject
  t = 0
  dur = 1.2
  x0 = 0
  y0 = 0
  z0 = 0
  x1 = 0
  y1 = 0
  z1 = 0
  arc = 14
  /** Seconds since it landed; negative while still flying. */
  splat = -1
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
  @input
  @allowUndefined
  sfxTomatoThrow: AudioTrackAsset
  @input
  @allowUndefined
  sfxTomatoSplat: AudioTrackAsset

  @ui.separator
  @ui.label("Tomato Dodge")
  @input
  @hint("Health lost per tomato hit (the bar is 100).")
  tomatoDamage: number = 20

  private ui: DodgeUi = null
  private learnUi: LearnUi = null
  private learn: LearnMode = null
  private learnVoice: AudioComponent = null
  /** Heure (getTime) jusqu'à laquelle une voix du présentateur parle : les boutons ne répondent pas avant. */
  private voiceUntil = 0
  /** Le menu attend la fin du discours d'ouverture avant d'apparaître. */
  private menuWaiting = false
  private menuWait = 0
  private fx: DodgeEffects = null
  private sound: DodgeSound = null
  private wasAirborne = false
  private birdWaiting = false

  @ui.separator
  @ui.label("Button label font (the carved-sign look)")
  @input
  @allowUndefined
  buttonFont: Font

  @ui.separator
  @ui.label("Character pictures (same order as the puppets: Toone, Jester, Princess, Witch, Monster)")
  @input
  @allowUndefined
  portraits: Texture[]

  private kind: Kind = "OBSTACLES"
  private tomatoes: Tomato[] = []
  private tomatoPool: Tomato[] = []
  private tomatoMesh: RenderMesh = null
  private markerMesh: RenderMesh = null
  private throwTimer = 0
  private health = 100
  private survived = 0
  private bestTime = 0
  private lastTenths = -1
  private hitPos: vec3 = null

  private mode: Mode = "MENU"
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
  private birdMeshes: RenderMesh[] = []
  private streak = 0
  private dodged = 0
  private best = 0
  private lastPhase = ""

  onAwake() {
    registerButtonStyleHost(this)
    this.createEvent("OnStartEvent").bind(() => {
      this.best = loadBestScore()
      this.bestTime = loadBestTime()
      this.sound = new DodgeSound(this.getSceneObject())
      this.fx = new DodgeEffects(this.obstacleMaterial)
      this.createEvent("UpdateEvent").bind(() => this.update(Math.min(getDeltaTime(), 1 / 20)))
    })
  }

  // ------------------------------------------------------------------ UI (all in DodgeUi.ts)

  /** Connects the UI to the game: what it needs to know, and what happens when buttons are pressed. */
  private createUi(): DodgeUi {
    return new DodgeUi(
      {
        material: this.obstacleMaterial,
        font: this.buttonFont,
        portraits: this.portraits,
        getCharacterNames: () => this.strings.getCharacterNames(),
        getCurrentCharacter: () => this.strings.getCharacterIndex(),
      },
      {
        onLearnMode: () => this.startLearn(),
        onObstacleDodge: () => this.startGame(),
        onTomatoDodge: () => this.startTomato(),
        onExperienceMode: () => this.startFree(),
        onCharacterSelection: () => this.playVoice(CHARACTER_VOICE, CHARACTER_VOICE_SECONDS),
        onChooseCharacter: (index) => {
          this.sfx(this.sfxCharacter, 0.9)
          this.strings.selectCharacter(index)
        },
        onRetry: () => this.startMode(this.kind),
        onMenu: () => this.goToMenu(),
        onButtonPress: () => this.sfx(this.sfxClick, 0.8),
        // Tant qu'une voix du présentateur parle, aucun bouton ne répond : les voix ne se coupent pas.
        isBusy: () => getTime() < this.voiceUntil,
      }
    )
  }

  /** Back to the start menu (from the in-game Menu button or the game-over panel). */
  private goToMenu() {
    this.mode = "MENU"
    this.strings.jumpScale = 1
    this.clearObstacles()
    this.stopLearnVoice()
    this.learn.stop()
    this.ui.hideScoreBoard()
    this.ui.showMenu()
  }

  // ------------------------------------------------------------------ Learn Mode (LearnMode.ts + LearnUi.ts)

  /** The instructor's panel and the lessons. Created together with the other UI. */
  private createLearn() {
    this.learnUi = new LearnUi(
      {
        material: this.obstacleMaterial,
        font: this.buttonFont,
        portrait: this.portraits && this.portraits.length > 1 ? this.portraits[1] : undefined,
        instructorName: "Master Jester",
      },
      {
        onSkip: () => this.learn.skip(),
        onExit: () => this.goToMenu(),
        onReplay: () => this.learn.start(),
        onButtonPress: () => this.sfx(this.sfxClick, 0.8),
      }
    )
    this.learnUi.build()
    this.learn = new LearnMode(this.learnUi, this.fx, () => this.strings.getPuppetInput(), {
      onLessonDone: () => this.sfx(this.sfxDodge, 0.9),
      onFinished: () => this.sfx(this.sfxNewBest, 1),
      onAutoExit: () => this.goToMenu(),
    })
  }

  private startLearn() {
    this.sfx(this.sfxStart, 0.9)
    this.playLearnVoice()
    this.mode = "LEARN"
    this.strings.jumpScale = 1
    this.ui.hideAll()
    this.clearObstacles()
    this.clearEffects()
    this.learn.start()
  }

  /** « Every great puppeteer starts somewhere! … » — la musique se baisse pendant la voix. */
  private playLearnVoice() {
    this.playVoice(LEARN_VOICE, LEARN_VOICE_SECONDS)
  }

  /** Le présentateur parle (Learn ou Obstacle Dodge) : la musique se baisse pendant la voix. */
  private playVoice(track: AudioTrackAsset, seconds: number) {
    if (!track) return
    try {
      if (!this.learnVoice) this.learnVoice = this.getSceneObject().createComponent("Component.AudioComponent") as AudioComponent
      if (this.learnVoice.isPlaying()) this.learnVoice.stop(false)
      this.learnVoice.audioTrack = track
      this.learnVoice.volume = 1
      this.learnVoice.play(1)
      duckMusicFor(seconds)
      this.voiceUntil = getTime() + seconds
    } catch (e) {
      print("[Dodge] Learn voice failed: " + e)
    }
  }

  /** On quitte le mode Learn : la voix s'arrête et la musique remonte. */
  private stopLearnVoice() {
    try {
      if (this.learnVoice && this.learnVoice.isPlaying()) this.learnVoice.stop(false)
    } catch (e) {}
    this.voiceUntil = 0
    releaseMusicDuck()
  }

  /** The theatre went away (or restarted): hide all UI, obstacles and effects. */
  private hideEverything() {
    this.strings.jumpScale = 1
    this.stopLearnVoice()
    this.learn.stop()
    this.ui.hideAll()
    this.clearObstacles()
    this.clearEffects()
  }

  /** Stops any running hit effect and clears popups and debris. */
  private clearEffects() {
    this.fx.hide()
    this.fxTimer = 0
    this.pendingMenu = null
  }

  // ------------------------------------------------------------------ sound

  private sfx(track: AudioTrackAsset, volume = 1) {
    this.sound.play(track, volume)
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
    // The menu shows as soon as the theatre is placed (curtains still opening), not only once they are open.
    const live = (phase === "THEATRE_REVEAL" || phase === "PERFORMANCE") && state !== null
    if (phase !== this.lastPhase) {
      this.lastPhase = phase
      print("[Dodge] phase " + phase + " puppetState=" + (state !== null))
    }
    if (!live) {
      // Theatre not up (yet, or restarted): hide everything, back to the menu next time.
      if (this.ui) {
        this.hideEverything()
        this.mode = "MENU"
      }
      return
    }
    if (!this.ui) {
      try {
        this.ui = this.createUi()
        this.ui.build()
        this.createLearn()
        print("[Dodge] ui built")
      } catch (e) {
        this.ui = null
        print("[Dodge] ui build failed: " + e)
        return
      }
    }
    if (this.world !== state.anchor) {
      this.world = state.anchor
      this.clearObstacles()
      this.fx.setWorld(this.world)
      this.ui.attach(this.world, state)
      this.learnUi.attach(this.world, state)
      this.mode = "MENU"
      // Le menu n'apparaît qu'une fois le discours d'ouverture du présentateur fini (voir plus bas).
      this.menuWaiting = true
      this.menuWait = 0
    }
    if (this.menuWaiting) {
      this.menuWait += dt
      // Sécurité : si la voix ne se termine jamais (son absent…), le menu apparaît quand même.
      if (isIntroDone() || this.menuWait > MENU_WAIT_MAX_SECONDS) {
        this.menuWaiting = false
        if (this.mode === "MENU") this.ui.showMenu()
      }
    }
    this.fx.update(dt, state)
    this.jumpSound(state)
    if (this.mode === "LEARN") {
      this.learn.update(dt, state)
      return
    }
    if (this.mode === "GAME_OVER" && this.fxTimer > 0) {
      this.updateHitFx(dt)
      return
    }
    if (this.mode !== "PLAYING") {
      if (this.mode === "GAME_OVER" || this.mode === "MENU") {
        this.stepObstacles(dt, state, false)
        this.stepTomatoes(dt, state, false)
      }
      return
    }
    if (this.kind === "TOMATO") {
      this.updateTomatoGame(dt, state)
      return
    }
    this.elapsed += dt
    this.speed = this.startSpeed + this.acceleration * this.elapsed
    this.spawnTimer -= dt
    if (this.spawnTimer <= 0) {
      if (!this.birdWaiting && this.canSpawn(state, false)) {
        this.spawn(state)
        const f = Math.max(0.45, 1 - this.elapsed / 90)
        this.spawnTimer = (this.spawnMin + Math.random() * (this.spawnMax - this.spawnMin)) * f
      } else {
        this.spawnTimer = 0.15 // a bird is waiting or about to arrive: try again in a moment
      }
    }
    if (this.elapsed > this.birdsStartAfter) {
      this.birdTimer -= dt
      if (this.birdTimer <= 0) {
        if (this.canSpawn(state, true)) {
          this.birdWaiting = false
          this.spawnBird(state)
          this.birdTimer = (this.birdMin + Math.random() * (this.birdMax - this.birdMin)) * Math.max(0.6, 1 - this.elapsed / 120)
        } else {
          // An obstacle is about to arrive. The bird waits, and no new obstacles are spawned meanwhile,
          // so it is not starved when obstacles come quickly.
          this.birdWaiting = true
          this.birdTimer = 0.15
        }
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
      o.x -= this.speed * (o.bird ? BIRD_SPEED : 1) * dt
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
          if (mult > before) this.sfx(CROWD_CHEER, 0.8) // combo: the crowd applauds
          const base = o.bird ? this.birdPoints : this.dodgePoints + (o.jumped ? this.jumpBonus : 0)
          const pts = base * mult
          this.dodgedPoints += pts
          this.fx.popup(state, "+" + pts + (mult > 1 ? "  x" + mult : ""), o.bird ? "BIRD" : o.jumped ? "JUMP" : "", o.bird || o.jumped)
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

  /**
   * A bird (jumping hurts) and a ground obstacle (you must jump) that reach the puppet at nearly the same
   * moment cannot both be dodged. So a new one is only spawned when no entity of the other kind would
   * arrive within BIRD_OBSTACLE_GAP seconds of it.
   */
  private canSpawn(state: TheatrePuppetState, bird: boolean): boolean {
    const px = state.top.x
    const speedOf = (isBird: boolean) => this.speed * (isBird ? BIRD_SPEED : 1)
    const arrival = (x: number, isBird: boolean) => (x - px) / speedOf(isBird)
    const newArrival = arrival(state.stage.width / 2 + 4, bird)
    for (const o of this.obstacles) {
      if (o.bird === bird) continue
      // Already past the puppet: no longer a danger.
      if (o.x + o.width / 2 < px - state.length * 0.05) continue
      if (Math.abs(arrival(o.x, o.bird) - newArrival) < BIRD_OBSTACLE_GAP) return false
    }
    return true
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

  // ------------------------------------------------------------------ Tomato Dodge

  /** One game tick: survive, throw tomatoes from the invisible crowd, lose health when one hits. */
  private updateTomatoGame(dt: number, state: TheatrePuppetState) {
    this.elapsed += dt
    this.survived += dt
    this.throwTimer -= dt
    if (this.throwTimer <= 0) {
      this.throwTomato(state)
      // Later in the run the crowd sometimes throws two at once.
      if (this.elapsed > 20 && Math.random() < 0.25) this.throwTomato(state)
      const base = Math.max(0.5, 1.5 - this.elapsed * 0.014)
      this.throwTimer = base * (0.75 + Math.random() * 0.5)
    }
    const dead = this.stepTomatoes(dt, state, true)
    this.updateScoreText()
    if (dead) this.gameOver(state)
  }

  private throwTomato(state: TheatrePuppetState) {
    const t = this.tomatoPool.pop() ?? this.makeTomato()
    const half = state.stage.width / 2 - 4
    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
    // Aimed near where the puppet is now, a little off, so you have to move or jump.
    const tx = clamp(state.top.x + (Math.random() - 0.5) * 28, -half, half)
    t.x1 = tx
    t.y1 = state.stage.floor + state.length * (0.12 + Math.random() * 0.55)
    t.z1 = state.stage.z
    t.x0 = clamp(tx + (Math.random() - 0.5) * 50, -half - 14, half + 14)
    t.y0 = state.stage.floor + 6 + Math.random() * 12
    t.z0 = CROWD_Z
    t.dur = Math.max(0.85, 1.5 - this.elapsed * 0.01)
    t.arc = 10 + Math.random() * 10
    t.t = 0
    t.splat = -1
    t.object.setParent(this.world)
    t.object.enabled = true
    t.object.getTransform().setLocalScale(new vec3(1.5, 1.5, 1.5))
    t.marker.setParent(this.world)
    t.marker.enabled = true
    t.marker.getTransform().setLocalPosition(new vec3(t.x1, state.stage.floor + 0.3, t.z1))
    t.marker.getTransform().setLocalScale(new vec3(0.4, 0.4, 0.4))
    this.tomatoes.push(t)
    this.sfx(this.sfxTomatoThrow, 0.5)
  }

  /** Moves the tomatoes along their arcs. Returns true when one hits the puppet and the health runs out. */
  private stepTomatoes(dt: number, state: TheatrePuppetState, collide: boolean): boolean {
    let dead = false
    const feet = Math.max(state.stage.floor, state.top.y - state.length * 0.98)
    for (let i = this.tomatoes.length - 1; i >= 0; i--) {
      const t = this.tomatoes[i]
      if (t.splat >= 0) {
        // Already landed: the tomato shrinks away, then goes back to the pool.
        t.splat += dt
        const k = Math.max(0, 1 - t.splat / 0.2)
        const sc = 1.5 * k
        t.object.getTransform().setLocalScale(new vec3(sc, sc, sc))
        if (t.splat >= 0.2) this.recycleTomato(t, i)
        continue
      }
      t.t += dt / t.dur
      const u = Math.min(1, t.t)
      const x = t.x0 + (t.x1 - t.x0) * u
      const z = t.z0 + (t.z1 - t.z0) * u
      const y = t.y0 + (t.y1 - t.y0) * u + t.arc * 4 * u * (1 - u)
      const tr = t.object.getTransform()
      tr.setLocalPosition(new vec3(x, y, z))
      tr.setLocalRotation(quat.fromEulerVec(new vec3(t.t * 5, t.t * 3, t.t * 7)))
      const m = 0.4 + 0.6 * u
      t.marker.getTransform().setLocalScale(new vec3(m, m, m))
      if (t.t < 1) continue
      // Landed on the stage plane.
      t.splat = 0
      const near = Math.abs(t.x1 - state.top.x) < state.length * 0.1 + 2.4
      const bodyHit = t.y1 >= feet - 1 && t.y1 <= feet + state.length * 0.8
      const hit = collide && near && bodyHit
      this.fx.burst(state, t.x1, t.y1, false, 0, hit ? 10 : 5, t.z1)
      t.marker.enabled = false
      this.sfx(this.sfxTomatoSplat, hit ? 0.9 : 0.4)
      if (hit) {
        this.health = Math.max(0, this.health - this.tomatoDamage)
        this.ui.setHealth(this.health / 100)
        this.fx.popup(state, "-" + this.tomatoDamage, "", false, {color: new vec4(1, 0.25, 0.2, 1), duration: 1.0, scale: 1.4, rise: 8, shake: 0.6})
        if (this.health <= 0) {
          this.hitPos = new vec3(t.x1, t.y1, t.z1)
          dead = true
        }
      }
    }
    return dead
  }

  private recycleTomato(t: Tomato, index: number) {
    t.object.enabled = false
    t.marker.enabled = false
    this.tomatoes.splice(index, 1)
    this.tomatoPool.push(t)
  }

  private clearTomatoes() {
    for (const t of this.tomatoes) {
      t.object.enabled = false
      t.marker.enabled = false
      this.tomatoPool.push(t)
    }
    this.tomatoes = []
  }

  private makeTomato(): Tomato {
    const t = new Tomato()
    if (!this.tomatoMesh) {
      const prim = new Primitives()
      buildTomato(prim)
      const holder = global.scene.createSceneObject("DodgeMeshBuilder")
      const visual = holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      prim.render(visual)
      this.tomatoMesh = visual.mesh
      holder.destroy()
    }
    if (!this.markerMesh) {
      const prim = new Primitives()
      buildMarker(prim)
      const holder = global.scene.createSceneObject("DodgeMeshBuilder")
      const visual = holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      prim.render(visual)
      this.markerMesh = visual.mesh
      holder.destroy()
    }
    t.object = global.scene.createSceneObject("DodgeTomato")
    const v = t.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    v.mesh = this.tomatoMesh
    v.mainMaterial = this.obstacleMaterial
    t.marker = global.scene.createSceneObject("DodgeTomatoMarker")
    const mv = t.marker.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    mv.mesh = this.markerMesh
    mv.mainMaterial = this.obstacleMaterial
    return t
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
    this.clearTomatoes()
    for (const o of this.obstacles) {
      o.object.enabled = false
      this.pool.push(o)
    }
    this.obstacles = []
  }

  // ------------------------------------------------------------------ flow

  private startGame() {
    this.startMode("OBSTACLES")
    this.playVoice(OBSTACLE_VOICE, OBSTACLE_VOICE_SECONDS)
  }

  private startTomato() {
    this.startMode("TOMATO")
    this.playVoice(TOMATO_VOICE, TOMATO_VOICE_SECONDS)
  }

  private startMode(kind: Kind) {
    this.kind = kind
    this.sfx(this.sfxStart, 0.9)
    this.mode = "PLAYING"
    this.strings.jumpScale = GAME_JUMP_SCALE
    this.ui.showPlaying(kind)
    this.clearObstacles()
    this.clearEffects()
    this.elapsed = 0
    this.birdTimer = 0
    this.birdWaiting = false
    this.dodgedPoints = 0
    this.score = 0
    this.streak = 0
    this.dodged = 0
    this.speed = this.startSpeed
    this.spawnTimer = 1.2
    // Tomato Dodge: full health, survival clock at zero, health bar and a different score text position.
    this.health = 100
    this.survived = 0
    this.throwTimer = 1.8
    this.lastTenths = -1
    this.ui.setHealth(1)
    this.updateScoreText()
  }

  private startFree() {
    this.mode = "FREE"
    this.strings.jumpScale = 1
    this.ui.showExperience()
    this.clearObstacles()
    this.playVoice(EXPERIENCE_VOICE, EXPERIENCE_VOICE_SECONDS)
  }

  private gameOver(state: TheatrePuppetState) {
    this.mode = "GAME_OVER"
    this.strings.jumpScale = 1
    const tomato = this.kind === "TOMATO"
    const tenths = Math.floor(this.survived * 10)
    const record = tomato ? tenths > this.bestTime : this.score > this.best
    if (record) {
      if (tomato) {
        this.bestTime = tenths
        saveBestTime(tenths)
      } else {
        this.best = this.score
        saveBestScore(this.best)
      }
    }
    this.ui.showScoreBoard()
    this.updateScoreText()
    // Freeze, burst, shake, and only then show the menu.
    this.pendingMenu = {
      title: "GAME OVER",
      sub: tomato
        ? "Survived " + (tenths / 10).toFixed(1) + " s" + (record ? "   NEW BEST!" : "   Best " + (this.bestTime / 10).toFixed(1) + " s")
        : "Score " + this.score + (record ? "   NEW BEST!" : "   Best " + this.best) + "   Dodged " + this.dodged,
      record,
    }
    this.sfx(this.sfxHit, 1)
    this.fxTimer = HIT_FX_SECONDS
    this.hitShake = 0
    this.startHitFx(state)
  }

  private startHitFx(state: TheatrePuppetState) {
    if (this.kind === "TOMATO") {
      const at = this.hitPos ?? new vec3(state.top.x, state.stage.floor + state.length * 0.4, state.stage.z)
      this.fx.burst(state, at.x, at.y, false, 0, DEBRIS_COUNT, at.z)
      this.fx.popup(state, "SPLAT!", "", false, {color: new vec4(1, 0.2, 0.15, 1), duration: 1.5, scale: 2, rise: 6, shake: 1.2})
      this.ui.setScoreColor(new vec4(1, 0.25, 0.2, 1))
      return
    }
    const o = this.hitObstacle
    const feet = Math.max(state.stage.floor, state.top.y - state.length * 0.98)
    const hitX = o ? o.x : state.top.x
    const hitY = o ? (o.bird ? o.y : state.stage.floor + o.height * 0.6) : feet + 10
    this.fx.burst(state, hitX, hitY, o && o.bird)
    this.fx.popup(state, "OUCH!", "", false, {color: new vec4(1, 0.2, 0.15, 1), duration: 1.5, scale: 2, rise: 6, shake: 1.2})
    if (this.streak >= 3) {
      this.fx.popup(state, "STREAK LOST", "x" + this.streak, false, {color: new vec4(0.8, 0.8, 0.85, 1), duration: 1.5, scale: 1.4, rise: -4, shake: 0, offsetY: -16})
    }
    this.ui.setScoreColor(new vec4(1, 0.25, 0.2, 1))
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
      this.ui.setScoreColor(new vec4(1, 1, 1, 1))
      this.ui.showGameOver(this.pendingMenu.title, this.pendingMenu.sub)
      this.sfx(this.pendingMenu.record ? this.sfxNewBest : this.sfxGameOver, 0.9)
      // The crowd cheers a new best and boos a plain loss.
      if (this.pendingMenu.record) {
        if (APPLAUSE) this.sfx(APPLAUSE, 1)
      } else {
        this.sfx(CROWD_BOO, 0.9)
      }
      this.pendingMenu = null
      this.hitObstacle = null
    }
  }

  private updateScoreText() {
    if (this.kind === "TOMATO") {
      const tenths = Math.floor(this.survived * 10)
      if (tenths === this.lastTenths) return
      this.lastTenths = tenths
      this.ui.setScoreText("TIME " + (tenths / 10).toFixed(1) + " s\nBEST " + (Math.max(this.bestTime, tenths) / 10).toFixed(1) + " s\nHEALTH")
      return
    }
    const mult = this.multiplier()
    this.ui.setScoreText(
      "SCORE " + this.score + "\nBEST " + Math.max(this.best, this.score) +
      "\nSTREAK " + this.streak + (mult > 1 ? "  x" + mult : "")
    )
  }

}
