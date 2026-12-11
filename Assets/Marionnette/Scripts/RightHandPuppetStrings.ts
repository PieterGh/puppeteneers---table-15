/**
 * RightHandPuppetStrings: drives the Toone marionette inside the theatre with the RIGHT hand.
 *
 *  - thumb tip   -> string to the puppet's LEFT hand (the forearm swings, the elbow bends)
 *  - pinky tip   -> string to the puppet's RIGHT hand
 *  - palm centre -> string to the puppet's head (it carries the whole body)
 *  - whole-hand move / turn / tilt -> the puppet walks across the stage, turns, leans and jumps
 *
 * Visuals: every hand string goes down to the floor, every puppet string goes up to the theatre ceiling.
 * The puppet only exists while the theatre is up (from the THEATRE_REVEAL phase of TooneMilestone, when the curtains start to open).
 * In the Lens Studio preview there is no tracked hand, so a small demo wave drives the strings instead.
 */
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {Attache, PantinToone} from "./PantinToone"
import {TooneMilestone} from "../../Scripts/TooneMilestone"

// These strings are drawn straight (zero sag), so one segment gives the same
// shape with one renderable per string instead of five.
const RECESS_FRONT = [-1.5, 4, 0] // theatre "front" per presentation mode (mode 2 adds depth + 2)
// Lowering the hand by less than this (cm) keeps the theatre puppet standing straight: the hand can
// settle and shake when you take the puppet without its knees bending. Lower than that, it crouches
// and then sits on the stage.
const STAND_DEADZONE_CM = 4
// Raising the hand by less than this (cm, in puppet units) keeps the puppet standing on the stage floor: it only
// leaves the ground when you really lift your hand, not when it drifts up a little while you hold it forward.
const LIFT_DEADZONE_CM = 6
// For this long after the hand appears, the "ground" height follows the lowest height the palm reaches
// (the hand is still settling in front of you), so holding it forward puts the puppet on the floor.
const SETTLE_SECONDS = 1.5
// How far the bar can go down, as a share of the puppet length (the stage floor stops it seated).
const MAX_DROP = 0.45

/** Hand state, expressed relative to the pose the hand had when it appeared (the rest pose). */
class HandPose {
  tracked = false
  /** Palm, thumb tip and pinky tip, world space. */
  palm = vec3.zero()
  thumb = vec3.zero()
  pinky = vec3.zero()
  /** Hand angles in radians: yaw (turn), roll (tilt sideways), pitch (fingers up/down). */
  yaw = 0
  roll = 0
  pitch = 0
  /** Hand axes: fingers direction, towards the pinky side, and palm normal. */
  f = new vec3(0, 0, -1)
  r = new vec3(1, 0, 0)
  n = new vec3(0, 1, 0)
}

interface Rig {
  puppet: PantinToone
  toWorld: (local: vec3) => vec3
  rot: () => quat
  restTop: vec3
  /** The floor puppet hangs from the hand: it follows the palm one-to-one and keeps facing you. */
  follow?: boolean
}

/** One string inside the shared string mesh (all strings are drawn in a single draw call). */
class StringLine {
  index = 0
  visible = true
}

type CharacterEntry = {label: string; theatre: PantinToone; floor: PantinToone}

/** Selectable characters: menu label and the scene-object suffix ("Marionnette_<key>"). */
const CHARACTERS: [string, string][] = [
  ["Jester", "Bouffon"],
  ["Princess", "Princesse"],
  ["Witch", "Sorciere"],
  ["Monster", "Monstre"],
]

/** What the player's right hand is doing right now (used by Learn Mode to recognise the movements). */
export type PuppetInput = {
  /** A right hand is tracked (or the editor demo hand is running). */
  tracked: boolean
  /** How far the hand is raised, in puppet cm (negative = lowered). */
  vertical: number
  /** Thumb movement, in puppet cm (0 when resting). */
  thumb: number
  /** Pinky movement, in puppet cm (0 when resting). */
  pinky: number
  /** Hand roll and pitch, in radians (the puppet tilts and leans with them). */
  roll: number
  pitch: number
}

export type TheatrePuppetState = {
  anchor: SceneObject
  /** Top of the puppet's bar, in anchor space (cm). Feet are at top.y - length * 0.98. */
  top: vec3
  length: number
  stage: {width: number; floor: number; ceiling: number; z: number}
}

@component
export class RightHandPuppetStrings extends BaseScriptComponent {
  @input
  @hint("The puppet (PantinToone component on Marionnette_Toone).")
  puppet: PantinToone

  @input
  @hint("The second puppet standing on the floor (PantinToone on Marionnette_Toone_Floor). Your hand strings connect to this one; the theatre puppet copies it.")
  floorPuppet: PantinToone

  @input
  @hint("The TooneMilestone component: gives the placed theatre and its size.")
  toone: TooneMilestone

