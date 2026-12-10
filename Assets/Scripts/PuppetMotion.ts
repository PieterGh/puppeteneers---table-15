import type { Gesture } from "./PerformanceCues"

export interface Manipulation {
  slide: number
  lift: number
  advance: number
  turn: number
  lean: number
  nod: number
  glance: number
  tilt: number
  reach: number
  armPitch: number
  outsideReach: number
  outsidePitch: number
  sway: number
}

type Pose = Partial<Manipulation>

// Offsets are measured towards the other player. Angles are in radians.
interface Beat {
  at: number
  rise: number
  hold: number
  release: number
  pose: Pose
}

function beat(at: number, rise: number, hold: number, release: number, pose: Pose): Beat {
  return { at, rise, hold, release, pose }
}

const speaking: Record<Gesture, Beat[]> = {
  entrance: [
    beat(.007, .09, .055, .05, { slide: -3.4, lean: -.27, glance: -.20, reach: .86, armPitch: .6, sway: -.85 }),
    beat(.14, .035, .12, .07, { slide: 2.85, lift: .85, advance: 1.8, lean: .19, nod: -.25, reach: 1.33, armPitch: 1.10, outsideReach: .54, sway: .85 }),
    beat(.49, .065, .18, .07, { turn: .39, glance: .31, tilt: -.25, reach: 1.36, armPitch: 1.23, outsideReach: .52 }),
    beat(.77, .035, .11, .07, { lean: -.24, nod: .20, tilt: .32, reach: 1.04, armPitch: .82 }),
  ],
  doubt: [
    beat(.015, .07, .16, .055, { slide: -.9, turn: .58, glance: .28, tilt: .35, nod: .26 }),
    beat(.28, .052, .15, .09, { nod: -.14, turn: -.21, glance: -.28, tilt: -.30, outsideReach: .47, outsidePitch: .50 }),
    beat(.58, .054, .22, .10, { slide: 1.48, turn: .54, lean: .19, tilt: .25, reach: .74, armPitch: .77 }),
  ],
  elbow: [
    beat(.02, .10, .09, .06, { slide: -2.35, advance: 1.3, turn: -.47, nod: .42, glance: -.56, reach: .44, armPitch: .87, sway: -.94 }),
    beat(.27, .045, .12, .07, { slide: 3.2, advance: 2.7, turn: .52, lean: .29, nod: .40, glance: .28, reach: .76, armPitch: 1.12, sway: .93 }),
    beat(.52, .035, .09, .075, { slide: -1.6, lift: 1.14, nod: -.23, lean: -.31, outsideReach: 1.03, outsidePitch: .68, sway: -.83 }),
    beat(.735, .065, .12, .065, { nod: .51, turn: .36, glance: .44, tilt: -.43, reach: 1.08, armPitch: .59, outsideReach: .56, outsidePitch: .90 }),
  ],
  startled: [
    beat(.025, .08, .11, .12, { slide: -3.48, lift: 1.62, advance: -2.2, lean: -.27, nod: -.32, reach: 1.05, armPitch: .88, outsideReach: .91, outsidePitch: .82, sway: -.94 }),
    beat(.40, .055, .22, .13, { slide: 1.16, turn: .73, nod: .19, glance: .47, tilt: -.32, reach: .72, armPitch: .42 }),
  ],
  crooked: [
    beat(.015, .07, .15, .09, { slide: -1.4, turn: -.45, tilt: -.48, outsideReach: .73, outsidePitch: .91 }),
    beat(.26, .06, .13, .08, { slide: 1.98, turn: .50, tilt: .38, reach: .77, armPitch: .85 }),
    beat(.64, .055, .15, .09, { glance: -.33, nod: .22, tilt: -.53, outsideReach: .92, outsidePitch: .34, reach: .86, armPitch: .47 }),
  ],
  hat: [
    beat(.05, .07, .14, .08, { nod: .43, reach: .45, armPitch: .43 }),
    beat(.41, .07, .13, .08, { lift: 1.18, nod: -.36, glance: .23, tilt: .30, outsideReach: .58, outsidePitch: 1.62, sway: -.75 }),
    beat(.68, .06, .12, .08, { turn: -.23, nod: .20, tilt: -.22, outsideReach: .46, outsidePitch: 1.20 }),
  ],
  brag: [
    beat(.025, .055, .12, .08, { lift: .74, nod: -.27, reach: 1.08, armPitch: .92, outsideReach: .93, outsidePitch: .70 }),
    beat(.47, .08, .26, .12, { lean: .25, turn: .49, glance: -.27, tilt: .29, reach: .96, armPitch: .87 }),
  ],
  call: [
    beat(.04, .055, .15, .09, { advance: 2.35, nod: -.23, lean: .15, armPitch: 1.03, reach: .92, sway: .51 }),
    beat(.61, .06, .12, .10, { turn: .30, glance: -.32, outsideReach: .67, outsidePitch: .61 }),
  ],
  offer: [
    beat(.04, .07, .29, .11, { slide: 1.40, nod: .19, lean: .17, reach: .85, armPitch: 1.20 }),
    beat(.63, .055, .15, .10, { nod: -.18, tilt: -.23, reach: .80, armPitch: .93, outsideReach: .54 }),
  ],
  listen: [
    beat(.025, .052, .075, .055, { nod: .28, reach: .52, armPitch: 1.58 }),
    beat(.24, .08, .44, .12, { slide: 1.62, advance: 1.25, turn: .57, tilt: .52, lean: .24, outsideReach: .56, outsidePitch: 1.16 }),
  ],
  ask: [
    beat(.06, .08, .25, .10, { turn: .58, tilt: .29, nod: .18, reach: .88, armPitch: .74 }),
    beat(.51, .07, .17, .11, { turn: -.20, tilt: -.35, outsideReach: .68, outsidePitch: .61 }),
  ],
  knock: [
    beat(.1, .085, .14, .12, { nod: .14, turn: .47, tilt: -.23, reach: .79, armPitch: .94 }),
    beat(.56, .11, .22, .10, { slide: 1.85, advance: 2.3, lean: .20, reach: .66, armPitch: 1.08 }),
  ],
  // Seconds after the audio cue starts. Contact peaks follow the recorded knocks.
  tap: [
    beat(.015, .063, 1.005, .050, { slide: 1.83, turn: .50, advance: 2.45, lean: .20, nod: .15, reach: .61, armPitch: .71 }),
    beat(.055, .065, .032, .10, { reach: .21, armPitch: .65, nod: .11 }),
    beat(.435, .075, .034, .11, { reach: .26, armPitch: .72, nod: .17 }),
    beat(.82, .080, .035, .115, { reach: .30, armPitch: .80, nod: .22 }),
  ],
  step: [
    beat(.045, .07, .09, .085, { slide: -1.55, lean: -.22, sway: -.92, outsideReach: .37 }),
    beat(.24, .055, .09, .08, { slide: 2.15, advance: 2.15, lift: .68, sway: .98, lean: .19, reach: .41, outsideReach: .34 }),
    beat(.43, .06, .08, .09, { slide: 2.72, advance: 2.70, sway: -.9, lean: -.16, reach: .55 }),
    beat(.62, .065, .15, .13, { advance: 1.42, nod: .64, reach: .51, outsideReach: .53, outsidePitch: -.22, armPitch: -.15 }),
  ],
  lights: [
    beat(.015, .09, .17, .10, { nod: -.36, turn: .33, glance: .22, reach: 1.0, armPitch: 1.31 }),
    beat(.37, .08, .29, .18, { tilt: .23, turn: .49, reach: .65, armPitch: 1.04, outsideReach: .75, outsidePitch: .70 }),
  ],
  bow: [
    beat(.32, .09, .13, .11, { advance: 1.28, nod: .72, reach: .51, outsideReach: .53, sway: .31 }),
    beat(.73, .055, .11, .085, { nod: -.18, glance: -.28, reach: .90, armPitch: .88 }),
  ],
}

