import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {addContentToElement} from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory"
import {IMAGE_MATERIAL_ASSET} from "UIKit.lspkg/Scripts/Utility/Assets"
import {applyLabelFont, styleButton} from "./ButtonStyle"
import {TheatrePuppetState} from "../../Marionnette/Scripts/RightHandPuppetStrings"
import {Primitives} from "../../Scripts/SpatialMesh"
import {point} from "../../Scripts/SurfaceValidator"

/**
 * ALL the on-screen UI of the dodge games lives in this file: the start menu, the character
 * selection panel, the score board with the health bar, the in-game "Menu" button and the
 * "Game over / Retry" panel under the theatre.
 *
 * This file knows nothing about the game rules. The game (ObstacleDodgeGame.ts) tells it what to
 * show through the public methods below, and the UI tells the game what the player pressed
 * through `DodgeUiHandlers`. To change how things look or where they sit, only this file needs
 * to change.
 *
 * Layout (theatre space, cm, on the facade plane so the UI is as far from you as the theatre):
 *   left of the theatre   - start menu / character selection panel
 *   right of the theatre  - score board (+ health bar) and the "Menu" button
 *   under the theatre     - game-over panel with Retry / Menu
 */

export type DodgeKind = "OBSTACLES" | "TOMATO"

/** What the player pressed. Implemented by the game. */
export interface DodgeUiHandlers {
  onLearnMode(): void
  onObstacleDodge(): void
  onTomatoDodge(): void
  onExperienceMode(): void
  /** The "Character selection" button opened the character panel (for the presenter's voice). */
  onCharacterSelection?(): void
  /** A puppet tile in the character panel was pressed. The UI refreshes itself afterwards. */
  onChooseCharacter(index: number): void
  onRetry(): void
  /** The small "Menu" button during play, or "Menu" on the game-over panel. */
  onMenu(): void
  /** Any button press (for the click sound). */
  onButtonPress(): void
  /** True while the presenter is speaking: every button ignores presses so voices never cut each other. */
  isBusy?(): boolean
}

/** What the UI needs to know from the outside. */
export interface DodgeUiSetup {
  /** Vertex-colour material used for the wooden boards, the health bar and the selection frames. */
  material: Material
  /** One picture per puppet, same order as the names. Optional. */
  portraits?: Texture[]
  /** Font for the button labels (optional). */
  font?: Font
  getCharacterNames(): string[]
  getCurrentCharacter(): number
}

/** Text size is in points; this turns it into a readable size in centimetres. */
const TEXT_SCALE = 1
/** Room in the character panel (one tile per puppet). */
const MAX_CHARACTERS = 5
const BAR_WIDTH = 24
const BAR_HEIGHT = 2.4
const MENU_TITLE = "PUPPET THEATRE"
const MENU_HINT = "Choose a mode"
const GOLD = new vec4(1, 0.82, 0.3, 1)
const CREAM = new vec4(0.97, 0.92, 0.78, 1)
const INK = new vec4(0.2, 0.085, 0.03, 1)

type Stat = {label: Text; value: Text}

export class DodgeUi {
  private menuRoot: SceneObject
  private charRoot: SceneObject
  private scoreRoot: SceneObject
  private menuButton: SceneObject
  private overRoot: SceneObject
  private menuTitle: Text
  private menuSub: Text
  private charHeader: Text
  private charSub: Text
  private overTitle: Text
  private scoreKey: Text
  private scoreBig: Text
  private scoreRows: Stat[] = []
  private overStats: Stat[] = []
  private overBadge: SceneObject
  private charTiles: SceneObject[] = []
  private charFrames: SceneObject[] = []
  private healthRoot: SceneObject
  private healthFill: SceneObject
  private healthMeshes: RenderMesh[] = []
  private healthMeshIndex = -1

  constructor(private readonly setup: DodgeUiSetup, private readonly handlers: DodgeUiHandlers) {}

  // ------------------------------------------------------------------ public API

