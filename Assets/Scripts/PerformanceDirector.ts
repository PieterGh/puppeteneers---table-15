import { child } from "./SpatialMesh"

/**
 * Stage director. There is no storyline any more: no dialogue, no subtitles and no sound.
 * The puppets are driven by the right hand (see RightHandPuppetStrings), so the performance
 * simply stays open once the theatre has been revealed.
 */
export class PerformanceDirector {
  private readonly root: SceneObject
  private started = false

  constructor(
    anchor: SceneObject, _camera: SceneObject, _material: Material,
    _track: AudioTrackAsset | null, _width: number, _floor: number, _ceiling: number, _depth: number,
  ) {
    this.root = child(anchor, "Toone Performers")
    this.root.enabled = false
  }

  mount(layout: SceneObject, front: number): void {
    this.root.setParent(layout)
    this.root.getTransform().setLocalPosition(new vec3(0, 0, front))
  }

  reset(): void {
    this.started = false
    this.root.enabled = false
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.root.enabled = true
  }

  lower(reveal: number, _dt: number): void {
    if (reveal < .62) return
    this.root.enabled = true
  }

  setPaused(_paused: boolean): void {}

  /** The windows of the theatre front are all lit as soon as the show is on. */
  get litWindows(): number {
    return this.started ? 3 : 0
  }

  /** The show never ends by itself any more. */
  get isFinished(): boolean {
    return false
  }

  update(_deltaTime: number): void {}
}
