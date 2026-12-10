export const thighLength = 4.60
const shinLength = 4.80
const down = () => new vec3(0, -1, 0)

/** Two weighted segments simulated in the stage frame, in unscaled puppet centimeters. */
export class HangingLeg {
  private hip: vec3 | null = null
  private knee = vec3.zero()
  private ankle = vec3.zero()
  private kneeVelocity = vec3.zero()
  private ankleVelocity = vec3.zero()

  reset(): void {
    this.hip = null
  }

  update(hip: vec3, rear: vec3, seconds: number, size: number): void {
    const previousHip = this.hip
    this.hip = hip
    if (!previousHip || seconds <= 0 || seconds > 0.12) {
      this.knee = hip.add(down().uniformScale(thighLength))
      this.ankle = this.knee.add(down().uniformScale(shinLength))
      this.kneeVelocity = vec3.zero()
      this.ankleVelocity = vec3.zero()
      return
    }

    const steps = Math.ceil(seconds * 120)
    const dt = seconds / steps
    const gravityStep = new vec3(0, -980 * dt / size, 0)
    const drag = Math.exp(-3.6 * dt)
    for (let step = 1; step <= steps; step++) {
      const pivot = vec3.lerp(previousHip, hip, step / steps)
      const oldKnee = this.knee
      const oldAnkle = this.ankle
      this.knee = oldKnee.add(this.kneeVelocity.add(gravityStep).uniformScale(dt))
      this.ankle = oldAnkle.add(this.ankleVelocity.add(gravityStep).uniformScale(dt))

      // Share the shin constraint between its endpoints, with more mass at the knee.
      // The final projection keeps the rendered segments exactly attached.
      for (let iteration = 0; iteration < 3; iteration++) {
        this.knee = pivot.add(this.knee.sub(pivot).normalize().uniformScale(thighLength))
        const shin = this.ankle.sub(this.knee)
        const error = shin.sub(shin.normalize().uniformScale(shinLength))
        this.knee = this.knee.add(error.uniformScale(0.35))
        this.ankle = this.ankle.sub(error.uniformScale(0.65))
      }

      const thigh = this.knee.sub(pivot).normalize()
      this.knee = pivot.add(thigh.uniformScale(thighLength))
      const backward = rear.sub(thigh.uniformScale(rear.dot(thigh))).normalize()
      const shin = this.ankle.sub(this.knee)
      const flex = Math.min(1.38, Math.max(0, Math.atan2(shin.dot(backward), shin.dot(thigh))))
      const shinDirection = thigh.uniformScale(Math.cos(flex)).add(backward.uniformScale(Math.sin(flex)))
      this.ankle = this.knee.add(shinDirection.uniformScale(shinLength))
      this.kneeVelocity = this.knee.sub(oldKnee).uniformScale(drag / dt)
      this.ankleVelocity = this.ankle.sub(oldAnkle).uniformScale(drag / dt)
    }
  }

  get thighDirection(): vec3 {
    return this.hip ? this.knee.sub(this.hip).normalize() : down()
  }

  get shinDirection(): vec3 {
    return this.ankle.sub(this.knee).normalize()
  }
}