  @ui.separator
  @ui.label("Strength (all adjustable)")
  @input
  @hint("Master strength. Multiplies every hand movement before it reaches the puppet. 1 = normal, 2 = twice as strong.")
  strength: number = 1

  @input
  @hint("Thumb and pinky strings: how far the puppet hands move per cm of finger movement (before master strength).")
  armStrength: number = 4

  @input
  @hint("Finger movements smaller than this (cm) are ignored, so a resting hand does not shake the arms.")
  fingerDeadzoneCm: number = 0.25

  @input
  @hint("How smooth the thumb and pinky are (lower = smoother and calmer, higher = more direct).")
  fingerSmoothing: number = 14

  @input
  @hint("Extra boost for SMALL thumb and pinky movements (1 = none). Tiny finger moves already lift the puppet's hands clearly, big ones are not exaggerated further.")
  fingerBoost: number = 1.5

  @input
  @hint("Palm string: how far the puppet travels across the stage per cm of hand movement (before master strength).")
  moveStrength: number = 1.2

  @input
  @hint("How strongly hand yaw, roll and pitch turn, tilt and lean the puppet (before master strength).")
  turnStrength: number = 1

  @input
  @hint("How high the puppet jumps when the hand is flicked upwards (before master strength).")
  jumpStrength: number = 1

  @input
  @hint("Upward hand speed (cm/s) needed to trigger a jump.")
  jumpSpeedCm: number = 45

  @input
  @hint("How quickly the head follows the hand (higher = snappier, lower = smoother).")
  responsiveness: number = 14

  @ui.separator
  @ui.label("Strings")
  @input
  @hint("How far below your hand the floor puppet stands, in cm. Smaller = closer and easier to see.")
  floorBelowHandCm: number = 60

  @input
  @hint("Pushes the floor puppet this far in front of your hand (cm), so you can see it without looking straight down.")
  floorForwardCm: number = 0

  @input
  @hint("Material of the strings (light colour so they are visible on Specs).")
  stringMaterial: Material

  @input
  @hint("Thickness (cm) of the metal rod that reaches from the floor puppet up to your palm.")
  rodThicknessCm: number = 0.35

  @input
  @hint("String thickness in cm.")
  stringThicknessCm: number = 0.05

  @ui.separator
  @ui.label("Testing")
  @input
  @hint("DEBUG: show the puppet and strings right away, 80 cm in front of you, without placing the theater. Works in Lens Studio and on Specs.")
  debugMode: boolean = false

  @input
  @hint("Show a demo hand wave when no hand is tracked inside Lens Studio.")
  demoInEditor: boolean = true

  /**
   * Freestyle (default): lowering the hand makes the theatre puppet crouch and sit. Turn it off
   * with setFreestyle(false) for a guided start (the puppet then always stays standing), and back
   * on when the player is free.
   */
  private freestyle = true

  setFreestyle(on: boolean) {
    this.freestyle = on
  }

  private hands: HandInputData
  private camera: Transform
  private batch: MeshBuilder
  private batchDirty = false
  private nextString = 0
  private handStrings: StringLine[] = []
  private puppetStrings: StringLine[] = []
  private rest: HandPose = null
  private yaw = 0
  private roll = 0
  private pitch = 0
  private smoothPalm = vec3.zero()
  private smoothThumb = vec3.zero()
  private smoothPinky = vec3.zero()
  private visualHand: HandPose = null
  private smoothed = false
  private nSign = 1
  private restThumbLocal = vec3.zero()
  private restPinkyLocal = vec3.zero()
  private thumbLocal = vec3.zero()
  private pinkyLocal = vec3.zero()
  private jumpTime = -1
  private jumpCooldown = 0
  private lastPalmY = 0
  private time = 0
  private active = false
  private floorActive = false
  // Floor stage is placed once, then stays put in the world (it must not follow the head).
  private floorPlaced = false
  private floorLook: vec3 = null
  private ceilingLocal: vec3[] = []
  private theatre: SceneObject = null
  private debugStage: SceneObject = null
  private debugPlaced = false
  private puppetObject: SceneObject = null
  private floorObject: SceneObject = null
  private floorStage: SceneObject = null
  private gameState: TheatrePuppetState = null
  private puppetInput: PuppetInput = {tracked: false, vertical: 0, thumb: 0, pinky: 0, roll: 0, pitch: 0}
  /** Multiplies the jump height (the obstacle game raises it while it is running). */
  public jumpScale = 1

  /** For the obstacle game: where the theatre puppet is, in theatre-anchor space (null while there is no theatre). */
  /** The latest hand movement, for tutorials. */
  getPuppetInput(): PuppetInput {
    return this.puppetInput
  }

  getTheatrePuppetState(): TheatrePuppetState {
    return this.gameState
  }

  // ---------------------------------------------------------------- character selection

