import {Color, Primitives} from "../../Scripts/SpatialMesh"
import {point} from "../../Scripts/SurfaceValidator"

/** Radius of a tomato (cm, before scaling). */
export const TOMATO_RADIUS = 2.1

const RED: Color = [0.88, 0.12, 0.07, 1]
const RED_LIGHT: Color = [0.98, 0.3, 0.18, 1]
const GREEN: Color = [0.18, 0.55, 0.15, 1]
const MARKER: Color = [0.55, 0.05, 0.05, 1]

function quad(prim: Primitives, pts: [number, number, number][], color: Color) {
  const p = pts.map(([x, y, z]) => point(x, y, z))
  prim.frontPolygon(p, color)
  prim.frontPolygon(p.slice().reverse(), color) // both sides, whichever way the material culls
}

/** A ripe tomato: a slightly squashed sphere with a lighter shine on top and a green leafy cap. */
export function buildTomato(prim: Primitives) {
  const rings = 7
  const sides = 12
  const r = TOMATO_RADIUS
  const ringPoints: [number, number][] = [] // [y, radius]
  for (let i = 0; i <= rings; i++) {
    const a = (i / rings) * Math.PI - Math.PI / 2 // -90 .. +90 degrees
    ringPoints.push([Math.sin(a) * r * 0.9, Math.max(0.01, Math.cos(a) * r)])
  }
  for (let i = 0; i < rings; i++) {
    const [y0, r0] = ringPoints[i]
    const [y1, r1] = ringPoints[i + 1]
    const color = i >= rings - 3 ? RED_LIGHT : RED
    for (let s = 0; s < sides; s++) {
      const a0 = (s / sides) * Math.PI * 2
      const a1 = ((s + 1) / sides) * Math.PI * 2
      quad(prim, [
        [Math.cos(a0) * r0, y0, Math.sin(a0) * r0], [Math.cos(a1) * r0, y0, Math.sin(a1) * r0],
        [Math.cos(a1) * r1, y1, Math.sin(a1) * r1], [Math.cos(a0) * r1, y1, Math.sin(a0) * r1],
      ], color)
    }
  }
  // leafy cap: a flat green star on top
  const top = r * 0.9
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2
    const b = a + 0.5
    quad(prim, [
      [0, top + 0.2, 0], [Math.cos(a) * 1.5, top + 0.15, Math.sin(a) * 1.5],
      [Math.cos(b) * 0.7, top + 0.3, Math.sin(b) * 0.7], [0, top + 0.5, 0],
    ], GREEN)
  }
  prim.box(0, top + 0.5, 0, 0.35, 0.8, 0.35, GREEN) // stem
}

/** A flat dark-red disc that shows where a tomato will land. Lies on y = 0. */
export function buildMarker(prim: Primitives) {
  const sides = 14
  const r = 3.2
  for (let s = 0; s < sides; s++) {
    const a0 = (s / sides) * Math.PI * 2
    const a1 = ((s + 1) / sides) * Math.PI * 2
    quad(prim, [[0, 0, 0], [Math.cos(a0) * r, 0, Math.sin(a0) * r], [Math.cos(a1) * r, 0, Math.sin(a1) * r], [0, 0, 0]], MARKER)
  }
}