  /** Creates all panels (hidden). Call once. */
  build() {
    this.buildMenu()
    this.buildCharacterPanel()
    this.buildScoreBoard()
    this.buildMenuButton()
    this.buildGameOverPanel()
    this.hideAll()
  }

  /** Puts the UI on the theatre: parents the panels to it and positions them around the facade. */
  attach(world: SceneObject, state: TheatrePuppetState) {
    for (const o of [this.menuRoot, this.charRoot, this.scoreRoot, this.menuButton, this.overRoot]) o.setParent(world)
    // Half the facade width: the facade is 210 wide, the stage opening 156 (model proportions).
    const half = (state.stage.width / 2) * (105 / 78)
    const side = half + 17
    const y = (state.stage.floor + state.stage.ceiling) / 2
    this.menuRoot.getTransform().setLocalPosition(new vec3(-side, y, 1.5))
    this.charRoot.getTransform().setLocalPosition(new vec3(-side, y, 1.5))
    this.scoreRoot.getTransform().setLocalPosition(new vec3(side, y + 8, 1.5))
    this.menuButton.getTransform().setLocalPosition(new vec3(side, y - 13, 1.5))
    // Under the theatre: the facade bottom is at -79.4 / 53.2 of the (negative) stage floor height.
    const bottom = (-state.stage.floor / 53.2) * -79.4
    this.overRoot.getTransform().setLocalPosition(new vec3(0, bottom - 16, 1.5))
  }

  /** The start menu (three modes + character selection). */
  showMenu(title = MENU_TITLE, sub = MENU_HINT) {
    this.menuTitle.text = title
    this.menuSub.text = sub
    this.hidePanels()
    this.menuRoot.enabled = true
  }

  /** The character selection panel, in place of the menu. */
  showCharacters() {
    this.refreshCharacters()
    this.hidePanels()
    this.charRoot.enabled = true
  }

  /** A game started: score board + in-game Menu button, health bar only for Tomato Dodge. */
  showPlaying(kind: DodgeKind) {
    this.hidePanels()
    this.menuButton.enabled = true
    this.scoreRoot.enabled = true
    this.setScoreColor(new vec4(1, 1, 1, 1))
    this.healthRoot.enabled = kind === "TOMATO"
    this.setHealth(1)
  }

  /** Experience Mode: only the small Menu button stays visible. */
  showExperience() {
    this.hidePanels()
    this.menuButton.enabled = true
    this.scoreRoot.enabled = false
  }

  /** The "Game over / Retry / Menu" panel under the theatre. The score board stays visible. */
  showGameOver(title: string, sub: string) {
    this.overTitle.text = title
    this.fillGameOverStats(sub)
    this.hidePanels()
    this.scoreRoot.enabled = true
    this.overRoot.enabled = true
  }

  hideAll() {
    this.hidePanels()
    this.scoreRoot.enabled = false
  }

  showScoreBoard() {
    this.scoreRoot.enabled = true
  }

  hideScoreBoard() {
    this.scoreRoot.enabled = false
  }

  /** Text on the score board (use \n for lines). */
  setScoreText(text: string) {
    const lines = text.split("\n")
    const split = (line: string): [string, string] => {
      const i = line.indexOf(" ")
      return i < 0 ? [line, ""] : [line.slice(0, i), line.slice(i + 1).trim()]
    }
    const [key, big] = split(lines[0] ?? "")
    this.scoreKey.text = key
    this.scoreBig.text = big
    for (let i = 0; i < this.scoreRows.length; i++) {
      const [k, v] = split(lines[i + 1] ?? "")
      this.scoreRows[i].label.text = k
      this.scoreRows[i].value.text = v
    }
  }

  /** Colour of the big score number (flashes red when you lose). */
  setScoreColor(color: vec4) {
    this.scoreBig.textFill.color = color
  }

