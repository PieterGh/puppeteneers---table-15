import {PuppetInput, TheatrePuppetState} from "../../Marionnette/Scripts/RightHandPuppetStrings"
import {DodgeEffects} from "./DodgeEffects"
import {LearnUi} from "./LearnUi"

/**
 * Learn Mode: a puppetry instructor guides the player through five short lessons.
 * Each lesson recognises one movement of the right hand and fills a progress bar; when it is
 * done the instructor praises you and the next lesson starts. The last lesson combines
 * everything in a short theatrical scene.
 *
 * Panel / look: LearnUi.ts. This file: the lessons, how the movements are recognised, what the
 * instructor says.
 */

interface DetectContext {
  dt: number
  state: TheatrePuppetState
  input: PuppetInput
}

/** Recognises one movement. `update` returns progress 0..1 (1 = done). */
interface Detector {
  reset(): void
  update(ctx: DetectContext): number
}

/** Hold the hand raised for `seconds`. */
class RaiseDetector implements Detector {
  private hold = 0
  constructor(private readonly seconds = 2.5) {}
  reset() {
    this.hold = 0
  }
  update(c: DetectContext) {
    const raised = c.input.vertical >= c.state.length * 0.05
    this.hold = Math.max(0, this.hold + (raised ? c.dt : -c.dt * 0.5))
    return this.hold / this.seconds
  }
}

/**
 * Move the thumb (or the pinky) up and down `waves` times. Forgiving on purpose: a small movement starts a
 * wave, and it ends as soon as the finger comes back down a good part of the way (relative to how far it went),
 * so you never have to return exactly to rest.
 */
class WaveDetector implements Detector {
  private high = false
  private peak = 0
  private count = 0
  constructor(private readonly waves = 2) {}
  reset() {
    this.high = false
    this.peak = 0
    this.count = 0
  }
  update(c: DetectContext) {
    const move = Math.max(c.input.thumb, c.input.pinky)
    if (!this.high) {
      if (move > 0.4) {
        this.high = true
        this.peak = move
        this.count++
      }
    } else {
      this.peak = Math.max(this.peak, move)
      if (move < Math.max(0.2, this.peak * 0.7)) this.high = false
    }
    return this.count / this.waves
  }
}

/** Move the puppet across a fraction of the stage width. */
class WalkDetector implements Detector {
  private min = 0
  private max = 0
  private started = false
  constructor(private readonly fraction = 0.25) {}
  reset() {
    this.started = false
  }
  update(c: DetectContext) {
    const x = c.state.top.x
    if (!this.started) {
      this.started = true
      this.min = x
      this.max = x
    }
    this.min = Math.min(this.min, x)
    this.max = Math.max(this.max, x)
    return (this.max - this.min) / (c.state.stage.width * this.fraction)
  }
}

/** Tilt the hand (forward or sideways) and hold it for a moment. */
class BowDetector implements Detector {
  private hold = 0
  constructor(private readonly seconds = 0.5) {}
  reset() {
    this.hold = 0
  }
  update(c: DetectContext) {
    const tilt = Math.max(Math.abs(c.input.pitch), Math.abs(c.input.roll) * 0.9)
    this.hold = Math.max(0, this.hold + (tilt >= 0.2 ? c.dt : -c.dt * 0.5))
    return this.hold / this.seconds
  }
}

/** The finale: four cues in order. */
class PerformanceDetector implements Detector {
  private cue = 0
  private readonly cues: {text: string; detector: Detector}[] = [
    {text: "Act 1: Raise your hand to bring the puppet to life.", detector: new RaiseDetector(0.6)},
    {text: "Act 2: Wave with your thumb or pinky to greet the audience.", detector: new WaveDetector(2)},
    {text: "Act 3: Walk across the stage.", detector: new WalkDetector(0.2)},
    {text: "Act 4: Tilt your hand for the final bow.", detector: new BowDetector(0.4)},
  ]
  /** Called when the cue changes, so the instructor can announce it. */
  onCue: (text: string, first: boolean) => void = () => {}

  reset() {
    this.cue = 0
    for (const c of this.cues) c.detector.reset()
  }

  announce() {
    this.onCue(this.cues[this.cue].text, this.cue === 0)
  }

  update(c: DetectContext) {
    const current = this.cues[this.cue]
    const p = Math.min(1, current.detector.update(c))
    if (p >= 1 && this.cue < this.cues.length - 1) {
      this.cue++
      this.cues[this.cue].detector.reset()
      this.announce()
      return this.cue / this.cues.length
    }
    return (this.cue + p) / this.cues.length
  }
}

interface Lesson {
  title: string
  /** Short name for the checklist. */
  name: string
  intro: string
  done: string
  detector: Detector
}

export interface LearnCallbacks {
  /** A lesson was finished (for a sound). */
  onLessonDone(): void
  /** The whole course was finished (for a sound). */
  onFinished(): void
  /** The course was completed and the celebration is over: leave Learn Mode (back to the menu). */
  onAutoExit(): void
}

const WARNING = new vec4(1, 0.6, 0.35, 1)
/** Seconds the instructor praises you before the next lesson. */
const PRAISE_SECONDS = 2.2
/** Seconds the finished screen stays (Replay / Exit) before Learn Mode closes by itself. */
const FINISH_SECONDS = 5

