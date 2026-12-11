import {TheatrePuppetState} from "../../Marionnette/Scripts/RightHandPuppetStrings"
import {makeBoard, makeBox, makeButton, makePicture, makeText, wrapText} from "./UiBlocks"

/**
 * The on-screen panel of Learn Mode: the puppetry instructor (picture + speech), the current step,
 * a progress bar and a checklist of the five lessons. It sits left of the theatre, where the start
 * menu is. It knows nothing about how the movements are recognised (that is LearnMode.ts); it only
 * shows what it is told and reports button presses through `LearnUiHandlers`.
 */

export interface LearnUiHandlers {
  onSkip(): void
  onExit(): void
  onReplay(): void
  onButtonPress(): void
}

export interface LearnUiSetup {
  material: Material
  /** Font for the button labels (optional). */
  font?: Font
  /** Picture of the instructor (optional). */
  portrait?: Texture
  instructorName: string
}

const PROGRESS_WIDTH = 26
const GOLD = new vec4(1, 0.82, 0.3, 1)
const WHITE = new vec4(1, 1, 1, 1)

export class LearnUi {
  private root: SceneObject
  private stepLabel: Text
  private stepTitle: Text
  private speech: Text
  private checklist: Text
  private fill: SceneObject
  private lessonButtons: SceneObject
  private finishButtons: SceneObject

  constructor(private readonly setup: LearnUiSetup, private readonly handlers: LearnUiHandlers) {}

  /** Creates the panel (hidden). */
  build() {
    const mat = this.setup.material
    this.root = global.scene.createSceneObject("LearnPanel")
    makeBoard(mat, this.root, 34, 76)
    makeText(this.root, "LEARN MODE", new vec3(0, 34, 0), 120)
    if (this.setup.portrait) makePicture(this.root, this.setup.portrait, new vec3(-10, 24, 0.3), 10)
    makeText(this.root, this.setup.instructorName, new vec3(5.5, 26, 0), 90, GOLD)
    makeText(this.root, "Your puppetry instructor", new vec3(5.5, 22.5, 0), 55)
    this.stepLabel = makeText(this.root, "", new vec3(0, 14, 0), 70, GOLD)
    this.stepTitle = makeText(this.root, "", new vec3(0, 10.5, 0), 100)
    this.speech = makeText(this.root, "", new vec3(0, 1.5, 0), 85)
    // Progress bar
    const bar = global.scene.createSceneObject("LearnProgress")
    bar.setParent(this.root)
    bar.getTransform().setLocalPosition(new vec3(0, -9, 0.2))
    makeBox(mat, bar, PROGRESS_WIDTH + 0.8, 2.4, 0.2, [0.05, 0.02, 0.02, 1])
    this.fill = makeBox(mat, bar, PROGRESS_WIDTH, 1.8, 0.3, [0.25, 0.8, 0.3, 1])
    this.fill.getTransform().setLocalPosition(new vec3(0, 0, 0.25))
    this.checklist = makeText(this.root, "", new vec3(0, -20, 0), 72)
    // Buttons: during the lessons / after the last lesson.
    this.lessonButtons = global.scene.createSceneObject("LearnLessonButtons")
    this.lessonButtons.setParent(this.root)
    this.makeButtonIn(this.lessonButtons, "Skip step", new vec3(-8.5, -32, 0), () => this.handlers.onSkip())
    this.makeButtonIn(this.lessonButtons, "Exit", new vec3(8.5, -32, 0), () => this.handlers.onExit())
    this.finishButtons = global.scene.createSceneObject("LearnFinishButtons")
    this.finishButtons.setParent(this.root)
    this.makeButtonIn(this.finishButtons, "Replay", new vec3(-8.5, -32, 0), () => this.handlers.onReplay())
    this.makeButtonIn(this.finishButtons, "Exit", new vec3(8.5, -32, 0), () => this.handlers.onExit())
    this.finishButtons.enabled = false
    this.setProgress(0)
    this.root.enabled = false
  }

  /** Puts the panel next to the theatre (same place as the start menu). */
  attach(world: SceneObject, state: TheatrePuppetState) {
    this.root.setParent(world)
    const half = (state.stage.width / 2) * (105 / 78)
    const side = half + 19
    const y = (state.stage.floor + state.stage.ceiling) / 2
    this.root.getTransform().setLocalPosition(new vec3(-side, y, 1.5))
  }

  show() {
    this.finishButtons.enabled = false
    this.lessonButtons.enabled = true
    this.root.enabled = true
  }

  hide() {
    this.root.enabled = false
  }

  /** "STEP 2 / 5" and the lesson title. */
  setStep(index: number, total: number, title: string) {
    this.stepLabel.text = "STEP " + (index + 1) + " / " + total
    this.stepTitle.text = title
    this.setProgress(0)
  }

  /** What the instructor says (wrapped to fit the panel). */
  setSpeech(text: string, color: vec4 = WHITE) {
    this.speech.text = wrapText(text, 24)
    this.speech.textFill.color = color
  }

  /** 0..1 */
  setProgress(ratio: number) {
    const r = Math.max(0, Math.min(1, ratio))
    const tr = this.fill.getTransform()
    tr.setLocalScale(new vec3(Math.max(0.001, r), 1, 1))
    tr.setLocalPosition(new vec3(-(PROGRESS_WIDTH / 2) * (1 - r), 0, 0.25))
  }

  /** One line per lesson, ticked when done. The current lesson is marked with ">". */
  setChecklist(names: string[], done: boolean[], current: number) {
    this.checklist.text = names
      .map((n, i) => (done[i] ? "[x] " : i === current ? " >  " : "[ ] ") + n)
      .join("\n")
  }

  /** After the last lesson: Replay / Exit. */
  showFinished() {
    this.stepLabel.text = "WELL DONE"
    this.setProgress(1)
    this.lessonButtons.enabled = false
    this.finishButtons.enabled = true
  }

  private makeButtonIn(parent: SceneObject, label: string, pos: vec3, onPress: () => void) {
    makeButton(parent, label, pos, new vec3(15, 6, 1), () => {
      this.handlers.onButtonPress()
      onPress()
    }, {material: this.setup.material, font: this.setup.font})
  }
}