  /** "Score 12   Best 30   Dodged 5   NEW BEST!" -> label/value columns and a gold badge. */
  private fillGameOverStats(sub: string) {
    const parts = sub.split(/\s{2,}/).map((x) => x.trim()).filter((x) => x.length > 0)
    const record = parts.some((x) => /new best/i.test(x))
    const stats = parts.filter((x) => !/new best/i.test(x)).slice(0, this.overStats.length)
    this.overBadge.enabled = record
    for (let i = 0; i < this.overStats.length; i++) {
      const slot = this.overStats[i]
      const on = i < stats.length
      slot.label.getSceneObject().enabled = on
      slot.value.getSceneObject().enabled = on
      if (!on) continue
      const m = stats[i].match(/^(\S+)\s+(.*)$/)
      slot.label.text = (m ? m[1] : stats[i]).toUpperCase()
      slot.value.text = m ? m[2] : ""
      const x = (i - (stats.length - 1) / 2) * 17
      slot.label.getSceneObject().getTransform().setLocalPosition(new vec3(x, 4.6, 0))
      slot.value.getSceneObject().getTransform().setLocalPosition(new vec3(x, 1.4, 0))
    }
  }

  /** Health bar fill, 0..1. It turns yellow below 60 % and red below 30 %. */
  setHealth(ratio: number) {
    const r = Math.max(0, Math.min(1, ratio))
    const idx = r > 0.6 ? 0 : r > 0.3 ? 1 : 2
    if (this.healthMeshIndex !== idx) {
      if (!this.healthMeshes[idx]) {
        const prim = new Primitives()
        const colors: [number, number, number, number][] = [[0.2, 0.8, 0.25, 1], [0.95, 0.75, 0.15, 1], [0.9, 0.15, 0.12, 1]]
        prim.box(0, 0, 0, BAR_WIDTH, BAR_HEIGHT, 0.3, colors[idx])
        const holder = global.scene.createSceneObject("DodgeMeshBuilder")
        const visual = holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
        prim.render(visual)
        this.healthMeshes[idx] = visual.mesh
        holder.destroy()
      }
      ;(this.healthFill.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mesh = this.healthMeshes[idx]
      this.healthMeshIndex = idx
    }
    const tr = this.healthFill.getTransform()
    tr.setLocalScale(new vec3(Math.max(0.001, r), 1, 1))
    tr.setLocalPosition(new vec3(-(BAR_WIDTH / 2) * (1 - r), 0, 0.35))
  }

  // ------------------------------------------------------------------ panels

  private hidePanels() {
    this.menuRoot.enabled = false
    this.charRoot.enabled = false
    this.overRoot.enabled = false
    this.menuButton.enabled = false
  }

  private buildMenu() {
    this.menuRoot = global.scene.createSceneObject("DodgeMenu")
    this.makeBoard(this.menuRoot, 30, 68)
    this.menuTitle = this.makeText(this.menuRoot, MENU_TITLE, new vec3(0, 29, 0), 120, GOLD)
    this.menuSub = this.makeText(this.menuRoot, MENU_HINT, new vec3(0, 24, 0), 90, CREAM)
    const wide = new vec3(24, 7, 1)
    this.makeButton(this.menuRoot, "Learn Mode", new vec3(0, 15, 0), wide, () => this.handlers.onLearnMode())
    this.makeButton(this.menuRoot, "Obstacle Dodge", new vec3(0, 5, 0), wide, () => this.handlers.onObstacleDodge())
    this.makeButton(this.menuRoot, "Tomato Dodge", new vec3(0, -5, 0), wide, () => this.handlers.onTomatoDodge())
    this.makeButton(this.menuRoot, "Experience Mode", new vec3(0, -15, 0), wide, () => this.handlers.onExperienceMode())
    this.makeButton(this.menuRoot, "Character selection", new vec3(0, -25, 0), wide, () => {
      this.showCharacters()
      if (this.handlers.onCharacterSelection) this.handlers.onCharacterSelection()
    })
  }

  /** Pictures in a 2-column grid, a gold frame behind the selected one, and a Back button. */
  private buildCharacterPanel() {
    this.charRoot = global.scene.createSceneObject("DodgeCharacters")
    this.makeBoard(this.charRoot, 30, 96)
    this.charHeader = this.makeText(this.charRoot, "CHOOSE PUPPET", new vec3(0, 43, 0), 120, GOLD)
    this.charSub = this.makeText(this.charRoot, "", new vec3(0, 38.5, 0), 90, CREAM)
    const names = this.setup.getCharacterNames()
    const count = Math.min(MAX_CHARACTERS, names.length)
    for (let i = 0; i < MAX_CHARACTERS; i++) {
      const row = Math.floor(i / 2)
      const lone = i === count - 1 && count % 2 === 1 // a lone last tile is centred
      const x = lone ? 0 : i % 2 === 0 ? -7.2 : 7.2
      const y = 25 - row * 22
      const frame = this.makeFrame(this.charRoot, 14.8, 21, new vec3(x, y, 0))
      // The tile is an empty button; the picture and the name sit on top of it.
      const tile = this.makeButton(this.charRoot, "", new vec3(x, y, 0), new vec3(13, 19.4, 1), () => {
        this.handlers.onChooseCharacter(i)
        this.refreshCharacters()
      }, true)
      this.makePicture(this.charRoot, this.setup.portraits ? this.setup.portraits[i] : null, new vec3(x, y + 2.6, 0.3), 9.6)
      // The name sits on the wooden tile: dark ink, drawn above the sign.
      const name = this.makeText(this.charRoot, names[i] ?? "", new vec3(x, y - 6.8, 0.8), 80)
      name.textFill.color = new vec4(0.2, 0.085, 0.03, 1)
      name.renderOrder = 10
      if (this.setup.font) name.font = this.setup.font
      this.charTiles.push(tile)
      this.charFrames.push(frame)
      tile.enabled = i < names.length
      frame.enabled = false
    }
    this.makeButton(this.charRoot, "Back", new vec3(0, -41, 0), new vec3(24, 6, 1), () => this.showMenu(), true)
  }

  private refreshCharacters() {
    const names = this.setup.getCharacterNames()
    const current = this.setup.getCurrentCharacter()
    this.charHeader.text = "CHOOSE PUPPET"
    this.charSub.text = "Playing: " + names[current]
    for (let i = 0; i < this.charTiles.length; i++) {
      this.charTiles[i].enabled = i < names.length
      this.charFrames[i].enabled = i === current
    }
  }

  /** Score board on the right of the theatre, with the health bar (Tomato Dodge only). */
  private buildScoreBoard() {
    this.scoreRoot = global.scene.createSceneObject("DodgeScore")
    this.makeBoard(this.scoreRoot, 30, 26)
    this.scoreKey = this.makeText(this.scoreRoot, "SCORE", new vec3(0, 10, 0), 72, GOLD)
    this.scoreBig = this.makeText(this.scoreRoot, "0", new vec3(0, 5.4, 0), 210, CREAM)
    this.makeRule(this.scoreRoot, 0, 1.3, 24)
    for (let i = 0; i < 2; i++) {
      const y = -2 - i * 3.6
      const label = this.makeText(this.scoreRoot, "", new vec3(-7.5, y, 0), 68, GOLD)
      const value = this.makeText(this.scoreRoot, "", new vec3(6.5, y, 0), 88, CREAM)
      this.scoreRows.push({label, value})
    }
    this.healthRoot = global.scene.createSceneObject("DodgeHealth")
    this.healthRoot.setParent(this.scoreRoot)
    this.healthRoot.getTransform().setLocalPosition(new vec3(0, -10.4, 0.2))
    const back = global.scene.createSceneObject("HealthBack")
    back.setParent(this.healthRoot)
    const backVisual = back.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    const backPrim = new Primitives()
    backPrim.box(0, 0, 0, BAR_WIDTH + 1.2, BAR_HEIGHT + 1.2, 0.2, [0.85, 0.6, 0.18, 1])
    backPrim.box(0, 0, 0.1, BAR_WIDTH + 0.5, BAR_HEIGHT + 0.5, 0.2, [0.05, 0.02, 0.02, 1])
    backPrim.render(backVisual)
    backVisual.mainMaterial = this.setup.material
    this.healthFill = global.scene.createSceneObject("HealthFill")
    this.healthFill.setParent(this.healthRoot)
    this.healthFill.getTransform().setLocalPosition(new vec3(0, 0, 0.35))
    const fillVisual = this.healthFill.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    fillVisual.mainMaterial = this.setup.material
    this.healthRoot.enabled = false
  }

  private buildMenuButton() {
    this.menuButton = global.scene.createSceneObject("DodgeMenuButton")
    this.makeButton(this.menuButton, "Menu", vec3.zero(), new vec3(18, 6, 1), () => this.handlers.onMenu())
  }

  /** Under the theatre: a clear Retry button. */
  private buildGameOverPanel() {
    this.overRoot = global.scene.createSceneObject("DodgeGameOver")
    this.makeBoard(this.overRoot, 56, 32)
    this.overTitle = this.makeText(this.overRoot, "GAME OVER", new vec3(0, 12, 0), 190, GOLD)
    this.makeRule(this.overRoot, 0, 8.4, 44)
    for (let i = 0; i < 3; i++) {
      const label = this.makeText(this.overRoot, "", new vec3(0, 4.6, 0), 66, GOLD)
      const value = this.makeText(this.overRoot, "", new vec3(0, 1.4, 0), 130, CREAM)
      this.overStats.push({label, value})
    }
    // "NEW BEST!" badge: a gold plaque with dark ink, top right of the panel.
    this.overBadge = global.scene.createSceneObject("NewBestBadge")
    this.overBadge.setParent(this.overRoot)
    this.overBadge.getTransform().setLocalPosition(new vec3(0, 16.4, 0))
    const badgeVisual = this.overBadge.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    const badge = new Primitives()
    badge.box(0, 0, -0.3, 14.4, 4.6, 0.3, [0.5, 0.28, 0.1, 1])
    badge.box(0, 0, -0.05, 13.4, 3.6, 0.3, [0.98, 0.78, 0.3, 1])
    badge.render(badgeVisual)
    badgeVisual.mainMaterial = this.setup.material
    this.makeText(this.overBadge, "NEW BEST!", new vec3(0, 0, 0.3), 72, INK)
    this.overBadge.enabled = false
    this.makeButton(this.overRoot, "Retry", new vec3(-13, -9.5, 0), new vec3(24, 8, 1), () => this.handlers.onRetry())
    this.makeButton(this.overRoot, "Menu", new vec3(13, -9.5, 0), new vec3(24, 8, 1), () => this.handlers.onMenu())
  }

  // ------------------------------------------------------------------ building blocks

  /**
   * A carved board: gold bevelled border with chamfered corners, a dark wood face, a thin gold inner line and
   * gold corner studs. Layers are flat and 0.3 cm apart (stacked back to front) so they never z-fight.
   */
  private makeBoard(parent: SceneObject, w: number, h: number) {
    const obj = global.scene.createSceneObject("Board")
    obj.setParent(parent)
    const visual = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    const prim = new Primitives()
    const hw = w / 2, hh = h / 2
    const oct = (m: number, z: number) => {
      const x = hw + m, y = hh + m, c = 2.2 + m * 0.5
      return [point(-x + c, -y, z), point(x - c, -y, z), point(x, -y + c, z), point(x, y - c, z), point(x - c, y, z), point(-x + c, y, z), point(-x, y - c, z), point(-x, -y + c, z)]
    }
    prim.frontPolygon(oct(1.2, -1.5), [0.45, 0.26, 0.08, 1])
    prim.frontPolygon(oct(0.85, -1.2), [0.85, 0.6, 0.18, 1])
    prim.frontPolygon(oct(0.4, -0.9), [1, 0.84, 0.45, 1])
    prim.frontPolygon(oct(0, -0.6), [0.2, 0.1, 0.05, 1])
    // Inner gold line
    const outer = oct(-0.9, -0.3), inner = oct(-1.15, -0.3)
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8
      prim.frontPolygon([outer[i], outer[j], inner[j], inner[i]], [0.85, 0.6, 0.18, 1])
    }
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = sx * (hw - 2.2), y = sy * (hh - 2.2)
      prim.frontPolygon([point(x - 0.9, y, -0.3), point(x, y - 0.9, -0.3), point(x + 0.9, y, -0.3), point(x, y + 0.9, -0.3)], [1, 0.84, 0.45, 1])
    }
    prim.render(visual)
    visual.mainMaterial = this.setup.material
  }

  /** A thin gold divider line. */
  private makeRule(parent: SceneObject, x: number, y: number, width: number) {
    const obj = global.scene.createSceneObject("Rule")
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(new vec3(x, y, -0.2))
    const visual = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    const prim = new Primitives()
    prim.box(0, 0, 0, width, 0.22, 0.1, [0.85, 0.6, 0.18, 1])
    prim.box(0, 0, 0.1, 1.2, 0.7, 0.1, [1, 0.84, 0.45, 1])
    prim.render(visual)
    visual.mainMaterial = this.setup.material
  }

  private makeText(parent: SceneObject, text: string, pos: vec3, size: number, color: vec4 = CREAM, align = HorizontalAlignment.Center): Text {
    const obj = global.scene.createSceneObject("DodgeText")
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(pos)
    obj.getTransform().setLocalScale(new vec3(TEXT_SCALE, TEXT_SCALE, TEXT_SCALE))
    const t = obj.createComponent("Component.Text") as Text
    t.size = size
    t.horizontalAlignment = align
    t.verticalAlignment = VerticalAlignment.Center
    t.text = text
    t.textFill.color = color
    if (this.setup.font) t.font = this.setup.font
    return t
  }

  /** A square picture in a panel (world-space UIKit image material). */
  private makePicture(parent: SceneObject, texture: Texture | null, pos: vec3, size: number) {
    if (!texture) return
    const obj = global.scene.createSceneObject("CharacterPicture")
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(pos)
    obj.getTransform().setLocalScale(new vec3(size, size, 1))
    const image = obj.createComponent("Component.Image") as Image
    image.mainMaterial = IMAGE_MATERIAL_ASSET.clone()
    image.mainPass.baseTex = texture
    image.stretchMode = StretchMode.Stretch
    image.renderOrder = 20
  }

  /** Gold frame that lights up behind the selected character. */
  private makeFrame(parent: SceneObject, w: number, h: number, pos: vec3): SceneObject {
    const obj = global.scene.createSceneObject("SelectionFrame")
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(new vec3(pos.x, pos.y, -0.1))
    const visual = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    const prim = new Primitives()
    prim.box(0, 0, 0, w, h, 0.1, [1, 0.8, 0.2, 1])
    prim.render(visual)
    visual.mainMaterial = this.setup.material
    return obj
  }

  /** A UIKit button. `size` is in cm. Every press also reports `onButtonPress` (click sound). */
  private makeButton(parent: SceneObject, label: string, pos: vec3, size: vec3, onPress: () => void, alwaysActive = false): SceneObject {
    const obj = global.scene.createSceneObject("DodgeButton_" + label)
    obj.setParent(parent)
    obj.getTransform().setLocalPosition(pos)
    const button = obj.createComponent(Button.getTypeName()) as Button
    ;(button as any)._size = size
    const content = addContentToElement(obj, {text: label, textSize: 84})
    applyLabelFont(content, this.setup.font)
    button.initialize()
    styleButton(obj, button, content, size, {material: this.setup.material, font: this.setup.font})
    button.onTriggerUp.add(() => {
      // A voice is speaking: wait for it to finish (the character panel buttons are always active).
      if (!alwaysActive && this.handlers.isBusy && this.handlers.isBusy()) return
      this.handlers.onButtonPress()
      onPress()
    })
    return obj
  }
}
