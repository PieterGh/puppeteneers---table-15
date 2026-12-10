export interface Point3 {
  x: number
  y: number
  z: number
}

export interface SurfaceHit {
  position: Point3
  normal: Point3
  classification?: "wall" | "other"
}

export interface SurfaceSettings {
  width: number
  height: number
  maxInclination: number
  minDistance: number
  maxDistance: number
  resolution: number
  maxDeviation: number
  minimumRatio: number
  stabilitySeconds: number
}

export interface WallFrame {
  center: Point3
  normal: Point3
  right: Point3
  up: Point3
}

export type Rejection = "tooNear" | "tooFar" | "orientation" | "irregular" | "obstacle"
export type SampleKind = "valid" | "unavailable" | "irregular" | "obstacle"
export interface Sample {
  kind: SampleKind
  deviation: number
}
export interface ValidationResult {
  state: "INSUFFICIENT_DATA" | "INVALID_SURFACE" | "VALID_SURFACE"
  reason?: Rejection
  validRatio: number
  observedRatio: number
  maxDeviation: number
  confidence: number
}

export const point = (x: number, y: number, z: number): Point3 => ({ x, y, z })
export const add = (a: Point3, b: Point3): Point3 => point(a.x + b.x, a.y + b.y, a.z + b.z)
export const subtract = (a: Point3, b: Point3): Point3 => point(a.x - b.x, a.y - b.y, a.z - b.z)
export const scale = (v: Point3, s: number): Point3 => point(v.x * s, v.y * s, v.z * s)
export const dot = (a: Point3, b: Point3): number => a.x * b.x + a.y * b.y + a.z * b.z
export const length = (v: Point3): number => Math.hypot(v.x, v.y, v.z)
export const cross = (a: Point3, b: Point3): Point3 =>
  point(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)

export function unit(v: Point3): Point3 | null {
  const size = length(v)
  return Number.isFinite(size) && size > 1e-5 ? scale(v, 1 / size) : null
}

const WORLD_UP = point(0, 1, 0)

/** Reconstructed preview triangles are noisier than the fitted wall plane. */
export function roomMeshSettings(settings: SurfaceSettings, previewDeviation: number): SurfaceSettings {
  return { ...settings, maxDeviation: Math.max(settings.maxDeviation, previewDeviation) }
}

export function wallFrame(hit: SurfaceHit, viewer: Point3): WallFrame | null {
  let normal = unit(hit.normal)
  if (!normal) return null
  if (dot(normal, subtract(viewer, hit.position)) < 0) normal = scale(normal, -1)
  const right = unit(cross(WORLD_UP, normal))
  if (!right) return null
  return { center: hit.position, normal, right, up: cross(normal, right) }
}

export function rejectCandidate(hit: SurfaceHit, viewer: Point3, settings: SurfaceSettings): Rejection | undefined {
  const distance = length(subtract(viewer, hit.position))
  if (distance < settings.minDistance) return "tooNear"
  if (distance > settings.maxDistance) return "tooFar"
  const normal = unit(hit.normal)
  if (hit.classification === "other" || (normal && Math.abs(normal.y) > Math.sin(settings.maxInclination * Math.PI / 180))) {
    return "orientation"
  }
  return undefined
}

export function footprint(frame: WallFrame, settings: SurfaceSettings): Point3[] {
  const samples: Point3[] = []
  const last = settings.resolution - 1
  for (let row = 0; row <= last; row++) {
    for (let column = 0; column <= last; column++) {
      const horizontal = scale(frame.right, (column / last - 0.5) * settings.width)
      const vertical = scale(frame.up, (row / last - 0.5) * settings.height)
      samples.push(add(frame.center, add(horizontal, vertical)))
    }
  }
  return samples
}

