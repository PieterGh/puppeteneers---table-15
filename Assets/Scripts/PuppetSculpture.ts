import { Color, Primitives } from "./SpatialMesh"
import { point } from "./SurfaceValidator"

type Ring = [height: number, xRadius: number, zRadius: number, zCenter?: number]
type Paint = { fabric: Color; seam: Color; trim: Color }

const IVORY: Color = [0.83, 0.74, 0.53, 1]
const WOOD: Color = [0.78, 0.49, 0.28, 1]
const CHIN: Color = [0.64, 0.35, 0.19, 1]
const LIPS: Color = [0.33, 0.105, 0.075, 1]
const INK: Color = [0.11, 0.071, 0.042, 1]
const BRASS: Color = [0.88, 0.60, 0.23, 1]
const SOLE: Color = [0.19, 0.106, 0.063, 1]

export function costume(mariette: boolean): Paint {
  return mariette
    ? { fabric: [0.095, 0.39, 0.32, 1], seam: [0.21, 0.55, 0.42, 1], trim: [0.63, 0.46, 0.22, 1] }
    : { fabric: [0.39, 0.20, 0.094, 1], seam: [0.57, 0.31, 0.15, 1], trim: [0.76, 0.52, 0.26, 1] }
}

function tone(color: Color, brightness: number): Color {
  return [color[0] * brightness, color[1] * brightness, color[2] * brightness, color[3]]
}

function lathe(mesh: Primitives, rings: Ring[], paint: Color, x = 0, segments = 12): void {
  for (let side = 0; side < segments; side++) {
    const a = side * Math.PI * 2 / segments
    const b = (side + 1) * Math.PI * 2 / segments
    const middle = (a + b) / 2
    const color = tone(paint, 0.78 + 0.18 * Math.cos(middle) - 0.075 * Math.sin(middle))
    const at = (ring: Ring, theta: number) => point(
      x + Math.sin(theta) * ring[1],
      ring[0],
      (ring[3] ?? 0) + Math.cos(theta) * ring[2],
    )
    for (let row = 1; row < rings.length; row++) {
      const lower = rings[row - 1]
      const upper = rings[row]
      mesh.frontPolygon([at(lower, a), at(lower, b), at(upper, b), at(upper, a)], color)
    }
    const bottom = rings[0]
    const top = rings[rings.length - 1]
    mesh.frontPolygon([point(x, bottom[0], bottom[3] ?? 0), at(bottom, b), at(bottom, a)], tone(paint, 0.68))
    mesh.frontPolygon([point(x, top[0], top[3] ?? 0), at(top, a), at(top, b)], paint)
  }
}

function oval(mesh: Primitives, x: number, y: number, rx: number, ry: number, z: number, color: Color): void {
  const shape = []
  for (let i = 0; i < 10; i++) {
    const angle = i * Math.PI * 2 / 10
    shape.push(point(x + Math.cos(angle) * rx, y + Math.sin(angle) * ry, z))
  }
  mesh.frontPolygon(shape, color)
}

function embroidery(mesh: Primitives, x: number, y: number, z: number, size: number, color: Color): void {
  mesh.frontPolygon([point(x, y - size, z), point(x + size * .72, y, z),
    point(x, y + size, z), point(x - size * .72, y, z)], color)
}

export function tailoredTorso(mesh: Primitives, cloth: Paint, mariette: boolean): void {
  lathe(mesh, [[-2.0, 3.78, 1.64], [-0.75, 4.12, 1.88], [1.9, 3.10, 1.99],
    [5.0, 3.13, 2.13], [7.6, 3.82, 2.06], [9.05, 2.84, 1.73],
    [9.45, 1.30, 1.28]], cloth.fabric, 0, 12)
  lathe(mesh, [[9.02, .87, .83], [10.20, .92, .85]], WOOD, 0, 8)
  for (const side of [-1, 1]) {
    const x = side * 0.18
    const lapel = [point(x, 4.22, 2.20), point(2.40 * side, 8.82, 1.45), point(1.02 * side, 9.18, 1.53)]
    mesh.frontPolygon(side < 0 ? lapel.reverse() : lapel, cloth.seam)
    const outer = 1.13 * side
    const inner = 0.36 * side
    mesh.box(side * 2.1, 0.05, 1.76, 1.04, .30, .18, cloth.trim)
    for (let button = 0; button < 3; button++) {
      const y = 2.55 + button * 1.16
      oval(mesh, outer, y, .20, .20, 2.13, BRASS)
      if (mariette) embroidery(mesh, inner + side * .17, y, 2.16, .23, cloth.trim)
    }
  }
  mesh.frontPolygon([point(-1.51, 8.4, 1.77), point(0, 6.05, 2.13), point(1.51, 8.4, 1.77),
    point(0.20, 9.05, 1.55), point(-0.2, 9.05, 1.55)], IVORY)
  mesh.box(0, 1.12, 1.84, 4.75, .19, .2, cloth.trim)
}

