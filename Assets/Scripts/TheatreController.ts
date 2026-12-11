import { PerformanceDirector } from "./PerformanceDirector"
import { CurtainPanel } from "./CurtainPanel"
import { buildModelTheatre, Curtain, StageMetrics } from "./ModelTheatre"
import { child, Color, Primitives } from "./SpatialMesh"
import { point } from "./SurfaceValidator"
import { hasIntroStarted, isMusicDucked, markIntroDone, markIntroStarted } from "./MusicDuck"

const WOOD: Color = [0.27, 0.085, 0.035, 1]
const SIDE_WOOD: Color = [0.34, 0.12, 0.045, 1]
const LIT_WOOD: Color = [0.57, 0.25, 0.09, 1]
const GOLD: Color = [0.92, 0.55, 0.16, 1]
const GOLD_SHADOW: Color = [0.61, 0.30, 0.08, 1]
const NIGHT: Color = [0.12, 0.19, 0.30, 1]
const STAGE: Color = [0.49, 0.25, 0.10, 1]
const MASK: Color = [0, 0, 0, 0]

interface StageLayout {
  root: SceneObject
  front: number
  clipMin: vec3
  clipMax: vec3
  curtains: Curtain[]
  windows: SceneObject[]
}

/** Moment du coup final dans le fichier du roulement (vrai enregistrement) : il tombe pile à l'ouverture complète. */
const DRUM_ROLL_SECONDS = 7.23

// requireAsset doit recevoir le chemin écrit en toutes lettres : Lens Studio n'embarque
// que les fichiers qu'il voit dans le code (un chemin passé par variable n'est pas inclus).
function loadTrack(load: () => Asset, name: string): AudioTrackAsset | null {
  try {
    return load() as AudioTrackAsset
  } catch (e) {
    print("[Toone] son introuvable : " + name)
    return null
  }
}

/** Volume de la musique de cirque en fond (bas, pour laisser entendre les effets du jeu). */
const MUSIC_VOLUME = 0.35
/** Volume de la musique pendant que le présentateur parle (la voix passe au-dessus). */
const MUSIC_UNDER_SPEECH = 0.1
/** Délai entre le coup final du tambour et le début du discours du présentateur. */
const SPEECH_DELAY = 0.6
/** Durée de la remontée de la musique quand le présentateur a fini (secondes). */
const MUSIC_RISE_SECONDS = 1.5

/** Sons du lever de rideau : roulement de tambour qui monte, puis musique de cirque en boucle une fois le rideau ouvert. */
class CurtainSounds {
  private readonly roll = loadTrack(() => requireAsset("../Toone_Roulement_Vrai.wav"), "roulement")
  private readonly crash = loadTrack(() => requireAsset("../Toone_Cymbale_Final.wav"), "cymbale")
  private readonly music = loadTrack(() => requireAsset("../Toone_Musique_Cirque.mp3"), "musique de cirque")
  private readonly speech = loadTrack(() => requireAsset("../Toone_Voix_Presentateur.mp3"), "voix du présentateur")
  private readonly rollVoice: AudioComponent
  private readonly crashVoice: AudioComponent
  private readonly musicVoice: AudioComponent
  private readonly speechVoice: AudioComponent
  private rollStarted = false
  private crashPlayed = false
  private sinceReveal = 0
  private speechStarted = false
  private speechDone = false
  private musicLevel = MUSIC_UNDER_SPEECH

  constructor(host: SceneObject) {
    this.rollVoice = host.createComponent("Component.AudioComponent") as AudioComponent
    this.crashVoice = host.createComponent("Component.AudioComponent") as AudioComponent
    this.musicVoice = host.createComponent("Component.AudioComponent") as AudioComponent
    this.speechVoice = host.createComponent("Component.AudioComponent") as AudioComponent
  }

  reset(): void {
    this.rollStarted = false
    this.crashPlayed = false
    this.sinceReveal = 0
    this.speechStarted = false
    this.speechDone = false
    this.stop()
  }