const listening: Partial<Record<Gesture, Beat[]>> = {
  entrance: [
    beat(.41, .055, .27, .12, { turn: .63, tilt: -.26, nod: .22 }),
    beat(.81, .033, .075, .08, { turn: -.24, glance: -.35, tilt: .32 }),
  ],
  doubt: [
    beat(.62, .055, .18, .11, { turn: .44, tilt: .24, slide: -.80, reach: .52, armPitch: .82 }),
  ],
  elbow: [
    beat(.721, .071, .14, .05, { lean: -.16, glance: -.34, tilt: .31, turn: -.22, outsideReach: .52, outsidePitch: .43 }),
  ],
  listen: [
    beat(.07, .039, .58, .14, { turn: .32, nod: -.13, reach: .47, armPitch: .31 }),
  ],
  tap: [
    beat(.135, .068, .025, .15, { lift: .98, slide: -1.05, lean: -.20, sway: -.75, outsideReach: .80 }),
    beat(.53, .063, .045, .16, { lift: 1.21, slide: -1.82, nod: -.15, sway: .9, outsideReach: .72, reach: .47 }),
    beat(.914, .06, .075, .10, { lift: 1.54, slide: -2.15, lean: -.29, sway: -.98, outsideReach: 1.10, reach: .82 }),
  ],
  startled: [
    beat(.11, .07, .48, .13, { turn: .39, tilt: -.39, nod: .20, lean: .11 }),
  ],
  step: [
    beat(.38, .08, .09, .07, { slide: -1.57, sway: -.84, lean: -.22, outsideReach: .74, outsidePitch: .56 }),
    beat(.59, .055, .12, .13, { advance: 1.31, lift: .69, sway: .97, nod: -.31, outsideReach: .79, reach: .70 }),
  ],
}

