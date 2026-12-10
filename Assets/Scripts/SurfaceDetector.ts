import { add, dot, Point3, scale, subtract, SurfaceHit, WallFrame } from "./SurfaceValidator"

export interface Ray {
  start: Point3
  end: Point3
}

export interface MockWall {
  frame: WallFrame
  width: number
  height: number
}

type Reply = (hit: SurfaceHit | null) => void

export function lensVector(p: Point3): vec3 {
  return new vec3(p.x, p.y, p.z)
}

export function hitRoomMesh(ray: Ray): SurfaceHit | null {
  const hit = WorldRaycast.raycastWorldMesh(lensVector(ray.start), lensVector(ray.end))[0]
  return hit ? { position: hit.position, normal: hit.normal } : null
}

/** Executes one request at a time. Stop invalidates callbacks from the old session. */
export class SurfaceDetector {
  private session: HitTestSession | null = null
  private generation = 0
  private pendingAt: number | null = null

  constructor(private readonly semantics: boolean) {}

  start(): void {
    if (this.session) return
    const module = require("LensStudio:WorldQueryModule") as WorldQueryModule
    const options = HitTestSessionOptions.create()
    options.classification = this.semantics
    // A temporal filter shared by disparate rays could mix distinct footprint samples.
    options.filter = false
    this.session = module.createHitTestSessionWithOptions(options)
    this.session.start()
  }

  stop(): void {
    this.generation++
    this.pendingAt = null
    if (this.session) this.session.stop()
    this.session = null
  }

  isBusy(): boolean {
    return this.pendingAt !== null
  }

  hasTimedOut(now: number): boolean {
    return this.pendingAt !== null && now - this.pendingAt > 0.8
  }

  query(ray: Ray, callback: Reply): void {
    if (this.pendingAt !== null || !this.session) return
    const generation = this.generation
    this.pendingAt = getTime()
    this.session.hitTest(lensVector(ray.start), lensVector(ray.end), (result) => {
      if (this.generation !== generation) return
      this.pendingAt = null
      if (!result) {
        callback(null)
        return
      }
      let classification: SurfaceHit["classification"]
      if (this.semantics) {
        switch (result.classification) {
          case SurfaceClassification.Wall:
            classification = "wall"
            break
          case SurfaceClassification.Ground:
          case SurfaceClassification.Ceiling:
          case SurfaceClassification.Table:
            classification = "other"
            break
        }
      }
      callback({ position: result.position, normal: result.normal, classification })
    })
  }
}

/** Intersects a bounded wall from its viewer-facing side. */
export function hitWallRectangle(ray: Ray, wall: MockWall): SurfaceHit | null {
  const { center, normal, right, up } = wall.frame
  const span = subtract(ray.end, ray.start)
  const denominator = dot(span, normal)
  if (denominator >= -1e-5) return null
  const time = dot(subtract(center, ray.start), normal) / denominator
  if (time < 0 || time > 1) return null
  const position = add(ray.start, scale(span, time))
  const offset = subtract(position, center)
  if (Math.abs(dot(offset, right)) > wall.width / 2 || Math.abs(dot(offset, up)) > wall.height / 2) return null
  return { position, normal, classification: "wall" }
}