  /** Pendant le lever de rideau : le roulement démarre pour finir pile quand le rideau est ouvert. */
  revealing(elapsed: number, duration: number): void {
    if (this.rollStarted || elapsed < Math.max(0, duration - DRUM_ROLL_SECONDS)) return
    this.rollStarted = true
    this.play(this.rollVoice, this.roll, 0.9)
  }

  /**
   * Rideau ouvert (appelé à chaque image) : la musique de cirque démarre en boucle, basse,
   * le présentateur parle par-dessus, puis la musique remonte doucement quand il a fini.
   */
  revealed(deltaTime: number): void {
    if (!this.crashPlayed) {
      this.crashPlayed = true
      // Le roulement enregistré contient déjà son coup final : la cymbale synthétique n'est plus jouée.
      // Pour la remettre : this.play(this.crashVoice, this.crash, 1)
      // Le discours d'ouverture n'est lu qu'une fois par lancement : aux levers de rideau suivants, pas de voix.
      this.speechDone = !this.speech || hasIntroStarted()
      if (this.speechDone) markIntroDone()
      this.musicLevel = this.speechDone ? MUSIC_VOLUME : MUSIC_UNDER_SPEECH
      this.play(this.musicVoice, this.music, this.musicLevel, -1) // musique de cirque en boucle tout le spectacle
    }
    this.sinceReveal += deltaTime
    if (!this.speechStarted && !this.speechDone && this.sinceReveal >= SPEECH_DELAY) {
      this.speechStarted = true
      markIntroStarted()
      this.play(this.speechVoice, this.speech, 1)
    }
    // Le discours est fini quand la voix ne joue plus (petite marge pour laisser la lecture démarrer).
    if (this.speechStarted && !this.speechDone && this.sinceReveal > SPEECH_DELAY + 0.5 && !this.isPlaying(this.speechVoice)) {
      this.speechDone = true
      markIntroDone() // le menu du jeu peut apparaître
    }
    // La musique reste basse pendant le présentateur et pendant toute autre voix (ex. mode Learn).
    const target = this.speechDone && !isMusicDucked() ? MUSIC_VOLUME : MUSIC_UNDER_SPEECH
    if (this.musicLevel !== target) {
      const step = (MUSIC_VOLUME - MUSIC_UNDER_SPEECH) * deltaTime / MUSIC_RISE_SECONDS
      // descend vite (la voix commence tout de suite), remonte doucement
      this.musicLevel = this.musicLevel < target ? Math.min(target, this.musicLevel + step) : Math.max(target, this.musicLevel - step * 5)
      try {
        this.musicVoice.volume = this.musicLevel
      } catch (e) {}
    }
  }

  private isPlaying(voice: AudioComponent): boolean {
    try {
      return voice.isPlaying()
    } catch (e) {
      return false
    }
  }

  stop(): void {
    // Discours coupé en route (rideau refermé, théâtre perdu) : il compte comme lu, le menu ne l'attend plus.
    if (this.speechStarted) markIntroDone()
    for (const voice of [this.rollVoice, this.crashVoice, this.musicVoice, this.speechVoice]) {
      try {
        if (voice.isPlaying()) voice.stop(false)
      } catch (e) {}
    }
  }

  private play(voice: AudioComponent, track: AudioTrackAsset | null, volume: number, loops = 1): void {
    if (!track) return
    try {
      voice.audioTrack = track
      voice.volume = volume
      voice.play(loops)
    } catch (e) {
      print("[Toone] son impossible : " + e)
    }
  }
}

function smooth(value: number): number {
  const x = Math.min(1, Math.max(0, value))
  return x * x * (3 - 2 * x)
}

export class TheatreController {
  static readonly curtainCloseSeconds = 4
  static readonly retractSeconds = 4

  private readonly layouts: StageLayout[]
  /** Stage measurements (anchor-local cm) when the theatre_toone model is used, so puppets can be placed in it. */
  readonly stageMetrics: StageMetrics | null = null
  private readonly modelMode: boolean
  private readonly apertureMaterial: Material
  private readonly puppetMaterial: Material
  private readonly performance: PerformanceDirector
  private elapsed = 0
  private closingAt = 0
  private mode = 0

