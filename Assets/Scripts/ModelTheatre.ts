import { child, Color, Primitives } from "./SpatialMesh"

const MASK: Color = [0, 0, 0, 0]

/** Measurements of the theatre_toone model, in the model's own centimetres (origin: centre of the floor). */
const MODEL = {
  width: 200,
  height: 174,
  frontZ: 72.8, // front face of the wooden facade
  centerY: 87,
  floorY: 26, // top of the stage floor
  ceilingY: 150, // under the roof
  curtainOuterX: 78.5, // outer edge of each curtain: it stays hooked there while the curtain slides
  curtainWidth: 60,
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

/** A curtain of the model slides along its rail on a soft spring, so it swings a little before it settles. */
class ModelCurtain implements Curtain {
  private readonly transform: Transform
  private position = 1
  private velocity = 0
  private readonly closedScale: number
  private readonly openScale = 0.62

  constructor(object: SceneObject, private readonly side: number) {
    this.transform = object.getTransform()
    this.closedScale = MODEL.curtainOuterX / MODEL.curtainWidth
    this.apply()
  }

  reset(width: number): void {
    this.position = this.target(width)
    this.velocity = 0
    this.apply()
  }

  update(width: number, seconds: number): void {
    const target = this.target(width)
    const step = Math.min(seconds, 1 / 20)
    // Slightly under-damped spring: soft start, a small swing at the end.
    const acceleration = 38 * (target - this.position) - 8.5 * this.velocity
    this.velocity += acceleration * step
    this.position += this.velocity * step
    this.apply()
  }

  private target(width: number): number {
    const open = Math.max(0, Math.min(1, (width - 0.22) / 0.78))
    return this.openScale + (this.closedScale - this.openScale) * open
  }

  private apply(): void {
    // Vertices are in metres in the parent frame; the outer edge stays fixed while the curtain scales.
    const outer = MODEL.curtainOuterX / 100
    this.transform.setLocalScale(new vec3(this.position, 1, 1))
    this.transform.setLocalPosition(new vec3(this.side * outer * (1 - this.position), 0, 0))
  }
}

function find(root: SceneObject, name: string): SceneObject | null {
  if (root.name === name) return root
  for (let index = 0; index < root.getChildrenCount(); index++) {
    const found = find(root.getChild(index), name)
    if (found) return found
  }
  return null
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
  parent: SceneObject, prefab: ObjectPrefab, apertureMaterial: Material, maxWidth: number, maxHeight: number,
): ModelTheatre {
  const s = Math.min(maxWidth / MODEL.width, maxHeight / MODEL.height)
  const root = child(parent, "Toone Model Theatre")

  const model = prefab.instantiate(root)
  model.name = "Toone Model"
  model.layer = root.layer
  const transform = model.getTransform()
  transform.setLocalScale(new vec3(100 * s, 100 * s, 100 * s))
  transform.setLocalPosition(new vec3(0, -MODEL.centerY * s, -MODEL.frontZ * s))

  // Occluder: a big plane just in front of the facade with a hole exactly as big as the facade.
  const holeX = (MODEL.width / 2) * s
  const holeY = (MODEL.height / 2) * s
  const reach = 700
  const z = 0.4
  const mask = new Primitives()
  const skin = 0.1
  mask.box(-(reach + holeX) / 2, 0, z, reach - holeX, 2 * reach, skin, MASK)
  mask.box((reach + holeX) / 2, 0, z, reach - holeX, 2 * reach, skin, MASK)
  mask.box(0, (reach + holeY) / 2, z, 2 * holeX, reach - holeY, skin, MASK)
  mask.box(0, -(reach + holeY) / 2, z, 2 * holeX, reach - holeY, skin, MASK)
  const occluder = child(root, "Toone Wall Occluder")
  const visual = occluder.createComponent("Component.RenderMeshVisual")
  visual.mainMaterial = apertureMaterial
  visual.renderOrder = -10
  mask.render(visual)

  const curtains: Curtain[] = []
  const left = find(model, "Rideau_G")
  const right = find(model, "Rideau_D")
  if (left) curtains.push(new ModelCurtain(left, -1))
  if (right) curtains.push(new ModelCurtain(right, 1))
  if (curtains.length < 2) print("[Toone] theatre_toone: curtain objects not found, curtains will not move.")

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
