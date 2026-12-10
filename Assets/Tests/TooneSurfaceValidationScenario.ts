import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import {
  evaluateSample, fitRoomWall, footprint, point, rejectCandidate, roomMeshSettings, sameCandidate,
  summarizeSamples, wallFrame,
  type SurfaceSettings,
} from "../Scripts/SurfaceValidator"

const settings: SurfaceSettings = {
  width: 80,
  height: 60,
  maxInclination: 15,
  minDistance: 100,
  maxDistance: 300,
  resolution: 5,
  maxDeviation: 3,
  minimumRatio: 0.9,
  stabilitySeconds: 1,
}

@component
export class TooneSurfaceValidationScenario extends Scenario {
  async run(): Promise<void> {
    const viewer = point(0, 0, 0)
    const flat = { position: point(0, 0, -180), normal: point(0, 0, 1) }
    const frame = wallFrame(flat, viewer)
    if (!frame) throw new Error("Expected a frame from the synthetic vertical wall")
    const flipped = wallFrame({ ...flat, normal: point(0, 0, -1) }, viewer)
    if (!flipped) throw new Error("Expected a frame when the input normal is reversed")
    expect(flipped.normal.z).toBe(1)
    expect(wallFrame({ ...flat, normal: point(0, 0, 0) }, viewer)).toBeNull()
    expect(sameCandidate(frame, { ...flipped, center: point(2, 0, -180) }, 4)).toBe(true)
    expect(sameCandidate(frame, { ...flipped, center: point(6, 0, -180) }, 4)).toBe(false)
    expect(rejectCandidate(flat, viewer, settings)).toBe(undefined)
    expect(rejectCandidate({ ...flat, normal: point(0, 1, 0) }, viewer, settings)).toBe("orientation")
    expect(rejectCandidate({ ...flat, normal: point(0, -1, 0) }, viewer, settings)).toBe("orientation")
    expect(rejectCandidate({ ...flat, normal: point(0, 0.5, 1) }, viewer, settings)).toBe("orientation")
    expect(rejectCandidate({ ...flat, position: point(0, 0, -90) }, viewer, settings)).toBe("tooNear")
    expect(rejectCandidate({ ...flat, position: point(0, 0, -310) }, viewer, settings)).toBe("tooFar")

    const grid = footprint(frame, settings)
    expect(grid.length).toBe(25)
    expect(grid[24].x - grid[0].x).toBe(80)
    expect(grid[24].y - grid[0].y).toBe(60)

    const matches = grid.map((position) => evaluateSample(frame, { ...flat, position }, settings))
    const missing = evaluateSample(frame, null, settings)
    const beyondEdge = evaluateSample(frame, { ...flat, position: point(0, 0, -220) }, settings)
    const obstruction = evaluateSample(frame, { ...flat, position: point(0, 0, -165) }, settings)

    expect(summarizeSamples(matches, settings).state).toBe("VALID_SURFACE")
    expect(summarizeSamples([...matches.slice(0, 22), missing, missing, missing], settings).state)
      .toBe("INSUFFICIENT_DATA")
    expect(summarizeSamples([...matches.slice(0, 22), beyondEdge, beyondEdge, beyondEdge], settings).reason)
      .toBe("irregular")
    expect(summarizeSamples([...matches.slice(0, 23), obstruction, obstruction], settings).reason)
      .toBe("obstacle")
    expect(summarizeSamples([...matches.slice(0, 24), obstruction], settings).state)
      .toBe("INSUFFICIENT_DATA")

    const noisyFrame = wallFrame({ ...flat, normal: point(0.13, 0.14, 1) }, viewer)
    if (!noisyFrame) throw new Error("Missing frame for the noisy mesh fixture")
    const roomHits = grid.map((position) => ({ ...flat, position }))
    const fitted = fitRoomWall(noisyFrame, roomHits, settings)
    expect(fitted.normal.x).toBeCloseTo(0, 3)
    expect(fitted.normal.y).toBeCloseTo(0, 3)
    expect(fitted.normal.z).toBeCloseTo(1, 3)
    expect(summarizeSamples(roomHits.map((hit) => evaluateSample(fitted, hit, settings)), settings).state)
      .toBe("VALID_SURFACE")

    const preview = roomMeshSettings(settings, 6)
    const meshNoise = roomHits.map((hit, index) => {
      if (index === 3 || index === 8) return { ...hit, position: point(hit.position.x, hit.position.y, -175) }
      if (index === 19 || index === 23) return { ...hit, normal: point(0.5, 0, 1) }
      return hit
    })
    expect(summarizeSamples(meshNoise.map((hit) => evaluateSample(fitted, hit, settings)), settings).reason)
      .toBe("obstacle")
    expect(summarizeSamples(meshNoise.map((hit) => evaluateSample(fitted, hit, preview, 35)), preview).state)
      .toBe("VALID_SURFACE")
    expect(summarizeSamples([...matches.slice(0, 23), obstruction, obstruction], preview).reason)
      .toBe("obstacle")
  }
}
