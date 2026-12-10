import {Color, Primitives} from "../../Scripts/SpatialMesh"
import {point} from "../../Scripts/SurfaceValidator"

/** Size of a medieval obstacle (cm), all standing on y = 0 and centred on x = z = 0. */
export type ObstacleShape = {name: string; width: number; height: number; build: (prim: Primitives) => void}

const WOOD: Color = [0.45, 0.26, 0.11, 1]
const WOOD_DARK: Color = [0.3, 0.17, 0.07, 1]
const IRON: Color = [0.22, 0.22, 0.25, 1]
const STONE: Color = [0.5, 0.5, 0.52, 1]
const STONE_LIGHT: Color = [0.64, 0.63, 0.6, 1]
const STONE_DARK: Color = [0.36, 0.36, 0.4, 1]
const HAY: Color = [0.86, 0.68, 0.22, 1]
const HAY_DARK: Color = [0.66, 0.5, 0.14, 1]
const ROPE: Color = [0.4, 0.28, 0.12, 1]
const BANNER: Color = [0.7, 0.1, 0.12, 1]
const GOLD: Color = [0.95, 0.75, 0.2, 1]

/** Both windings, so the faces show whichever way the material culls. */
function quad(prim: Primitives, pts: [number, number, number][], color: Color) {
  const p = pts.map(([x, y, z]) => point(x, y, z))
  prim.frontPolygon(p, color)
  prim.frontPolygon(p.slice().reverse(), color)
}

/** A barrel-like solid of revolution: rings are [height, radius]. */
function lathe(prim: Primitives, rings: [number, number][], color: Color, sides = 12, cap = true) {
  for (let i = 0; i < rings.length - 1; i++) {
    const [y0, r0] = rings[i]
    const [y1, r1] = rings[i + 1]
    for (let s = 0; s < sides; s++) {
      const a0 = (s / sides) * Math.PI * 2
      const a1 = ((s + 1) / sides) * Math.PI * 2
      quad(prim, [
        [Math.cos(a0) * r0, y0, Math.sin(a0) * r0], [Math.cos(a1) * r0, y0, Math.sin(a1) * r0],
        [Math.cos(a1) * r1, y1, Math.sin(a1) * r1], [Math.cos(a0) * r1, y1, Math.sin(a0) * r1],
      ], color)
    }
  }
  if (cap) {
    const [y, r] = rings[rings.length - 1]
    for (let s = 0; s < sides; s++) {
      const a0 = (s / sides) * Math.PI * 2
      const a1 = ((s + 1) / sides) * Math.PI * 2
      quad(prim, [[0, y, 0], [Math.cos(a0) * r, y, Math.sin(a0) * r], [Math.cos(a1) * r, y, Math.sin(a1) * r], [0, y, 0]], color)
    }
  }
}

/** A square pyramid (spike) from a base at y0 up to a tip. */
function spike(prim: Primitives, x: number, y0: number, y1: number, half: number, color: Color) {
  const b: [number, number, number][] = [[x - half, y0, -half], [x + half, y0, -half], [x + half, y0, half], [x - half, y0, half]]
  const tip: [number, number, number] = [x, y1, 0]
  for (let i = 0; i < 4; i++) quad(prim, [b[i], b[(i + 1) % 4], tip, tip], color)
}

export const OBSTACLE_SHAPES: ObstacleShape[] = [
  {
    name: "barrel", width: 4.4, height: 4.4,
    build: (p) => {
      lathe(p, [[0, 1.8], [1.2, 2.15], [2.2, 2.25], [3.2, 2.15], [4.2, 1.8]], WOOD)
      // iron hoops and a darker lid
      lathe(p, [[0.55, 2.0], [0.95, 2.1]], IRON, 12, false)
      lathe(p, [[3.35, 2.18], [3.75, 2.05]], IRON, 12, false)
      lathe(p, [[4.2, 1.8], [4.4, 1.7]], WOOD_DARK)
    },
  },
  {
    name: "stone wall", width: 5.2, height: 4.6,
    build: (p) => {
      p.box(0, 1.6, 0, 5.2, 3.2, 3, STONE)
      p.box(0, 0.8, 1.52, 5.2, 0.12, 0.1, STONE_DARK) // mortar lines on the front
      p.box(0, 1.9, 1.52, 5.2, 0.12, 0.1, STONE_DARK)
      p.box(-0.9, 1.35, 1.54, 0.12, 1.1, 0.1, STONE_DARK)
      p.box(1.1, 2.5, 1.54, 0.12, 1.1, 0.1, STONE_DARK)
      for (const x of [-1.9, 0, 1.9]) p.box(x, 3.9, 0, 1.2, 1.4, 3, STONE_LIGHT) // battlements
      p.box(0, 3.25, 0, 5.2, 0.15, 3.1, STONE_DARK)
    },
  },
  {
    name: "spike fence", width: 5.2, height: 4.8,
    build: (p) => {
      p.box(0, 0.6, 0, 5.2, 0.5, 0.8, WOOD_DARK) // ground beam
      p.box(0, 2.0, 0, 5.0, 0.4, 0.7, WOOD_DARK) // cross beam
      for (const x of [-2, -0.7, 0.7, 2]) {
        p.box(x, 1.8, 0, 0.8, 3.6, 0.8, WOOD)
        spike(p, x, 3.6, 4.8, 0.4, WOOD)
      }
    },
  },
  {
    name: "hay bale", width: 5.0, height: 3.6,
    build: (p) => {
      p.box(0, 1.5, 0, 5.0, 3.0, 3.2, HAY)
      p.box(-1.3, 1.5, 0, 0.35, 3.1, 3.3, ROPE)
      p.box(1.3, 1.5, 0, 0.35, 3.1, 3.3, ROPE)
      p.box(0, 3.0, 0, 5.0, 0.2, 3.2, HAY_DARK)
      p.box(0.4, 3.45, 0.2, 0.15, 0.7, 0.15, HAY_DARK) // loose straw
      p.box(-0.5, 3.4, -0.4, 0.15, 0.6, 0.15, HAY_DARK)
    },
  },
  {
    name: "banner pole", width: 3.4, height: 4.8,
    build: (p) => {
      p.box(0, 0.4, 0, 3.0, 0.8, 2.4, STONE) // stone base
      p.box(-1.0, 2.8, 0, 0.3, 4.8, 0.3, WOOD_DARK) // pole
      spike(p, -1.0, 4.8, 5.0, 0.3, GOLD)
      p.box(0.3, 3.9, 0, 2.2, 1.6, 0.12, BANNER) // pennant
      p.box(0.3, 3.9, 0.08, 1.2, 0.35, 0.1, GOLD)
    },
  },
]