  private roster: CharacterEntry[] = []
  private current = 0

  /** Names of the puppets the player can choose from. */
  getCharacterNames(): string[] {
    return this.roster.map((c) => c.label)
  }

  getCharacterIndex(): number {
    return this.current
  }

  /** Switches both puppets (theatre and floor) to another character. Safe to call at any time. */
  selectCharacter(index: number) {
    if (index < 0 || index >= this.roster.length || index === this.current) return
    const next = this.roster[index]
    const oldTheatre = this.puppetObject
    const oldFloor = this.floorObject
    this.current = index
    this.puppet = next.theatre
    this.floorPuppet = next.floor
    this.puppetObject = next.theatre.getSceneObject()
    this.floorObject = next.floor ? next.floor.getSceneObject() : null
    if (oldTheatre && oldTheatre !== this.puppetObject) oldTheatre.enabled = false
    if (oldFloor && oldFloor !== this.floorObject) oldFloor.enabled = false
    // The new puppets take over the current visibility.
    if (this.puppetObject) this.puppetObject.enabled = this.active
    if (this.floorObject) this.floorObject.enabled = this.floorActive
    this.gameState = null
    // The new puppets must not fly in from where they were last left: put them on their target in one go, and
    // keep the strings hidden for a moment so no string is seen stretching to the old position.
    if (next.theatre) next.theatre.placerDUnBloc()
    if (next.floor) next.floor.placerDUnBloc()
    this.stringsHidden = 0.25
  }

  /** Seconds left during which strings stay hidden (just after switching character). */
  private stringsHidden = 0
  private restSettle = 0