  constructor(
    private readonly anchor: SceneObject, camera: SceneObject, private readonly material: Material,
    private readonly width: number, private readonly height: number,
    depth: number, private readonly duration: number, track: AudioTrackAsset | null,
    model: ObjectPrefab | null = null,
  ) {
    this.camera = camera.getTransform()
    this.apertureMaterial = material.clone()
    this.apertureMaterial.mainPass.colorMask = new vec4b(false, false, false, false)
    this.apertureMaterial.mainPass.depthWrite = true
    this.apertureMaterial.mainPass.depthTest = true
    this.puppetMaterial = (requireAsset("Puppet Stage Clip Material.mat") as Material).clone()
    this.puppetMaterial.mainPass.alphaTestThreshold = .5
    this.modelMode = model !== null
    if (model) {
      // The theatre_toone model, flush in the wall with an occluder and sliding curtains.
      const built = buildModelTheatre(anchor, model, this.apertureMaterial, material, width, height)
      this.stageMetrics = built.metrics
      this.layouts = [{
        root: built.root, front: 0, clipMin: new vec3(-1e4, -1e4, -1e4), clipMax: new vec3(1e4, 1e4, 1e4),
        curtains: built.curtains, windows: [],
      }]
    } else {
      this.layouts = [
        this.makeLayout(anchor, "Toone Recessed", -1.5, -1.5 - depth),
        this.makeLayout(anchor, "Toone Semi-recessed", 4, 4 - depth),
        this.makeLayout(anchor, "Toone Wall-mounted", depth + 2, 2),
      ]
    }
    const rail = Math.min(width, height) * 0.075
    this.performance = new PerformanceDirector(anchor, camera, this.puppetMaterial, track,
      width - 2 * rail, -height / 2 + rail, height / 2 - rail * 2.25, depth)
    this.sounds = new CurtainSounds(anchor)
    this.setPresentation(0)
  }

  private readonly camera: Transform
  private readonly sounds: CurtainSounds

  setPresentation(mode: number): void {
    this.mode = Math.max(0, Math.min(mode, this.layouts.length - 1))
    this.layouts.forEach(({ root }, index) => { root.enabled = index === mode })
    this.performance.mount(this.layouts[mode].root, this.layouts[mode].front)
    if (this.anchor.enabled) this.updateVisibility()
    this.applyPose(0)
    this.updatePuppetClip()
    for (const curtain of this.layouts[mode].curtains) curtain.reset(this.curtainWidth)
    this.updateWindows()
  }

  reveal(): void {
    this.performance.reset()
    this.sounds.reset()
    this.elapsed = 0
    this.closingAt = 0
    for (const { curtains } of this.layouts) {
      for (const curtain of curtains) curtain.reset(1)
    }
    this.applyPose(0)
    this.updatePuppetClip()
    this.updateWindows()
  }

  update(deltaTime: number): void {
    this.updateVisibility()
    if (this.elapsed < this.duration) {
      this.elapsed = Math.min(this.duration, this.elapsed + deltaTime)
      this.applyPose(deltaTime)
      this.performance.lower(this.elapsed / this.duration, deltaTime)
      this.sounds.revealing(this.elapsed, this.duration)
      return
    }
    this.sounds.revealed(deltaTime)
    for (const curtain of this.layouts[this.mode].curtains) curtain.update(.22, deltaTime)
    this.performance.start()
    this.performance.update(deltaTime)
    this.updateWindows()
  }

  setPerformancePaused(paused: boolean): void {
    this.performance.setPaused(paused)
  }

  get revealComplete(): boolean {
    return this.elapsed >= this.duration
  }

  get performanceComplete(): boolean {
    return this.performance.isFinished
  }

