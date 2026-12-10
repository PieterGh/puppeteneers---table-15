import { CurtainPanel } from "./CurtainPanel"
import { child, Color, Primitives } from "./SpatialMesh"
import { point } from "./SurfaceValidator"

const MASK: Color = [0, 0, 0, 0]

/** Measurements of the theatre_toone model, in the model's own centimetres (origin: centre of the floor). */
const MODEL = {
  width: 200,
  height: 174,
  frontZ: 72.8, // front face of the wooden facade
  centerY: 87,
  floorY: 26, // top of the stage floor
  ceilingY: 150, // under the roof
  stageZ: -5, // where the puppets stand, between back wall and curtains
  stageHalfWidth: 78,
}

export interface StageMetrics {
  /** Usable width, floor height, ceiling height and depth of the stage, in theatre-anchor centimetres. */
  width: number
  floor: number
  ceiling: number
  z: number
}

/** Same contract as the procedural CurtainPanel: width 1 = closed, about 0.22 = open. */
export interface Curtain {
  reset(width: number): void
  update(width: number, seconds: number): void
}

/**
 * Merges the static wooden parts of the model (frame, walls, floor, roof, backdrop...) into one mesh,
 * so the whole fixed theatre is a single draw call. If anything goes wrong the original parts are kept.
 */
function mergeStaticParts(model: SceneObject, names: string[]): void {
  const parts: {object: SceneObject; rmv: RenderMeshVisual}[] = []
  for (const name of names) {
    const object = find(model, name)
    const rmv = object ? (object.getComponent("Component.RenderMeshVisual") as RenderMeshVisual) : null
    if (object && rmv && rmv.mesh) parts.push({object, rmv})
  }
  if (parts.length < 2) return
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3},
    {name: "texture0", components: 2}
  ])
  builder.topology = MeshTopology.Triangles
  const all: number[] = []
  const indices: number[] = []
  let count = 0
  for (const part of parts) {
    const mesh = part.rmv.mesh
    const pos = mesh.extractVerticesForAttribute("position")
    const nor = mesh.extractVerticesForAttribute("normal")
    const uv = mesh.extractVerticesForAttribute("texture0")
    const idx = mesh.extractIndices()
    const n = Math.floor(pos.length / 3)
    if (n === 0 || nor.length < n * 3 || uv.length < n * 2 || idx.length === 0) return
    // The parts sit at the origin of the model, so their vertices are already in model space.
    for (let i = 0; i < n; i++) {
      all.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], uv[i * 2], uv[i * 2 + 1])
    }
    for (const index of idx) indices.push(index + count)
    count += n
  }
  if (count >= 65535) return
  builder.indexType = MeshIndexType.UInt16
  builder.appendVerticesInterleaved(all)
  builder.appendIndices(indices)
  builder.updateMesh()
  const host = parts[0].object.getParent()
  const merged = global.scene.createSceneObject("Theatre Static (merged)")
  merged.setParent(host)
  merged.layer = host.layer
  const visual = merged.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
  visual.mesh = builder.getMesh()
  visual.mainMaterial = parts[0].rmv.mainMaterial
  for (const part of parts) part.object.enabled = false
}

function find(root: SceneObject, name: string): SceneObject | null {
  if (root.name === name) return root
  for (let index = 0; index < root.getChildrenCount(); index++) {
    const found = find(root.getChild(index), name)
    if (found) return found
  }
  return null
}

/** Convex polygons that tile the square [-reach, reach]^2 outside the convex counter-clockwise `hole`. */
export function ringAround(hole: [number, number][], reach: number): [number, number][][] {
  const cx = 0
  const cy = hole.reduce((sum, p) => sum + p[1], 0) / hole.length
  const project = (p: [number, number]): { point: [number, number]; side: number } => {
    const dx = p[0] - cx
    const dy = p[1] - cy
    const tx = dx > 0 ? (reach - cx) / dx : dx < 0 ? (-reach - cx) / dx : Infinity
    const ty = dy > 0 ? (reach - cy) / dy : dy < 0 ? (-reach - cy) / dy : Infinity
    const t = Math.min(tx, ty)
    const side = tx < ty ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3 // right, top, left, bottom
    return { point: [cx + dx * t, cy + dy * t], side }
  }
  const corners: [number, number][] = [[reach, reach], [-reach, reach], [-reach, -reach], [reach, -reach]]
  const projected = hole.map(project)
  const polygons: [number, number][][] = []
  for (let index = 0; index < hole.length; index++) {
    const next = (index + 1) % hole.length
    const a = projected[index]
    const b = projected[next]
    // Outline of the strip outside this hole edge: hole edge, out to the box along b, back along the box
    // (through any corners) to a, and in to the hole.
    const between: [number, number][] = []
    for (let walker = a.side; walker !== b.side; walker = (walker + 1) % 4) between.push(corners[walker])
    const outline: [number, number][] = [hole[index], hole[next], b.point, ...between.reverse(), a.point]
    for (let k = 1; k + 1 < outline.length; k++) polygons.push([outline[0], outline[k], outline[k + 1]])
  }
  return polygons
}

