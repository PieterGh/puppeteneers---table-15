import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { findSceneObjectByName, sleep } from "Leaf.lspkg/Utils/common/Utils"
import { TooneMilestone } from "../Scripts/TooneMilestone"

const strategies = ["Toone Recessed", "Toone Semi-recessed", "Toone Wall-mounted"]

/** Editor-only integration coverage. The wall source is synthetic. */
@component
export class ToonePlacementScenario extends Scenario {
  async run(): Promise<void> {
    expect(global.deviceInfoSystem.isEditor()).toBe(true)

    const root = findSceneObjectByName("Toone")
    const controller = root?.getComponent(TooneMilestone.getTypeName()) as TooneMilestone | null
    if (!controller) throw new Error("Missing TooneMilestone on Toone")

    controller.setSimulationForTest(true)
    expect(controller.confirm()).toBe(false)

    const deadline = getTime() + 10
    while (controller.getValidationState() !== "VALID_SURFACE" && getTime() < deadline) {
      await sleep(100)
    }
    expect(controller.getValidationState()).toBe("VALID_SURFACE")
    const footprint = findSceneObjectByName("Toone Footprint", root)
    if (!footprint) throw new Error("Missing placement footprint")
    expect(footprint.enabled).toBe(true)
    const solidWall = findSceneObjectByName("Toone Simulated Wall", root)?.getComponent("Component.RenderMeshVisual")
    const opening = findSceneObjectByName("Toone Wall Opening", root)?.getComponent("Component.RenderMeshVisual")
    if (!solidWall || !opening) throw new Error("Missing simulated wall visuals")
    expect(solidWall.enabled).toBe(true)
    expect(opening.enabled).toBe(false)
    expect(controller.confirm()).toBe(true)
    expect(controller.getValidationState()).toBe("CONFIRMED")
    expect(footprint.enabled).toBe(false)

    const theatre = controller.getPlacedObject()
    if (!theatre) throw new Error("Missing theatre after confirmation")
    expect(theatre.name).toBe("Toone Theatre")
    expect(theatre.enabled).toBe(true)
    const curtain = findSceneObjectByName("Toone Left Curtain",
      findSceneObjectByName("Toone Recessed", theatre))
    if (!curtain) throw new Error("Missing recessed left curtain")
    expect(curtain.getTransform().getLocalScale().x).toBeCloseTo(1, 2)
    const performers = findSceneObjectByName("Toone Performers", theatre)
    const mariette = performers && findSceneObjectByName("Mariette", performers)
    const basile = performers && findSceneObjectByName("Basile", performers)
    const dialogue = performers && findSceneObjectByName("Toone Dialogue", performers)
    if (!performers || !mariette || !basile || !dialogue) throw new Error("Missing entrance rig")
    const head = findSceneObjectByName("Mariette Head", mariette)
    const thread = findSceneObjectByName("Mariette Head Thread", mariette)
    const material = head?.getComponent("Component.RenderMeshVisual")?.mainMaterial
    const threadMaterial = thread?.getComponent("Component.RenderMeshVisual")?.mainMaterial
    if (!material || !threadMaterial) throw new Error("Missing performer clip materials")
    expect(performers.enabled).toBe(false)

    const transform = theatre.getTransform()
    const position = transform.getWorldPosition()
    const forward = transform.getWorldRotation().multiplyVec3(vec3.forward())
    expect(Math.abs(forward.y)).toBeCloseTo(0, 3)
    const toViewer = controller.tracking.getTransform().getWorldPosition().sub(position)
    expect(forward.dot(toViewer), "theatre faces viewer").toBeGreaterThan(0)

    for (let mode = 0; mode < strategies.length; mode++) {
      controller.setPresentation(mode)
      await sleep(100)
      expect(solidWall.enabled, "intact wall in mode " + mode).toBe(mode === 2)
      expect(opening.enabled, "cut wall in mode " + mode).toBe(mode !== 2)
      for (let index = 0; index < strategies.length; index++) {
        const strategy = findSceneObjectByName(strategies[index], theatre)
        if (!strategy) throw new Error(`Missing render strategy ${strategies[index]}`)
        expect(strategy.enabled, strategies[index] + " visibility in mode " + mode).toBe(index === mode)
      }
      const active = findSceneObjectByName(strategies[mode], theatre)
      const mesh = active?.getComponent("Component.RenderMeshVisual")?.mesh
      if (!active || !mesh) throw new Error(`Missing render mesh for ${strategies[mode]}`)
      // The mesh bounds include the local origin. Check actual vertices against the wall plane.
      const positions = mesh.getVertexDataForAttribute("position")
      expect(positions.length, strategies[mode] + " vertex data").toBeGreaterThan(0)
      let minimumZ = Infinity
      let maximumZ = -Infinity
      for (let vertex = 2; vertex < positions.length; vertex += 3) {
        minimumZ = Math.min(minimumZ, positions[vertex])
        maximumZ = Math.max(maximumZ, positions[vertex])
      }
      expect(minimumZ > 0, strategies[mode] + " back z=" + minimumZ).toBe(mode === 2)
      expect(maximumZ > 0, strategies[mode] + " front z=" + maximumZ).toBe(mode !== 0)
      expect(transform.getWorldPosition().distance(position)).toBeCloseTo(0, 3)
      expect(transform.getWorldRotation().multiplyVec3(vec3.forward()).distance(forward)).toBeCloseTo(0, 3)

      const world = active.getTransform().getWorldTransform()
      const rail = Math.min(controller.theatreWidth, controller.theatreHeight) * .075
      const halfWidth = controller.theatreWidth / 2 - rail
      const floor = -controller.theatreHeight / 2 + rail
      const ceiling = controller.theatreHeight / 2 - rail * 2.25
      const front = performers.getTransform().getLocalPosition().z
      const back = front - Math.max(2, controller.theatreDepth)
      const centerY = (floor + ceiling) / 2
      const centerZ = (front + back) / 2
      const evaluate = (plane: vec4, x: number, y: number, z: number) => {
        const p = world.multiplyPoint(new vec3(x, y, z))
        return plane.dot(new vec4(p.x, p.y, p.z, 1))
      }
      const pass = material.mainPass
      expect(evaluate(pass.stageX, halfWidth, centerY, centerZ)).toBeCloseTo(1, 2)
      expect(evaluate(pass.stageX, -halfWidth, centerY, centerZ)).toBeCloseTo(-1, 2)
      expect(evaluate(pass.stageY, 0, ceiling + 1, centerZ)).toBeGreaterThan(1)
      expect(evaluate(pass.stageY, 0, floor - 1, centerZ)).toBeLessThan(-1)
      expect(evaluate(pass.stageZ, 0, centerY, front)).toBeCloseTo(1, 2)
      expect(evaluate(pass.stageZ, 0, centerY, back)).toBeCloseTo(-1, 2)
      expect(evaluate(threadMaterial.mainPass.stageY, 0, ceiling, centerZ)).toBeCloseTo(1, 2)
    }

    expect(controller.confirm()).toBe(false)
    expect(transform.getWorldPosition().distance(position)).toBeCloseTo(0, 3)
    controller.setPresentation(0)
    const curtainDeadline = getTime() + controller.revealDuration + 2
    let staggeredDescent = false
    while (curtain.getTransform().getLocalScale().x > 0.221 && getTime() < curtainDeadline) {
      if (performers.enabled && controller.getExperiencePhase() === "THEATRE_REVEAL") {
        expect(dialogue.enabled).toBe(false)
        const heightGap = basile.getTransform().getLocalPosition().y - mariette.getTransform().getLocalPosition().y
        if (heightGap > 2) staggeredDescent = true
      }
      await sleep(50)
    }
    expect(staggeredDescent, "Basile descends after Mariette while the dialogue is hidden").toBe(true)
    expect(curtain.getTransform().getLocalScale().x).toBeCloseTo(0.22, 2)
    expect(basile.getTransform().getLocalPosition().y - mariette.getTransform().getLocalPosition().y)
      .toBeCloseTo(0, 1)
    expect(transform.getWorldPosition().distance(position)).toBeCloseTo(0, 3)
  }
}