  close(seconds: number): void {
    if (this.closingAt === 0) this.sounds.stop() // le rideau se referme : on coupe le tambour s'il roule encore
    const { root, curtains } = this.layouts[this.mode]
    const closure = smooth(seconds / TheatreController.curtainCloseSeconds)
    const retraction = smooth((seconds - TheatreController.curtainCloseSeconds) / TheatreController.retractSeconds)
    const deltaTime = seconds - this.closingAt
    this.closingAt = seconds
    for (const curtain of curtains) curtain.update(.22 + .78 * closure, deltaTime)
    if (retraction >= 1) {
      root.enabled = false
      return
    }

    this.updateVisibility()
    if (retraction > 0) {
      root.getTransform().setLocalScale(new vec3(1 - 0.96 * retraction, 1 - 0.97 * retraction, 1))
      this.updatePuppetClip()
    }
  }

  static get closingDuration(): number {
    return TheatreController.curtainCloseSeconds + TheatreController.retractSeconds
  }

  private updateVisibility(): void {
    const active = this.layouts[this.mode]
    // Hide the layout if the simulated viewer walks through the opening or around its back.
    const viewer = this.anchor.getTransform().getInvertedWorldTransform().multiplyPoint(this.camera.getWorldPosition())
    const visible = viewer.z > active.front + 1
    if (active.root.enabled !== visible) active.root.enabled = visible
  }

  private updateWindows(): void {
    const lit = this.performance.litWindows
    this.layouts[this.mode].windows.forEach((window, index) => {
      if (window.enabled !== (index < lit)) window.enabled = index < lit
    })
  }

  private get curtainWidth(): number {
    return 1 - .78 * smooth((this.elapsed / this.duration - .30) / .70)
  }

  private applyPose(deltaTime: number): void {
    const time = this.elapsed / this.duration
    const reveal = smooth(time / 0.28)
    const { root, curtains } = this.layouts[this.mode]
    if (this.modelMode) {
      // The model keeps its size; only the curtains move.
      for (const curtain of curtains) curtain.update(this.curtainWidth, deltaTime)
      return
    }
    const transform = root.getTransform()
    const size = transform.getLocalScale()
    const widthScale = 0.78 + 0.22 * reveal
    const heightScale = 0.52 + 0.48 * reveal
    if (Math.abs(size.x - widthScale) > .00001 || Math.abs(size.y - heightScale) > .00001) {
      transform.setLocalScale(new vec3(widthScale, heightScale, 1))
      this.updatePuppetClip()
    }
    for (const curtain of curtains) curtain.update(this.curtainWidth, deltaTime)
  }

  private updatePuppetClip(): void {
    const { root, clipMin, clipMax } = this.layouts[this.mode]
    const rows = root.getTransform().getInvertedWorldTransform().transpose()
    const center = clipMin.add(clipMax).uniformScale(.5)
    const radius = clipMax.sub(clipMin).uniformScale(.5)
    // Each plane pair maps a world point to [-1, 1] across one theatre-local axis.
    const pass = this.puppetMaterial.mainPass
    const x = rows.column0
    const y = rows.column1
    const z = rows.column2
    x.w -= center.x
    y.w -= center.y
    z.w -= center.z
    pass.stageX = x.uniformScale(1 / radius.x)
    pass.stageY = y.uniformScale(1 / radius.y)
    pass.stageZ = z.uniformScale(1 / radius.z)
  }

