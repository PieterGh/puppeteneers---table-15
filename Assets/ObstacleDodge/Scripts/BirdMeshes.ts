import {Color, Primitives} from "../../Scripts/SpatialMesh"
import {point} from "../../Scripts/SurfaceValidator"

const BODY: Color = [0.13, 0.13, 0.17, 1]
const WING: Color = [0.24, 0.24, 0.32, 1]
const WING_TIP: Color = [0.1, 0.1, 0.13, 1]
const BEAK: Color = [0.95, 0.62, 0.1, 1]

/** Size (cm) of the bird's body, used for collisions. */
export const BIRD_WIDTH = 5
export const BIRD_HEIGHT = 2.2

function quad(prim: Primitives, pts: [number, number, number][], color: Color) {
  const p = pts.map(([x, y, z]) => point(x, y, z))
  prim.frontPolygon(p, color)
  prim.frontPolygon(p.slice().reverse(), color) // both sides, whichever way the material culls
}

/**
 * A crow flying towards -x (left). Origin at the body centre.
 * Two wing poses (0 = wings up, 1 = wings down) are swapped to flap.
 */
export function buildBird(prim: Primitives, pose: 0 | 1) {
  prim.box(0, 0, 0, 2.8, 1.4, 1.3, BODY)
  prim.box(-1.8, 0.5, 0, 1.2, 1.1, 1.1, BODY) // head
  prim.box(-2.65, 0.4, 0, 0.8, 0.3, 0.35, BEAK)
  prim.box(1.9, 0.1, 0, 1.4, 0.3, 0.9, BODY) // tail
  const dy = pose === 0 ? 1 : -1
  for (const side of [-1, 1]) {
    // wing: root along the body, tip raised or lowered and swept back
    quad(prim, [
      [-0.8, 0.5, 0.55 * side], [0.9, 0.5, 0.55 * side],
      [1.5, 0.5 + 2.4 * dy, 2.6 * side], [-0.3, 0.5 + 2.6 * dy, 2.4 * side],
    ], WING)
    quad(prim, [
      [-0.3, 0.5 + 2.6 * dy, 2.4 * side], [1.5, 0.5 + 2.4 * dy, 2.6 * side],
      [1.6, 0.5 + 3.4 * dy, 3.4 * side], [-0.1, 0.5 + 3.6 * dy, 3.2 * side],
    ], WING_TIP)
  }
}
