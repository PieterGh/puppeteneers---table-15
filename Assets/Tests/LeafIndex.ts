import { scenariosIndex } from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator"
import type { ScenarioMetadata } from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata"
import { ToonePlacementScenario } from "./ToonePlacementScenario"
import { TooneSurfaceValidationScenario } from "./TooneSurfaceValidationScenario"

@component
export class LeafIndex extends BaseScriptComponent {
  @scenariosIndex
  static scenariosIndex: ScenarioMetadata[] = [
    {
      id: "toone-surface-validation",
      typename: TooneSurfaceValidationScenario.getTypeName() as ScenarioMetadata["typename"],
    },
    {
      id: "toone-mock-wall-placement",
      typename: ToonePlacementScenario.getTypeName() as ScenarioMetadata["typename"],
    },
  ]
}