  private makeLayout(parent: SceneObject, name: string, front: number, back: number): StageLayout {
    const root = child(parent, name)
    const mesh = new Primitives()
    const width = this.width
    const height = this.height
    const rail = Math.min(width, height) * 0.075
    const x = width / 2
    const y = height / 2
    const lintel = rail * 2.25
    const innerWidth = width - 2 * rail
    const floor = -y + rail
    const ceiling = y - lintel
    const bodyFront = front - Math.min(1.2, (front - back) * 0.28)
    const middle = (bodyFront + back) / 2
    const depth = bodyFront - back
    const faceDepth = front - bodyFront
    const woodFaceDepth = faceDepth * 0.76
    const woodFace = bodyFront + woodFaceDepth / 2

    this.makeApertureMask(root, x, y, innerWidth / 2, floor, ceiling, front - faceDepth * 0.33, back)

    for (const side of [-1, 1]) {
      const jamb = side * (x - rail / 2)
      mesh.box(jamb, (floor + ceiling) / 2, middle, rail, ceiling - floor, depth, SIDE_WOOD)
      mesh.box(jamb, 0, woodFace, rail, height, woodFaceDepth, WOOD)
      mesh.box(jamb, 0, front - faceDepth * 0.10, rail * 0.18, height - lintel * 2, faceDepth * 0.15, GOLD_SHADOW)
      for (const end of [-1, 1]) {
        mesh.box(jamb, end * (y - rail / 2), front - faceDepth * 0.10, rail * 0.70, rail * 0.55,
          faceDepth * 0.17, GOLD)
      }
    }

    mesh.box(0, y - lintel / 2, woodFace, innerWidth, lintel, woodFaceDepth, WOOD)
    mesh.box(0, -y + rail / 2, woodFace, innerWidth, rail, woodFaceDepth, WOOD)
    mesh.box(0, y - lintel * 0.17, front - faceDepth * 0.10, innerWidth, rail * 0.25, faceDepth * 0.17, LIT_WOOD)
    mesh.box(0, y - lintel * 0.88, front - faceDepth * 0.10, innerWidth, rail * 0.15, faceDepth * 0.17, GOLD)
    mesh.box(0, -y + rail * 0.68, front - faceDepth * 0.10, innerWidth, rail * 0.15, faceDepth * 0.17, GOLD_SHADOW)
    this.addCrest(mesh, y - lintel * 0.55, front - faceDepth * 0.035, rail)

    mesh.box(0, ceiling + lintel / 2, middle, innerWidth, lintel, depth, WOOD)
    mesh.box(0, floor - rail * 0.3, middle, innerWidth, rail * 0.60, depth, SIDE_WOOD)
    const plankGap = innerWidth * 0.006
    for (let plank = 0; plank < 9; plank++) {
      const plankWidth = innerWidth / 9
      mesh.box(-innerWidth / 2 + (plank + 0.5) * plankWidth, floor + rail * 0.08, middle,
        plankWidth - plankGap, rail * 0.17, depth, plank % 2 === 0 ? STAGE : LIT_WOOD)
    }
    const scenery = back + depth * 0.11
    mesh.box(0, (floor + ceiling) / 2, back + depth * 0.035, innerWidth, ceiling - floor, depth * 0.07, NIGHT)
    const windows = this.addScenery(root, mesh, innerWidth, floor, ceiling, scenery, depth)

    const visual = root.createComponent("Component.RenderMeshVisual")
    visual.mainMaterial = this.material
    mesh.render(visual)
    const curtainDepth = front - Math.min((front - back) * 0.38, 2.5)
    return {
      root,
      front,
      clipMin: new vec3(-innerWidth / 2, floor, back),
      clipMax: new vec3(innerWidth / 2, ceiling, front),
      windows,
      curtains: [-1, 1].map((side) => new CurtainPanel(
        root, this.material, side, innerWidth / 2, floor + rail * .18, ceiling,
        curtainDepth, Math.min(depth * .10, .8),
      )),
    }
  }

