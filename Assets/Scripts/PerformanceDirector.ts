import { dialogue, performanceDuration } from "./PerformanceCues"
import { child } from "./SpatialMesh"

const lightCue = dialogue.find((cue) => cue.gesture === "lights")?.start ?? performanceDuration
const windowCues = [lightCue + 4.1, lightCue + 4.9, lightCue + 5.7]

export class PerformanceDirector {
  private readonly root: SceneObject
  private readonly sound: AudioComponent
  private readonly audioObject: SceneObject
  private readonly captions: Text
  private readonly captionObject: SceneObject
  private elapsed = 0
  private cueIndex = 0
  private started = false
  private finished = false
  private paused = false
  private shownText = ""

  constructor(
    anchor: SceneObject, camera: SceneObject, material: Material,
    track: AudioTrackAsset | null, width: number, floor: number, ceiling: number, depth: number,
  ) {
    this.root = child(anchor, "Toone Performers")
    this.root.enabled = false
    const stageHeight = ceiling - floor
    // The old Mariette and Basile puppets were removed: the Marionnette_Toone puppet is driven by the right hand
    // (see RightHandPuppetStrings). This director only keeps the captions and audio.
    const scale = Math.min(stageHeight / 45, width / 70)

    this.captionObject = child(this.root, "Toone Dialogue")
    this.captionObject.getTransform().setLocalPosition(new vec3(0, floor + stageHeight * 0.085, -Math.min(1.0, depth * 0.23)))
    this.captions = this.captionObject.createComponent("Component.Text")
    this.captions.textFill.color = new vec4(0.94, 0.90, 0.77, 1)
    this.captions.size = Math.max(12, 104 * scale)
    this.captions.layoutRect = Rect.create(-width * 0.44, width * 0.44, -stageHeight * 0.070, stageHeight * 0.075)
    this.captions.horizontalAlignment = HorizontalAlignment.Center
    this.captions.horizontalOverflow = HorizontalOverflow.Wrap
    this.captions.verticalOverflow = VerticalOverflow.Shrink
    this.captions.depthTest = true
    this.captions.renderOrder = 5
    this.captionObject.enabled = false

    this.audioObject = child(anchor, "Toone Stage Audio")
    this.sound = this.audioObject.createComponent("Component.AudioComponent")
    this.sound.audioTrack = track
    this.sound.volume = 0.80
    this.sound.playbackMode = Audio.PlaybackMode.LowPower
    this.sound.spatialAudio.enabled = true
    this.sound.spatialAudio.positionEffect.enabled = true
    this.sound.setOnFinish(() => {
      if (this.started && !this.paused && this.elapsed >= performanceDuration - 1) {
        print("[Toone] La clé du mur — audio playback finished")
      }
    })
    if (!camera.getComponent("Component.AudioListenerComponent")) camera.createComponent("Component.AudioListenerComponent")
  }

  mount(layout: SceneObject, front: number): void {
    this.root.setParent(layout)
    this.root.getTransform().setLocalPosition(new vec3(0, 0, front))
    this.audioObject.getTransform().setLocalPosition(new vec3(0, -6, front))
  }

  reset(): void {
    this.sound.stop(false)
    this.elapsed = 0
    this.cueIndex = 0
    this.started = false
    this.finished = false
    this.paused = false
    this.root.enabled = false
    this.showCaption("")
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.root.enabled = true
    if (this.sound.audioTrack) this.sound.play(1)
    print("[Toone] La clé du mur — " + (this.sound.audioTrack ? "recorded dialogue" : "caption-only fallback"))
  }

  lower(reveal: number, dt: number): void {
    if (reveal < .62) return
    this.root.enabled = true
  }

  setPaused(paused: boolean): void {
    if (!this.started || this.finished || this.paused === paused) return
    this.paused = paused
    if (paused) {
      this.sound.pause()
    } else if (this.sound.audioTrack && !this.sound.resume() && this.elapsed < this.sound.duration) {
      this.sound.play(1)
      this.sound.position = this.elapsed
    }
  }

  get litWindows(): number {
    return windowCues.filter((time) => this.elapsed >= time).length
  }

  get isFinished(): boolean {
    return this.finished
  }

  update(deltaTime: number): void {
    if (!this.started || this.finished || this.paused) return
    const position = this.sound.audioTrack && this.sound.isPlaying() ? this.sound.position : 0
    this.elapsed = position > 0 ? Math.max(this.elapsed, position) : this.elapsed + deltaTime
    const time = Math.min(this.elapsed, performanceDuration)
    while (this.cueIndex < dialogue.length && time >= dialogue[this.cueIndex].end) this.cueIndex++
    const next = dialogue[this.cueIndex]
    const cue = next && next.start <= time ? next : null
    this.showCaption(cue?.text ?? "")

    if (time >= performanceDuration) {
      this.finished = true
      this.showCaption("")
      print("[Toone] La clé du mur — performance complete")
    }
  }

  private showCaption(text: string): void {
    if (this.shownText === text) return
    this.shownText = text
    this.captions.text = text
    this.captionObject.enabled = text !== ""
  }
}