function smooth(value: number): number {
  const x = Math.max(0, Math.min(1, value))
  return x * x * (3 - 2 * x)
}

function emphasis(time: number, cue: Beat): number {
  const onset = time - cue.at
  const exit = onset - cue.rise - cue.hold
  return smooth(onset / cue.rise) * (1 - smooth(exit / cue.release))
}

function applyBeat(result: Manipulation, cue: Beat, time: number): void {
  const weight = emphasis(time, cue)
  if (weight <= 0) return
  for (const axis of Object.keys(cue.pose) as (keyof Manipulation)[]) {
    result[axis] += (cue.pose[axis] ?? 0) * weight
  }
}

/** Samples the puppeteer's blocking. Positive horizontal offsets point toward the other character. */
export function manipulate(
  gesture: Gesture | null, seconds: number, duration: number,
  isSpeaking: boolean, inside: number, secondsFromFinale: number,
): Manipulation {
  const motion: Manipulation = {
    slide: 0, lift: 0, advance: 0, turn: .13, lean: 0, nod: 0, glance: 0, tilt: 0,
    reach: 0, armPitch: 0, outsideReach: 0, outsidePitch: 0, sway: 0,
  }
  if (gesture && duration > 0) {
    const score = isSpeaking ? speaking[gesture] : listening[gesture]
    const time = gesture === "tap" ? seconds : seconds / duration
    for (const cue of score ?? []) applyBeat(motion, cue, time)
  }

  // Mariette bows first. Basile catches up late, goes deeper, then bounces back.
  const finalCue = inside > 0
    ? beat(.03, .44, .29, .48, { advance: 1.22, nod: .76, reach: .47, outsideReach: .58, tilt: .09 })
    : beat(.38, .57, .41, .45, { advance: 1.55, nod: .92, reach: .53, outsideReach: .65, tilt: -.17 });
  applyBeat(motion, finalCue, secondsFromFinale)
  if (inside < 0) {
    applyBeat(motion, beat(1.70, .12, .08, .25, { lift: .52, nod: -.27, outsideReach: .41 }), secondsFromFinale)
  }
  motion.slide *= inside
  motion.turn *= inside
  motion.lean *= inside
  motion.glance *= inside
  motion.tilt *= inside
  return motion
}
