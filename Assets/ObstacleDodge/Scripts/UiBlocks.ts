import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {addContentToElement} from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory"
import {IMAGE_MATERIAL_ASSET} from "UIKit.lspkg/Scripts/Utility/Assets"
import {Primitives} from "../../Scripts/SpatialMesh"
import {applyLabelFont, styleButton} from "./ButtonStyle"

/**
 * Small reusable building blocks for world-space panels (wooden board, text, picture, button, bar).
 * Used by LearnUi. All sizes are in cm in the parent's space.
 */

/** A wooden board with a gold border, behind a panel. */
export function makeBoard(material: Material, parent: SceneObject, w: number, h: number): SceneObject {
  const obj = global.scene.createSceneObject("Board")
  obj.setParent(parent)
  const visual = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
  const prim = new Primitives()
  prim.box(0, 0, -0.9, w + 1.6, h + 1.6, 0.6, [0.85, 0.6, 0.18, 1])
  prim.box(0, 0, -0.5, w, h, 0.6, [0.24, 0.12, 0.05, 1])
  prim.render(visual)
  visual.mainMaterial = material
  return obj
}

/** Centered text. `size` is in points (about 0.01 cm per point per character). */
export function makeText(parent: SceneObject, text: string, pos: vec3, size: number, color?: vec4): Text {
  const obj = global.scene.createSceneObject("UiText")
  obj.setParent(parent)
  obj.getTransform().setLocalPosition(pos)
  const t = obj.createComponent("Component.Text") as Text
  t.size = size
  t.horizontalAlignment = HorizontalAlignment.Center
  t.verticalAlignment = VerticalAlignment.Center
  t.text = text
  if (color) t.textFill.color = color
  return t
}

/** A square picture (world-space UIKit image material). */
export function makePicture(parent: SceneObject, texture: Texture, pos: vec3, size: number): SceneObject {
  const obj = global.scene.createSceneObject("UiPicture")
  obj.setParent(parent)
  obj.getTransform().setLocalPosition(pos)
  obj.getTransform().setLocalScale(new vec3(size, size, 1))
  const image = obj.createComponent("Component.Image") as Image
  image.mainMaterial = IMAGE_MATERIAL_ASSET.clone()
  image.mainPass.baseTex = texture
  image.stretchMode = StretchMode.Stretch
  image.renderOrder = 20
  return obj
}

/** A UIKit button. `onPress` is called on release. */
export function makeButton(
  parent: SceneObject, label: string, pos: vec3, size: vec3, onPress: () => void, style?: {material: Material; font?: Font}
): {object: SceneObject; button: Button} {
  const obj = global.scene.createSceneObject("UiButton_" + label)
  obj.setParent(parent)
  obj.getTransform().setLocalPosition(pos)
  const button = obj.createComponent(Button.getTypeName()) as Button
  ;(button as any)._size = size
  const content = addContentToElement(obj, {text: label, textSize: 100})
  if (style) applyLabelFont(content, style.font)
  button.initialize()
  if (style) styleButton(obj, button, content, size, style)
  button.onTriggerUp.add(() => onPress())
  return {object: obj, button}
}

/** A coloured flat box mesh (for bars). */
export function makeBox(material: Material, parent: SceneObject, w: number, h: number, depth: number, color: [number, number, number, number]): SceneObject {
  const obj = global.scene.createSceneObject("UiBox")
  obj.setParent(parent)
  const visual = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
  const prim = new Primitives()
  prim.box(0, 0, 0, w, h, depth, color)
  prim.render(visual)
  visual.mainMaterial = material
  return obj
}

/** Breaks text into lines of at most `max` characters (words are kept whole). */
export function wrapText(text: string, max: number): string {
  const lines: string[] = []
  for (const paragraph of text.split("\n")) {
    let line = ""
    for (const word of paragraph.split(" ")) {
      if (line.length + word.length + (line ? 1 : 0) > max && line) {
        lines.push(line)
        line = word
      } else {
        line = line ? line + " " + word : word
      }
    }
    lines.push(line)
  }
  return lines.join("\n")
}