export function carvedHead(mesh: Primitives, cloth: Paint, mariette: boolean): void {
  const cheeks = mariette ? 2.63 : 2.92
  lathe(mesh, [[0.08, .68, 0.89, .04], [0.73, 1.73, 1.55, .1],
    [1.53, 2.32, 1.87, .04], [2.78, cheeks, 2.10], [4.1, cheeks * .91, 1.91],
    [5.20, 1.92, 1.67], [5.73, .98, 1.03]], WOOD, 0, 14)
  for (const side of [-1, 1]) {
    const ear = side * (cheeks * .91)
    lathe(mesh, [[1.84, .17, .18, .18], [2.28, .54, .38, .20],
      [3.05, .50, .40, .16], [3.48, .17, .19]], CHIN, ear, 8)
    const x = side * 1.14
    oval(mesh, x, 3.57, .59, .28, 1.83, IVORY)
    oval(mesh, x - side * .14, 3.59, .22, .21, 1.866, INK)
    oval(mesh, x - side * .19, 3.64, .060, .052, 1.872, IVORY)
    const outer = side * 1.82
    const inner = side * .60
    mesh.box((outer + inner) / 2, 4.11, 1.68, Math.abs(outer - inner), .16, .13, INK)
    oval(mesh, side * 1.55, 2.38, .52, .31, 1.74, tone(LIPS, 1.32))
  }
  const ridge = mariette ? 2.84 : 3.11
  mesh.frontPolygon([point(-.62, 2.41, 1.91), point(0.65, 2.41, 1.90), point(.13, 2.60, ridge)], tone(CHIN, 0.87))
  mesh.frontPolygon([point(.65, 2.41, 1.90), point(.32, 3.69, 1.94), point(.13, 2.60, ridge)], CHIN)
  mesh.frontPolygon([point(-.32, 3.70, 1.95), point(-.62, 2.41, 1.91), point(.13, 2.60, ridge)], tone(WOOD, 1.12))
  mesh.frontPolygon([point(.32, 3.69, 1.94), point(-.32, 3.70, 1.95), point(.13, 2.60, ridge)], WOOD)
  oval(mesh, 0, 1.61, mariette ? .70 : .84, .20, 1.98, LIPS)
  if (mariette) {
    for (const side of [-1, 1]) {
      lathe(mesh, [[.97, .15, .12, -0.02], [1.58, .50, .56, .04],
        [3.89, .60, .63, -.14], [5.00, .25, .31, -.32]], tone(CHIN, .59), side * 2.35, 8)
      oval(mesh, side * 2.65, 1.95, .18, .26, .71, BRASS)
    }
    lathe(mesh, [[4.83, 2.43, 1.96, -.31], [5.26, 2.60, 2.02, -.38],
      [6.24, 2.27, 1.79, -.52], [6.92, 1.05, .95, -.59]], IVORY)
    lathe(mesh, [[4.89, 2.48, 2.03, -.29], [5.07, 2.60, 2.05, -.34]], cloth.seam)
  } else {
    for (const side of [-1, 1]) {
      oval(mesh, side * .55, 1.91, .66, .22, 2.035, INK)
    }
    lathe(mesh, [[4.81, 3.07, 2.60, .25], [5.04, 3.09, 2.61, .22],
      [5.42, 2.74, 2.01, -.09], [6.24, 2.34, 1.79, -.18], [6.72, 1.13, .86, -.24]],
    cloth.fabric)
    lathe(mesh, [[5.09, 2.87, 2.17, .03], [5.30, 2.83, 2.04, -.03]], cloth.trim)
  }
}

export function upperSleeve(mesh: Primitives, cloth: Paint): void {
  lathe(mesh, [[-4.1, .84, .86], [-2.9, 1.12, 1.16], [-.40, 1.22, 1.19],
    [.50, .91, .94]], cloth.fabric, 0, 9)
  oval(mesh, 0, -3.86, .27, .27, .91, cloth.trim)
}

export function forearm(mesh: Primitives, cloth: Paint, key: boolean): void {
  lathe(mesh, [[-3.57, .66, .67], [-2.40, .88, .91], [-.15, .90, .95],
    [.27, .71, .72]], cloth.fabric, 0, 9)
  lathe(mesh, [[-3.62, .74, .75], [-3.23, .79, .78]], IVORY, 0, 9)
  lathe(mesh, [[-4.95, .35, .39, .03], [-4.54, .58, .48, .04],
    [-3.85, .58, .50, .03], [-3.49, .43, .40]], WOOD, 0, 9)
  oval(mesh, -.28, -4.25, .25, .52, .46, CHIN)
  if (!key) return
  const keyZ = .69
  mesh.box(-1.82, -4.45, keyZ, 2.84, .24, .33, BRASS)
  mesh.box(-3.00, -4.79, keyZ, .30, .74, .33, BRASS)
  mesh.box(-2.51, -4.64, keyZ, .24, .49, .30, BRASS)
  for (const side of [-1, 1]) {
    mesh.box(.19, -4.45 + side * .50, keyZ, 1.08, .21, .29, BRASS)
    mesh.box(.19 + side * .46, -4.45, keyZ, .21, 1.02, .29, BRASS)
  }
}

export function breeches(mesh: Primitives, cloth: Paint, mariette: boolean): void {
  lathe(mesh, [[-4.75, .84, .89], [-3.43, 1.12, 1.16], [-1.25, 1.29, 1.16],
    [.47, 1.18, 1.12]], mariette ? tone(cloth.fabric, .76) : tone(cloth.fabric, .63), 0, 9)
  lathe(mesh, [[-4.81, .86, .88], [-4.48, .94, .94]], cloth.trim, 0, 8)
}

export function stockingsAndShoes(mesh: Primitives, mariette: boolean): void {
  lathe(mesh, [[-4.06, .46, .52], [-2.6, .65, .64], [-.72, .77, .77],
    [.16, .66, .68]], mariette ? tone(IVORY, .74) : tone(IVORY, .85), 0, 9)
  lathe(mesh, [[-4.95, .92, 1.56, .47], [-4.70, 1.01, 1.66, .52],
    [-4.13, .89, 1.42, .42], [-3.76, .52, .67, .10]], SOLE, 0, 9)
  oval(mesh, 0, -4.05, .28, .15, 1.45, BRASS)
}