  /** The original puppet plus every "Marionnette_<Name>" / "Marionnette_<Name>_Floor" pair found in the scene. */
  private buildRoster() {
    this.roster = [{label: "Toone", theatre: this.puppet, floor: this.floorPuppet}]
    const find = (name: string): PantinToone => {
      const count = global.scene.getRootObjectsCount()
      for (let i = 0; i < count; i++) {
        const obj = global.scene.getRootObject(i)
        if (obj.name === name) return obj.getComponent(PantinToone.getTypeName()) as PantinToone
      }
      return null
    }
    for (const [label, key] of CHARACTERS) {
      const theatre = find("Marionnette_" + key)
      const floor = find("Marionnette_" + key + "_Floor")
      if (theatre) this.roster.push({label, theatre, floor})
    }
  }

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.start())
  }

  private start() {
    if (!this.puppet || !this.toone) {
      print("RightHandPuppetStrings: puppet or toone input is missing.")
      return
    }
    this.puppetObject = this.puppet.getSceneObject()
    if (this.floorPuppet) this.floorObject = this.floorPuppet.getSceneObject()
    this.buildRoster()
    this.floorStage = global.scene.createSceneObject("FloorStage")
    this.floorStage.setParent(this.getSceneObject())
    this.hands = HandInputData.getInstance()
    this.camera = WorldCameraFinderProvider.getInstance().getComponent().getTransform()
    this.createStringBatch()
    for (let i = 0; i < 3; i++) {
      this.handStrings.push(this.createString("HandString_" + i))
      this.puppetStrings.push(this.createString("PuppetString_" + i))
    }
    this.setActive(false)
    this.setFloorActive(false)
    this.createEvent("UpdateEvent").bind(() => this.update())
    this.createEvent("LateUpdateEvent").bind(() => this.drawStrings())
  }

  // ---------------------------------------------------------------- activation

  /** Debug stand-in for the theatre: same frame (floor, ceiling, +Z towards you), placed once in front of the viewer. */
  private getDebugStage(): SceneObject {
    if (!this.debugStage) {
      this.debugStage = global.scene.createSceneObject("DebugStage")
      this.debugStage.setParent(this.getSceneObject())
    }
    if (!this.debugPlaced) {
      const look = this.userForward()
      const eye = this.camera.getWorldPosition()
      const tr = this.debugStage.getTransform()
      tr.setWorldPosition(eye.add(look.uniformScale(80)).add(new vec3(0, -10, 0)))
      tr.setWorldRotation(quat.angleAxis(Math.atan2(-look.x, -look.z), vec3.up()))
      this.debugPlaced = true
    }
    return this.debugStage
  }

  private setActive(on: boolean) {
    this.active = on
    if (this.puppetObject.enabled !== on) this.puppetObject.enabled = on
    for (const st of this.puppetStrings) this.hide(st)
    if (!on) this.debugPlaced = false // next debug session is placed in front of you again
    if (!on) this.demoBase = null // the editor demo hand starts calm again next time
  }

  private setFloorActive(on: boolean) {
    this.floorActive = on
    if (this.floorObject && this.floorObject.enabled !== on) this.floorObject.enabled = on
    for (const st of this.handStrings) this.hide(st)
    if (!on) { this.rest = null; this.floorPlaced = false; this.floorLook = null }
  }

  private stageFrame() {
    // With the theatre_toone model the stage measures come from the model itself.
    const metrics = this.toone.getStageMetrics()
    if (metrics) return { width: metrics.width, floor: metrics.floor, ceiling: metrics.ceiling, z: metrics.z }
    const w = this.toone.theatreWidth
    const h = this.toone.theatreHeight
    const d = this.toone.theatreDepth
    const rail = Math.min(w, h) * 0.075
    const mode = Math.max(0, Math.min(2, Math.round(this.toone.presentation)))
    const front = mode === 2 ? d + 2 : RECESS_FRONT[mode]
    return {
      width: w - 2 * rail,
      floor: -h / 2 + rail,
      ceiling: h / 2 - rail * 2.25,
      z: front - d * 0.53
    }
  }

  // ---------------------------------------------------------------- hand input

  private readHand(): HandPose {
    const p = new HandPose()
    const hand: TrackedHand = this.hands.getHand("right")
    if (!hand || !hand.isTracked()) return p
    const palm = hand.getPalmCenter() || hand.wrist.position
    p.tracked = true
    p.palm = palm
    p.thumb = hand.thumbTip.position
    p.pinky = hand.pinkyTip.position
    const fwd = hand.middleKnuckle.position.sub(hand.wrist.position)
    const across = hand.pinkyKnuckle.position.sub(hand.indexKnuckle.position)
    if (fwd.length > 1e-3 && across.length > 1e-3) {
      const f = fwd.normalize()
      const r = across.normalize()
      p.pitch = Math.asin(Math.max(-1, Math.min(1, f.y)))
      p.roll = Math.asin(Math.max(-1, Math.min(1, r.y)))
      p.yaw = Math.atan2(f.x, -f.z)
      p.f = f
      p.r = r
      p.n = f.cross(r)
    }
    return p
  }

  /**
   * A gentle fake hand used in Lens Studio, where no real hand is tracked. It holds still while the
   * curtains open (the puppet stands straight, facing you), then starts to play once the show begins.
   * Its place is frozen when it appears, so moving the preview camera does not move the puppet.
   */
  private demoHand(showStarted: boolean): HandPose {
    const p = new HandPose()
    p.tracked = true
    if (!this.demoBase) {
      const look = this.userForward()
      this.demoBase = this.camera.getWorldPosition().add(look.uniformScale(45)).add(new vec3(0, -28, 0))
      this.demoRight = look.cross(vec3.up())
      this.demoStart = -1
    }
    if (showStarted && this.demoStart < 0) this.demoStart = this.time
    const t = this.demoStart < 0 ? 0 : this.time - this.demoStart
    const a = this.demoStart < 0 ? 0 : Math.min(1, t / 2) // eases in over 2 s
    const right = this.demoRight
    const hop = Math.max(0, Math.sin(t * 0.7 - 1.2)) > 0.97 ? 14 : 0
    p.palm = this.demoBase.add(right.uniformScale(7 * a * Math.sin(t * 0.5))).add(new vec3(0, a * (3 * Math.sin(t * 1.3) + hop), 0))
    p.thumb = p.palm.add(right.uniformScale(-4)).add(new vec3(0, 6 * a * Math.max(0, Math.sin(t * 1.1)), 2))
    p.pinky = p.palm.add(right.uniformScale(4)).add(new vec3(0, 6 * a * Math.max(0, Math.sin(t * 0.9 + 2)), 2))
    p.yaw = 0.7 * a * Math.sin(t * 0.4)
    p.roll = 0.25 * a * Math.sin(t * 0.8)
    p.pitch = 0.1 * a * Math.sin(t * 0.6)
    return p
  }

  private demoBase: vec3 = null
  private demoRight = new vec3(1, 0, 0)
  private demoStart = -1

  /** Fingertip offset from the palm: x across the hand, y straight up/down in the world, z along the fingers. */
  private fingerLocal(h: HandPose, tip: vec3): vec3 {
    const d = tip.sub(h.palm)
    return new vec3(d.dot(h.r), d.y, d.dot(h.f))
  }

  private userForward(): vec3 {
    const f = this.camera.back
    const flat = new vec3(f.x, 0, f.z)
    return flat.length > 1e-3 ? flat.normalize() : new vec3(0, 0, -1)
  }

  // ---------------------------------------------------------------- main loop

  private update() {
    const dt = Math.min(getDeltaTime(), 1 / 30)
    if (dt <= 0) return
    this.time += dt
    this.stringsHidden = Math.max(0, this.stringsHidden - dt)

    const phase = this.toone.getExperiencePhase()
    const placed = this.toone.getPlacedObject()
    // The real theatre wins once it is up; in debug mode a stand-in stage floats in front of you.
    // The puppet is there from the moment the curtains start opening (THEATRE_REVEAL) and stays for the show.
    const real = (phase === "THEATRE_REVEAL" || phase === "PERFORMANCE") && placed !== null ? placed : null
    const theatre = real ?? (this.debugMode ? this.getDebugStage() : null)
    const showTheatre = theatre !== null

    let hand = this.readHand()
    if (!hand.tracked && showTheatre && this.demoInEditor && global.deviceInfoSystem.isEditor()) hand = this.demoHand(phase === "PERFORMANCE" || this.debugMode)
    this.visualHand = hand.tracked ? hand : null

    // The floor puppet waits until the reveal is complete. Debug mode is an
    // explicit stand-in for a fully revealed theatre.
    const showFloor = !!this.floorPuppet && ((phase === "PERFORMANCE" && placed !== null) || (this.debugMode && !real))
    if (showTheatre !== this.active) this.setActive(showTheatre)
    if (showFloor !== this.floorActive) this.setFloorActive(showFloor)
    if (!showTheatre && !showFloor) return
    this.theatre = theatre

    const stage = this.stageFrame()
    const anchor = showTheatre ? theatre.getTransform() : null
    const length = (this.puppet.hauteurCm * 110.28) / 85 // puppet height including its bar, in cm
    if (!hand.tracked && !this.floorPlaced) this.placeFloorStage(null)
    const floorTr = this.floorStage.getTransform()
    // Two puppets obey the same hand: the theatre one and the one standing on the floor below your hand.
    const rigs: Rig[] = []
    if (showTheatre) {
      rigs.push({
        puppet: this.puppet,
        toWorld: (l: vec3) => anchor.getWorldTransform().multiplyPoint(l),
        rot: () => anchor.getWorldRotation(),
        // At rest the soles sit exactly on the stage: the puppet stands straight when you take it.
        restTop: new vec3(0, stage.floor + (this.puppet.hauteurDebout() > 1 ? this.puppet.hauteurDebout() : length * 0.98), stage.z)
      })
      // The stage floor is a real floor: PantinToone keeps feet and hands on top of it and the
      // puppet sits down instead of sinking when the hand goes lower (height in world space).
      this.puppet.poserSol(anchor.getWorldTransform().multiplyPoint(new vec3(0, stage.floor, stage.z)).y)
    }
    if (showFloor) {
      rigs.push({
        puppet: this.floorPuppet,
        toWorld: (l: vec3) => floorTr.getWorldTransform().multiplyPoint(l),
        rot: () => floorTr.getWorldRotation(),
        restTop: new vec3(0, length * 0.98, 0),
        follow: true
      })
    }

    if (!hand.tracked) {
      // No hand: the puppets hang at rest, facing the viewer.
      this.rest = null
      this.smoothed = false
      this.puppetInput = {tracked: false, vertical: 0, thumb: 0, pinky: 0, roll: 0, pitch: 0}
      for (const rig of rigs) rig.puppet.poserTringle(rig.toWorld(rig.restTop), rig.rot())
      if (showTheatre) this.capturePuppetAnchors(rigs[0].restTop)
      this.gameState = showTheatre ? {anchor: theatre, top: rigs[0].restTop, length, stage} : null
      return
    }

    if (!this.rest) {
      this.rest = hand
      this.restSettle = SETTLE_SECONDS
      this.yaw = this.roll = this.pitch = 0
      this.lastPalmY = hand.palm.y
      this.smoothed = false
      this.restThumbLocal = this.fingerLocal(hand, hand.thumb)
      this.restPinkyLocal = this.fingerLocal(hand, hand.pinky)
      this.thumbLocal = this.restThumbLocal
      this.pinkyLocal = this.restPinkyLocal
      this.placeFloorStage(hand)
    }

    const k = 1 - Math.exp(-dt * this.responsiveness)
    if (!this.smoothed) {
      this.smoothPalm = hand.palm
      this.smoothThumb = hand.thumb
      this.smoothPinky = hand.pinky
      this.smoothed = true
    } else {
      this.smoothPalm = vec3.lerp(this.smoothPalm, hand.palm, k)
      this.smoothThumb = vec3.lerp(this.smoothThumb, hand.thumb, k)
      this.smoothPinky = vec3.lerp(this.smoothPinky, hand.pinky, k)
    }

    // Fingers are measured inside the hand's own axes and smoothed more than the palm,
    // so turning or moving the whole hand does not swing the arms and small tremors are ignored.
    const kf = 1 - Math.exp(-dt * this.fingerSmoothing)
    this.thumbLocal = vec3.lerp(this.thumbLocal, this.fingerLocal(hand, hand.thumb), kf)
    this.pinkyLocal = vec3.lerp(this.pinkyLocal, this.fingerLocal(hand, hand.pinky), kf)

    const s = Math.max(0, this.strength)

    // Hand movement in the viewer's frame (right / up / forward), mapped onto the puppet frame.
    const look = this.userForward()
    const right = look.cross(vec3.up())
    const toTheatre = (d: vec3) => new vec3(d.dot(right), d.y, -d.dot(look))

    // 1. Head: the palm string carries the body.
    if (this.restSettle > 0) {
      this.restSettle -= dt
      if (this.smoothPalm.y < this.rest.palm.y) this.rest.palm = new vec3(this.rest.palm.x, this.smoothPalm.y, this.rest.palm.z)
    }
    const palmMove = toTheatre(this.smoothPalm.sub(this.rest.palm)).uniformScale(this.moveStrength * s)
    const halfRange = stage.width / 2 - length * 0.3
    const lateral = Math.max(-halfRange, Math.min(halfRange, palmMove.x))
    // Going down: nothing within the dead zone (the puppet stays straight), then it crouches and sits.
    // While freestyle is off (e.g. during a guided demo) it never goes down.
    const down = this.freestyle ? Math.min(0, palmMove.y + STAND_DEADZONE_CM) : 0
    const up = Math.max(0, palmMove.y - LIFT_DEADZONE_CM)
    const vertical = Math.max(-length * MAX_DROP, Math.min(length * 0.35, palmMove.y >= 0 ? up : down))
    const depthMove = Math.max(-6, Math.min(6, palmMove.z))

    // Jump: a quick upward flick of the hand throws the puppet up in a short hop.
    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt)
    const speedUp = (hand.palm.y - this.lastPalmY) / dt
    this.lastPalmY = hand.palm.y
    if (speedUp > this.jumpSpeedCm / Math.max(s, 0.2) && this.jumpCooldown <= 0 && this.jumpTime < 0) {
      this.jumpTime = 0
      this.jumpCooldown = 0.6
    }
    let hop = 0
    if (this.jumpTime >= 0) {
      this.jumpTime += dt
      const dur = 0.55
      hop = Math.sin(Math.PI * Math.min(1, this.jumpTime / dur)) * length * 0.2 * this.jumpStrength * this.jumpScale * s
      if (this.jumpTime >= dur) this.jumpTime = -1
    }

    // 2. Turning: hand yaw turns the puppet, roll tilts it, pitch leans it.
    const turn = this.turnStrength * s
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
    // Hand yaw grows towards the right, a rotation about +Y towards the left: negate so the puppet turns the same way as the hand.
    const targetYaw = Math.max(-Math.PI, Math.min(Math.PI, -wrap(hand.yaw - this.rest.yaw) * 1.5 * turn))
    const targetRoll = Math.max(-0.6, Math.min(0.6, (hand.roll - this.rest.roll) * turn))
    const targetPitch = Math.max(-0.5, Math.min(0.5, (hand.pitch - this.rest.pitch) * 0.8 * turn))
    this.yaw += (targetYaw - this.yaw) * k
    this.roll += (targetRoll - this.roll) * k
    this.pitch += (targetPitch - this.pitch) * k
    const localRot = quat
      .angleAxis(this.yaw, vec3.up())
      .multiply(quat.angleAxis(this.pitch, new vec3(1, 0, 0)))
      .multiply(quat.angleAxis(this.roll, new vec3(0, 0, 1)))

    // 3. Arms: thumb -> puppet left hand, pinky -> puppet right hand.
    const arm = this.armStrength * s
    const fingerMove = (now: vec3, rest: vec3) => {
      const d = now.sub(rest)
      // Curling brings the fingertip back toward the wrist. Turn that motion
      // into lift as well, while preserving direct vertical finger movement.
      const motion = new vec3(d.x, d.y - d.z * 0.9, 0)
      const len = motion.length
      const eff = Math.max(0, len - this.fingerDeadzoneCm)
      // Small movements get the most extra gain (up to fingerBoost x 2.2), large ones only fingerBoost.
      const gain = this.fingerBoost * (1 + 1.2 * Math.exp(-eff / 1.5))
      return len > 1e-4 ? motion.uniformScale((eff * gain) / len) : vec3.zero()
    }
    const thumbRaw = fingerMove(this.thumbLocal, this.restThumbLocal)
    const pinkyRaw = fingerMove(this.pinkyLocal, this.restPinkyLocal)
    const thumbMove = thumbRaw.uniformScale(arm)
    const pinkyMove = pinkyRaw.uniformScale(arm)
    this.puppetInput = {tracked: true, vertical, thumb: thumbRaw.length, pinky: pinkyRaw.length, roll: this.roll, pitch: this.pitch}

    let theatreTopLocal = rigs[0].restTop
    for (const rig of rigs) {
      let top: vec3
      let base: quat
      // Hand movements are always mapped as "your right = right", whichever way the puppet faces.
      let moveBase: quat = null
      if (rig.follow) {
        // Hangs from the hand: directly below the palm (a little in front), moving with it, facing the theatre.
        // Use the direction frozen when the stage was placed: turning the head must not swing the puppet.
        const flook = this.floorLook ?? look
        const fwd = flook.uniformScale(this.floorForwardCm)
        top = new vec3(
          this.smoothPalm.x + fwd.x,
          this.smoothPalm.y - this.floorBelowHandCm + length * 0.98 + hop,
          this.smoothPalm.z + fwd.z
        )
        // It looks at the theatre (or straight ahead, away from you, before a theatre is up).
        const target = showTheatre && theatre ? theatre.getTransform().getWorldPosition() : top.add(flook.uniformScale(100))
        const toTheatre = target.sub(top)
        base = quat.angleAxis(Math.atan2(toTheatre.x, toTheatre.z), vec3.up())
        // Keep the floor stage under the puppet, so that if the hand is lost it rests where it was.
        const ftr = this.floorStage.getTransform()
        ftr.setWorldPosition(new vec3(top.x, top.y - length * 0.98 - hop, top.z))
        ftr.setWorldRotation(base)
        moveBase = quat.angleAxis(Math.atan2(-look.x, -look.z), vec3.up())
      } else {
        const topLocal = rig.restTop.add(new vec3(lateral, vertical + hop, depthMove))
        if (showTheatre && rig === rigs[0]) theatreTopLocal = topLocal
        base = rig.rot()
        top = rig.toWorld(topLocal)
      }
      // The puppet under your hand only turns: it hangs straight down (no tilt or lean from your hand).
      const rot = rig.follow ? base.multiply(quat.angleAxis(this.yaw, vec3.up())) : base.multiply(localRot)
      rig.puppet.poserTringle(top, rot)
      const mover = moveBase ?? base
      this.pullLimb(rig.puppet, "mainG", top, rot, mover.multiplyVec3(thumbMove), dt)
      this.pullLimb(rig.puppet, "mainD", top, rot, mover.multiplyVec3(pinkyMove), dt)
    }
    if (showTheatre) this.capturePuppetAnchors(theatreTopLocal)
    this.gameState = showTheatre ? {anchor: theatre, top: theatreTopLocal, length, stage} : null
  }

  /** The floor puppet stands on the floor below your hand (a little in front of it), facing the theatre. */
  private placeFloorStage(hand: HandPose) {
    const eye = this.camera.getWorldPosition()
    const look = this.userForward()
    const fwd = look.uniformScale(this.floorForwardCm)
    const at = hand
      ? new vec3(hand.palm.x + fwd.x, hand.palm.y - this.floorBelowHandCm, hand.palm.z + fwd.z)
      : new vec3(eye.x + look.x * 45 + fwd.x, eye.y - 28 - this.floorBelowHandCm, eye.z + look.z * 45 + fwd.z)
    const tr = this.floorStage.getTransform()
    tr.setWorldPosition(at)
    this.floorPlaced = true
    this.floorLook = look
    // Rest pose (no hand yet): it faces away from you, towards where the theatre will be.
    tr.setWorldRotation(quat.angleAxis(Math.atan2(look.x, look.z), vec3.up()))
  }

  private pullLimb(puppet: PantinToone, name: string, top: vec3, rot: quat, worldMove: vec3, dt: number) {
    const a: Attache = puppet.attache(name)
    if (!a) return
    const restPos = top.add(rot.multiplyVec3(a.reposDepuisTringle))
    puppet.tirer(a, restPos.add(worldMove), 0.6, dt)
  }

  /** Remember the ceiling anchors (theatre space) above the head and both hands. */
  private capturePuppetAnchors(topLocal: vec3) {
    const stage = this.stageFrame()
    const names = ["head", "mainG", "mainD"]
    this.ceilingLocal = []
    for (const n of names) {
      let local: vec3
      if (n === "head") {
        local = topLocal
      } else {
        const a = this.puppet.attache(n)
        local = a ? this.toLocal(this.puppet.positionAttache(a)) : topLocal
      }
      this.ceilingLocal.push(new vec3(local.x, stage.ceiling, local.z))
    }
  }

  private toLocal(world: vec3): vec3 {
    return this.theatre.getTransform().getInvertedWorldTransform().multiplyPoint(world)
  }

  // ---------------------------------------------------------------- strings

  private static readonly STRING_COUNT = 6

  /** One mesh holds every string as a thin square prism (8 vertices each); it is rewritten once per frame. */
  private createStringBatch() {
    const b = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3},
      {name: "texture0", components: 2}
    ])
    b.topology = MeshTopology.Triangles
    b.indexType = MeshIndexType.UInt16
    const count = RightHandPuppetStrings.STRING_COUNT
    b.appendVerticesInterleaved(new Array(count * 8 * 8).fill(0))
    const indices: number[] = []
    for (let n = 0; n < count; n++) {
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4
        const o = n * 8
        indices.push(o + i, o + j, o + 4 + j, o + i, o + 4 + j, o + 4 + i)
      }
    }
    b.appendIndices(indices)
    b.updateMesh()
    this.batch = b
    const rmv = this.getSceneObject().createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = b.getMesh()
    if (this.stringMaterial) rmv.mainMaterial = this.stringMaterial
    rmv.setRenderOrder(50)
  }

  private createString(_name: string): StringLine {
    const line = new StringLine()
    line.index = this.nextString++
    line.visible = true
    this.hide(line)
    return line
  }

  private placeString(line: StringLine, a: vec3, b: vec3, _sag: number, thicknessCm = this.stringThicknessCm) {
    const d = b.sub(a)
    const length = d.length
    if (length < 1e-3) {
      this.hide(line)
      return
    }
    const dir = d.uniformScale(1 / length)
    const ref = Math.abs(dir.y) > 0.95 ? new vec3(1, 0, 0) : new vec3(0, 1, 0)
    const u = dir.cross(ref).normalize()
    const v = dir.cross(u)
    const h = thicknessCm / 2
    const base = line.index * 8
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    for (let i = 0; i < 4; i++) {
      const c = corners[i]
      const off = u.uniformScale(c[0] * h).add(v.uniformScale(c[1] * h))
      const n = off.normalize()
      const p0 = a.add(off)
      const p1 = b.add(off)
      this.batch.setVertexInterleaved(base + i, [p0.x, p0.y, p0.z, n.x, n.y, n.z, (c[0] + 1) / 2, 0])
      this.batch.setVertexInterleaved(base + 4 + i, [p1.x, p1.y, p1.z, n.x, n.y, n.z, (c[0] + 1) / 2, 1])
    }
    line.visible = true
    this.batchDirty = true
  }

  private hide(line: StringLine) {
    if (!line.visible) return
    line.visible = false
    const base = line.index * 8
    for (let i = 0; i < 8; i++) this.batch.setVertexInterleaved(base + i, [0, 0, 0, 0, 1, 0, 0, 0])
    this.batchDirty = true
  }

  private drawStrings() {
    if (this.stringsHidden > 0) {
      for (const st of this.handStrings) this.hide(st)
      for (const st of this.puppetStrings) this.hide(st)
      if (this.batchDirty) {
        this.batch.updateMesh()
        this.batchDirty = false
      }
      return
    }
    // Hand strings: thumb, pinky and palm down to the puppet standing on the floor.
    const fp = this.floorPuppet
    if (this.floorActive && this.rest && this.smoothed && fp && this.visualHand) {
      const head = fp.hautTringle()
      const targets = [this.attachPosOf(fp, "mainG", head), this.attachPosOf(fp, "mainD", head), head]
      // Draw to the latest tracked positions, not the filtered control pose:
      // filtering is useful for physics but makes strings trail the fingers.
      const tracked = this.readHand()
      const visibleHand = tracked.tracked ? tracked : (global.deviceInfoSystem.isEditor() ? this.visualHand : null)
      if (!visibleHand) {
        for (const s of this.handStrings) this.hide(s)
      } else {
        // Only the two hand strings (thumb, pinky); the middle one to the head is not drawn (the metal rod stays).
        const tips = [visibleHand.thumb, visibleHand.pinky]
        for (let i = 0; i < 2; i++) this.placeString(this.handStrings[i], tips[i], targets[i], 0)
        // The metal rod is lengthened up to the palm, so the puppet looks stuck to your hand.
        this.placeString(this.handStrings[2], head, visibleHand.palm, 0, this.rodThicknessCm)
      }
    } else {
      for (const s of this.handStrings) this.hide(s)
    }
    // Puppet strings: head and both hands up to the theatre ceiling.
    if (this.active && this.theatre && this.ceilingLocal.length === 3) {
      const tr = this.theatre.getTransform().getWorldTransform()
      const head = this.puppet.hautTringle()
      const points = [head, this.attachPos("mainG", head), this.attachPos("mainD", head)]
      // The middle (head) string is not drawn: only the two hand strings go up to the ceiling.
      for (let i = 1; i < 3; i++) {
        this.placeString(this.puppetStrings[i], points[i], tr.multiplyPoint(this.ceilingLocal[i]), 0)
      }
      this.hide(this.puppetStrings[0])
    } else {
      for (const st of this.puppetStrings) this.hide(st)
    }
    if (this.batchDirty) {
      this.batch.updateMesh()
      this.batchDirty = false
    }
  }

  private attachPos(name: string, fallback: vec3): vec3 {
    return this.attachPosOf(this.puppet, name, fallback)
  }

  private attachPosOf(puppet: PantinToone, name: string, fallback: vec3): vec3 {
    const a = puppet.attache(name)
    return a ? puppet.positionAttache(a) : fallback
  }
}