/** Estimate a vertical room wall from a set of nearby mesh triangles. */
export function fitRoomWall(frame: WallFrame, hits: (SurfaceHit | null)[], settings: SurfaceSettings): WallFrame {
  const normal = unit(point(frame.normal.x, 0, frame.normal.z))
  if (!normal) return frame
  const right = cross(WORLD_UP, normal)
  const nearby: { x: number; depth: number }[] = []
  for (const hit of hits) {
    if (!hit) continue
    const offset = subtract(hit.position, frame.center)
    if (Math.abs(dot(offset, normal)) <= settings.maxDeviation * 3) {
      nearby.push({ x: dot(offset, right), depth: dot(offset, normal) })
    }
  }
  if (nearby.length < 3) return frame

  let bestSlope = 0
  let bestDepth = 0
  let bestCount = 0
  let bestError = Infinity
  const maxSlope = Math.tan(settings.maxInclination * Math.PI / 180)
  for (let first = 0; first < nearby.length; first++) {
    for (let second = first + 1; second < nearby.length; second++) {
      const a = nearby[first]
      const b = nearby[second]
      if (Math.abs(b.x - a.x) < settings.width / 2) continue
      const slope = (b.depth - a.depth) / (b.x - a.x)
      const depth = a.depth - slope * a.x
      if (Math.abs(slope) > maxSlope || Math.abs(depth) > settings.maxDeviation * 1.5) continue
      let count = 0
      let error = 0
      for (const p of nearby) {
        const deviation = Math.abs(p.depth - slope * p.x - depth)
        if (deviation <= settings.maxDeviation) {
          count++
          error += deviation
        }
      }
      if (count > bestCount || (count === bestCount && error < bestError)) {
        bestCount = count
        bestError = error
        bestSlope = slope
        bestDepth = depth
      }
    }
  }
  if (bestCount < 3) return frame
  const fittedNormal = unit(subtract(normal, scale(right, bestSlope)))
  if (!fittedNormal) return frame
  return {
    center: add(frame.center, scale(normal, bestDepth)),
    normal: fittedNormal,
    right: cross(WORLD_UP, fittedNormal),
    up: WORLD_UP,
  }
}

export function evaluateSample(
  frame: WallFrame, hit: SurfaceHit | null, settings: SurfaceSettings, normalTolerance = 20,
): Sample {
  if (!hit) return { kind: "unavailable", deviation: 0 }
  const normal = unit(hit.normal)
  const offset = dot(subtract(hit.position, frame.center), frame.normal)
  if (!Number.isFinite(offset)) return { kind: "unavailable", deviation: 0 }
  const deviation = Math.abs(offset)
  if (offset > settings.maxDeviation) return { kind: "obstacle", deviation }
  if (deviation > settings.maxDeviation || hit.classification === "other") return { kind: "irregular", deviation }
  if (!normal) return { kind: "unavailable", deviation: 0 }
  const kind = Math.abs(dot(normal, frame.normal)) >= Math.cos(normalTolerance * Math.PI / 180) ?
    "valid" : "irregular"
  return { kind, deviation }
}

export function summarizeSamples(samples: Sample[], settings: SurfaceSettings): ValidationResult {
  let valid = 0
  let observed = 0
  let maxDeviation = 0
  let obstacles = 0
  for (const sample of samples) {
    if (sample.kind === "unavailable") continue
    observed++
    if (sample.kind === "valid") valid++
    if (sample.kind === "obstacle") obstacles++
    maxDeviation = Math.max(maxDeviation, sample.deviation)
  }
  const count = settings.resolution ** 2
  const validRatio = valid / count
  const observedRatio = observed / count
  const metrics = { validRatio, observedRatio, maxDeviation, confidence: validRatio }
  if (obstacles >= 2) return { ...metrics, state: "INVALID_SURFACE", reason: "obstacle" }
  if ((count - observed + valid) / count < settings.minimumRatio) {
    return { ...metrics, state: "INVALID_SURFACE", reason: "irregular" }
  }
  if (obstacles > 0 || validRatio < settings.minimumRatio) return { ...metrics, state: "INSUFFICIENT_DATA" }
  return { ...metrics, state: "VALID_SURFACE" }
}

export function sameCandidate(a: WallFrame, b: WallFrame, maxShift: number): boolean {
  return length(subtract(a.center, b.center)) <= maxShift && dot(a.normal, b.normal) >= Math.cos(10 * Math.PI / 180)
}