  private makeApertureMask(
    parent: SceneObject, halfWidth: number, halfHeight: number, openingX: number,
    floor: number, ceiling: number, front: number, back: number,
  ): void {
    const object = child(parent, "Toone Aperture Mask")
    const mesh = new Primitives()
    // The mask surrounds the recessed scenery. It adds virtual depth at the front
    // rim and through the side, top, bottom and rear faces without drawing color.
    const x = halfWidth + 0.12
    const y = halfHeight + 0.12
    const rear = back - 0.12
    const middle = (front + rear) / 2
    const depth = front - rear
    const skin = 0.1
    const portalZ = front - skin / 2
    mesh.box(-(x + openingX) / 2, 0, portalZ, x - openingX, 2 * y, skin, MASK)
    mesh.box((x + openingX) / 2, 0, portalZ, x - openingX, 2 * y, skin, MASK)
    mesh.box(0, (ceiling + y) / 2, portalZ, 2 * openingX, y - ceiling, skin, MASK)
    mesh.box(0, (floor - y) / 2, portalZ, 2 * openingX, floor + y, skin, MASK)
    mesh.box(-x, 0, middle, skin, 2 * y, depth, MASK)
    mesh.box(x, 0, middle, skin, 2 * y, depth, MASK)
    mesh.box(0, -y, middle, 2 * x, skin, depth, MASK)
    mesh.box(0, y, middle, 2 * x, skin, depth, MASK)
    mesh.box(0, 0, rear, 2 * x, 2 * y, skin, MASK)
    const visual = object.createComponent("Component.RenderMeshVisual")
    visual.mainMaterial = this.apertureMaterial
    visual.renderOrder = -10
    mesh.render(visual)
  }

  private addCrest(mesh: Primitives, y: number, z: number, rail: number): void {
    for (let index = -3; index <= 3; index++) {
      const x = index * rail * 1.15
      const radius = rail * (0.32 - 0.045 * Math.abs(index))
      mesh.frontPolygon([point(x, y - radius, z), point(x + radius, y, z),
        point(x, y + radius, z), point(x - radius, y, z)], index === 0 ? GOLD : GOLD_SHADOW)
    }
  }

  private addScenery(
    root: SceneObject, mesh: Primitives, width: number, floor: number, ceiling: number, z: number, depth: number,
  ): SceneObject[] {
    const height = ceiling - floor
    const windows = [new Primitives(), new Primitives(), new Primitives()]
    const skyline: Color[] = [[0.24, 0.30, 0.42, 1], [0.30, 0.36, 0.48, 1], [0.20, 0.25, 0.39, 1]]
    const levels = [0.28, 0.42, 0.33, 0.54, 0.36, 0.45, 0.28]
    for (let index = 0; index < levels.length; index++) {
      const houseWidth = width * 0.095
      const x = (index - 3) * width * 0.11
      const base = floor + height * 0.10
      const top = base + height * levels[index]
      const roof = height * (index === 3 ? 0.17 : 0.08)
      const color = skyline[index % skyline.length]
      mesh.box(x, (base + top) / 2, z - depth * 0.012, houseWidth, top - base, depth * 0.024, color)
      if (index === 3) {
        for (let step = 0; step < 3; step++) {
          mesh.box(x, top + (step + 0.5) * roof / 3, z - depth * 0.012,
            houseWidth * (1 - 0.25 * step), roof / 3, depth * 0.024, color)
        }
      } else {
        mesh.frontPolygon([point(x - houseWidth / 2, top, z), point(x + houseWidth / 2, top, z),
          point(x, top + roof, z)], color)
      }
      for (const side of [-1, 1]) {
        mesh.box(x + side * houseWidth * 0.21, base + height * 0.14, z + depth * 0.004,
          houseWidth * 0.15, height * 0.075, depth * 0.006, NIGHT)
        const group = windows[Math.floor(index * windows.length / levels.length)]
        group.box(x + side * houseWidth * 0.21, base + height * 0.14, z + depth * 0.010,
          houseWidth * 0.15, height * 0.075, depth * 0.006, GOLD)
      }
    }
    const starPositions = [[-0.37, 0.82], [-0.20, 0.94], [0.12, 0.87], [0.34, 0.92]]
    for (const [x, y] of starPositions) {
      const radius = height * 0.018
      const centerX = x * width
      const centerY = floor + y * height
      mesh.frontPolygon([point(centerX, centerY - radius, z), point(centerX + radius, centerY, z),
        point(centerX, centerY + radius, z), point(centerX - radius, centerY, z)], GOLD)
    }
    return windows.map((geometry, index) => {
      const object = child(root, "Toone Window Lights " + (index + 1))
      const visual = object.createComponent("Component.RenderMeshVisual")
      visual.mainMaterial = this.material
      geometry.render(visual)
      object.enabled = false
      return object
    })
  }

}