export class LearnMode {
  private readonly performance = new PerformanceDetector()
  private readonly lessons: Lesson[]
  private index = 0
  private done: boolean[] = []
  private phase: "LESSON" | "PRAISE" | "FINISHED" | "OFF" = "OFF"
  private pause = 0
  private finishTimer = 0
  private currentSpeech = ""
  private waitingForHand = false
  private active = false

  constructor(
    private readonly ui: LearnUi,
    private readonly fx: DodgeEffects,
    private readonly getInput: () => PuppetInput,
    private readonly callbacks: LearnCallbacks
  ) {
    this.lessons = [
      {
        title: "Bring it to life", name: "Bring it to life",
        intro: "Welcome to my little theatre! First, let us bring your puppet to life. Raise your hand and hold it up for a moment to lift the puppet.",
        done: "Look at that, it stands tall!",
        detector: new RaiseDetector(),
      },
      {
        title: "Make it wave", name: "Make it wave",
        intro: "Now let it wave. Move your thumb (or pinky) up and down twice to control an arm.",
        done: "A lovely wave! The audience is charmed.",
        detector: new WaveDetector(),
      },
      {
        title: "Make it walk", name: "Make it walk",
        intro: "Time for a stroll. Move your wrist gently across the stage, left and right.",
        done: "Wonderful, what a graceful walk!",
        detector: new WalkDetector(),
      },
      {
        title: "Take a bow", name: "Take a bow",
        intro: "A true actor always bows. Tilt your hand to make the puppet bow.",
        done: "A beautiful bow. Very polite!",
        detector: new BowDetector(),
      },
      {
        title: "Your first performance", name: "Your first performance",
        intro: "Your first performance! Combine everything in a short scene.",
        done: "Bravo, bravo! The curtain falls to thunderous applause. You are a puppeteer now!",
        detector: this.performance,
      },
    ]
    this.performance.onCue = (text, first) => this.say(first ? "Your first performance! " + text : text)
  }

  /** Starts (or restarts) the course from the first lesson. */
  start() {
    this.active = true
    this.index = 0
    this.done = this.lessons.map(() => false)
    this.ui.show()
    this.beginLesson()
  }

  stop() {
    this.active = false
    this.phase = "OFF"
    this.ui.hide()
  }

  /** Skip button: move on to the next lesson (the lesson is not ticked). */
  skip() {
    if (!this.active || this.phase === "FINISHED") return
    this.nextLesson()
  }

  /** Call every frame while Learn Mode is on. */
  update(dt: number, state: TheatrePuppetState) {
    if (!this.active) return
    if (this.phase === "FINISHED") {
      this.finishTimer -= dt
      if (this.finishTimer <= 0) {
        this.active = false
        this.callbacks.onAutoExit()
      }
      return
    }
    if (this.phase === "PRAISE") {
      this.pause -= dt
      if (this.pause <= 0) this.nextLesson()
      return
    }
    if (this.phase !== "LESSON") return
    const input = this.getInput()
    if (!input || !input.tracked) {
      if (!this.waitingForHand) {
        this.waitingForHand = true
        this.say("I cannot see your right hand. Hold it up in front of you.", WARNING)
      }
      return
    }
    if (this.waitingForHand) {
      this.waitingForHand = false
      this.say(this.lessonSpeech())
    }
    const lesson = this.lessons[this.index]
    const p = Math.max(0, Math.min(1, lesson.detector.update({dt, state, input})))
    this.ui.setProgress(p)
    if (p >= 1) this.finishLesson(state)
  }

  // ------------------------------------------------------------------ lessons

  private beginLesson() {
    const lesson = this.lessons[this.index]
    this.phase = "LESSON"
    this.waitingForHand = false
    lesson.detector.reset()
    this.ui.setStep(this.index, this.lessons.length, lesson.title)
    this.ui.setChecklist(this.lessons.map((l) => l.name), this.done, this.index)
    this.currentSpeech = ""
    this.say(this.lessonSpeech())
    if (lesson.detector === this.performance) this.performance.announce()
  }

  private lessonSpeech(): string {
    return this.lessons[this.index].intro
  }

  private finishLesson(state: TheatrePuppetState) {
    const lesson = this.lessons[this.index]
    this.done[this.index] = true
    this.ui.setChecklist(this.lessons.map((l) => l.name), this.done, -1)
    this.say(lesson.done, new vec4(0.6, 1, 0.65, 1))
    const last = this.index === this.lessons.length - 1
    if (last) {
      this.fx.popup(state, "BRAVO!", "", false, {scale: 2.2, duration: 2.5, rise: 10, shake: 0.5})
      this.fx.burst(state, state.top.x, state.stage.ceiling - 6, false, 1, 34, state.stage.z + 6)
      this.callbacks.onFinished()
      this.phase = "FINISHED"
      this.finishTimer = FINISH_SECONDS
      this.ui.showFinished()
    } else {
      this.fx.popup(state, "Well done!", "", true, {scale: 1.4, duration: 1.6})
      this.callbacks.onLessonDone()
      this.phase = "PRAISE"
      this.pause = PRAISE_SECONDS
    }
  }

  private nextLesson() {
    if (this.index >= this.lessons.length - 1) {
      this.phase = "FINISHED"
      this.finishTimer = FINISH_SECONDS
      this.ui.showFinished()
      return
    }
    this.index++
    this.beginLesson()
  }

  private say(text: string, color?: vec4) {
    if (text === this.currentSpeech && !color) return
    this.currentSpeech = text
    this.ui.setSpeech(text, color)
  }
}