export interface ModelTheatre {
  root: SceneObject
  curtains: Curtain[]
  metrics: StageMetrics
  /** Size of the facade in centimetres once scaled, used to size the wall patch. */
  width: number
  height: number
}

/**
 * Builds the theatre_toone model flush in the wall: its facade is on the wall plane and the stage
 * goes back into the wall. An invisible wall occluder with a hole the size of the facade hides
 * everything that is behind the wall plane, so the room wall seems to be cut open.
 */
export function buildModelTheatre(
  parent: SceneObject, prefab: ObjectPrefab, apertureMaterial: Material, material: Material,
  maxWidth: number, maxHeight: number,
): ModelTheatre {
  const s = Math.min(maxWidth / MODEL.width, maxHeight / MODEL.height)
  const root = child(parent, "Toone Model Theatre")

  const model = prefab.instantiate(root)
  model.name = "Toone Model"
  model.layer = root.layer
  const transform = model.getTransform()
  transform.setLocalScale(new vec3(100 * s, 100 * s, 100 * s))
  transform.setLocalPosition(new vec3(0, -MODEL.centerY * s, -MODEL.frontZ * s))

  // Occluder: a big plane just in front of the facade with a hole that follows the facade silhouette,
  // including the angled roof (corner points in model cm; the roof rises from the shoulders to the top).
  const hole: [number, number][] = [
    [-102, -1], [102, -1], [102, 123], [52, 162], [32, 175.5], [-32, 175.5], [-52, 162], [-102, 123],
  ].map(([x, y]) => [x * s, (y - MODEL.centerY) * s] as [number, number])
  const reach = 700
  const z = 0.4
  const mask = new Primitives()
  for (const polygon of ringAround(hole, reach)) {
    const points = polygon.map(([x, y]) => point(x, y, z))
    mask.frontPolygon(points, MASK)
    mask.frontPolygon(points.slice().reverse(), MASK) // both faces, so culling never matters
  }
  const occluder = child(root, "Toone Wall Occluder")
  const visual = occluder.createComponent("Component.RenderMeshVisual")
  visual.mainMaterial = apertureMaterial
  visual.renderOrder = -10
  mask.render(visual)

  // One draw call for everything that never moves.
  mergeStaticParts(model, ["Facade", "Mur_arriere", "Mur_D", "Mur_G", "Plancher", "Socle", "Toile_de_fond", "Toit"])

  // The model's own (stretchy) curtain meshes and tie-back ropes are hidden; the soft cloth curtains from the
  // previous theatre hang in the opening instead. They only recompute while they are moving.
  for (const name of ["Rideau_G", "Rideau_D", "Embrasses"]) {
    const part = find(model, name)
    if (part) part.enabled = false
  }
  const openingHalf = MODEL.stageHalfWidth * s + 2 * s
  const bottom = (MODEL.floorY + 1 - MODEL.centerY) * s
  const top = (140 - MODEL.centerY) * s
  const railZ = (44 - MODEL.frontZ) * s
  const curtains: Curtain[] = [-1, 1].map((side) => new CurtainPanel(
    root, material, side, openingHalf, bottom, top, railZ, 0.8,
  ))

  return {
    root,
    curtains,
    width: MODEL.width * s,
    height: MODEL.height * s,
    metrics: {
      width: 2 * MODEL.stageHalfWidth * s,
      floor: (MODEL.floorY - MODEL.centerY) * s,
      ceiling: (MODEL.ceilingY - MODEL.centerY) * s,
      z: (MODEL.stageZ - MODEL.frontZ) * s,
    },
  }
}
