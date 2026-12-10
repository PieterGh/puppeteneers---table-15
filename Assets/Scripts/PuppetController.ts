import type { Gesture, Speaker } from "./PerformanceCues"
import { HangingLeg, thighLength } from "./HangingLeg"
import { manipulate } from "./PuppetMotion"
import { breeches, carvedHead, costume, forearm, stockingsAndShoes, tailoredTorso, upperSleeve } from "./PuppetSculpture"
import { child, Primitives } from "./SpatialMesh"

interface Limb {
  joint: Transform
  second: Transform
}

interface Arm extends Limb {
  wrist: Transform
  wristThread: Transform
  elbowThread: Transform
  side: number
}

interface Leg extends Limb {
  hip: vec3
  suspension: HangingLeg
}

interface Descent {
  height: number
  sway: number
}

export class PuppetController {
  private readonly root: Transform
  private readonly torso: Transform
  private readonly head: Transform
  private readonly headThread: Transform
  private readonly crown: vec3
  private readonly arms: Arm[]
  private readonly legs: Leg[]
  private readonly inside: number

  constructor(
    parent: SceneObject, private readonly material: Material, name: Speaker,
    private readonly x: number, private readonly y: number, private readonly z: number,
    private readonly size: number, private readonly railHeight: number,
  ) {
    const mariette = name === "Mariette"
    this.inside = mariette ? 1 : -1
    const paint = costume(mariette)
    const root = child(parent, name)
    this.root = root.getTransform()
    this.root.setLocalScale(new vec3(size, size, size))

    const body = child(root, name + " Torso")
    this.torso = body.getTransform()
    this.torso.setLocalPosition(new vec3(0, 9.23, 0))
    this.makeMesh(body, (mesh) => tailoredTorso(mesh, paint, mariette))

    const head = child(body, name + " Head")
    this.head = head.getTransform()
    this.head.setLocalPosition(new vec3(0, 10.1, 0.02))
    this.makeMesh(head, (mesh) => carvedHead(mesh, paint, mariette))
    this.crown = mariette ? new vec3(0, 6.91, -.59) : new vec3(0, 6.71, -.24)
    this.headThread = this.makeThread(root, name + " Head Thread")

    this.arms = [-1, 1].map((side) => {
      const designation = name + (side < 0 ? " Left Arm" : " Right Arm")
      const upper = child(body, designation)
      const elbow = child(upper, designation + " Elbow")
      const wrist = child(elbow, designation + " Wrist")
      const joint = upper.getTransform()
      const second = elbow.getTransform()
      joint.setLocalPosition(new vec3(side * 3.63, 7.59, 0.03))
      second.setLocalPosition(new vec3(0, -3.99, 0))
      wrist.getTransform().setLocalPosition(new vec3(0, -4.01, 0.15))
      this.makeMesh(upper, (mesh) => upperSleeve(mesh, paint))
      this.makeMesh(elbow, (mesh) => forearm(mesh, paint, !mariette && side < 0))
      return {
        joint, second, wrist: wrist.getTransform(), side,
        wristThread: this.makeThread(root, designation + " Thread"),
        elbowThread: this.makeThread(root, designation + " Elbow Thread"),
      }
    })

    this.legs = [-1, 1].map((side) => {
      const designation = name + (side < 0 ? " Left Leg" : " Right Leg")
      const leg = child(root, designation)
      const knee = child(leg, designation + " Knee")
      const joint = leg.getTransform()
      const second = knee.getTransform()
      const hip = new vec3(side * 1.56, 9.38, 0)
      joint.setLocalPosition(hip)
      second.setLocalPosition(new vec3(0, -thighLength, 0))
      this.makeMesh(leg, (mesh) => breeches(mesh, paint, mariette))
      this.makeMesh(knee, (mesh) => stockingsAndShoes(mesh, mariette))
      return { joint, second, hip, suspension: new HangingLeg() }
    })
    this.reset()
  }

  private makeMesh(parent: SceneObject, fill: (mesh: Primitives) => void): void {
    const mesh = new Primitives()
    fill(mesh)
    const visual = parent.createComponent("Component.RenderMeshVisual")
    visual.mainMaterial = this.material
    mesh.render(visual)
  }

  private makeThread(parent: SceneObject, name: string): Transform {
    const line = child(parent, name)
    this.makeMesh(line, (mesh) => mesh.box(0, 0.5, 0, .055, 1, .055, [.37, .33, .28, 1]))
    return line.getTransform()
  }

  private setThread(thread: Transform, attachment: vec3, top: vec3): void {
    const span = top.sub(attachment)
    thread.setLocalPosition(attachment)
    thread.setLocalScale(new vec3(1, span.length, 1))
    thread.setLocalRotation(quat.rotationFromTo(vec3.up(), span.normalize()))
  }

  reset(): void {
    for (const leg of this.legs) leg.suspension.reset()
    this.pose(null, 0, 0, false, -1, 0)
  }

  lower(progress: number, height: number, dt: number): void {
    const time = Math.min(1, Math.max(0, progress))
    const fall = time * time * time * (10 + time * (-15 + time * 6))
    const sway = this.inside * Math.sin(Math.PI * time) * Math.sin(2 * Math.PI * time)
    this.pose(null, 0, 0, false, -1, dt, { height: height * (1 - fall), sway })
  }

  pose(
    gesture: Gesture | null, seconds: number, duration: number, speaking: boolean, finale: number, dt: number,
    descent?: Descent,
  ): void {
    const motion = manipulate(gesture, seconds, duration, speaking, this.inside, finale)
    const follow = manipulate(gesture, seconds - .075, duration, speaking, this.inside, finale - .075)
    const sway = descent?.sway ?? 0
    const height = descent?.height ?? 0
    const position = new vec3(this.x + motion.slide + 1.65 * sway, this.y + motion.lift + height, this.z + motion.advance)
    const rotation = quat.fromEulerAngles(0, motion.turn, motion.lean + .19 * sway)
    this.root.setLocalPosition(position)
    this.root.setLocalRotation(rotation)
    this.torso.setLocalRotation(quat.fromEulerAngles(motion.nod, 0, motion.sway * .09))
    this.head.setLocalRotation(quat.fromEulerAngles(-motion.nod * .11, motion.glance, motion.tilt))

    const toRoot = this.root.getInvertedWorldTransform()
    const threadHeight = Math.max(34, this.railHeight - (height + motion.lift) / this.size)
    const crown = toRoot.multiplyPoint(this.head.getWorldTransform().multiplyPoint(this.crown))
    this.setThread(this.headThread, crown, new vec3(0, threadHeight, -.36))
    for (const arm of this.arms) {
      const inner = arm.side === this.inside
      const lift = inner ? motion.reach : motion.outsideReach
      const swing = inner ? motion.armPitch : motion.outsidePitch
      const elbow = inner ? follow.armPitch : follow.outsidePitch
      arm.joint.setLocalRotation(quat.fromEulerAngles(-swing, 0, arm.side * (.13 + lift)))
      arm.second.setLocalRotation(quat.fromEulerAngles(-.20 - elbow * .37, 0, -arm.side * lift * .22))
      const hand = toRoot.multiplyPoint(arm.wrist.getWorldPosition())
      const top = new vec3(arm.side * (2.20 + lift * 2.45), threadHeight, .05)
      this.setThread(arm.wristThread, hand, top)
      this.setThread(arm.elbowThread, toRoot.multiplyPoint(arm.second.getWorldPosition()),
        new vec3(arm.side * (1.38 + lift * 1.6), threadHeight, -.58))
    }

    const rootInStage = position.uniformScale(1 / this.size)
    const toLocal = rotation.invert()
    const rear = quat.fromEulerAngles(0, motion.turn, 0).multiplyVec3(new vec3(0, 0, -1))
    const down = new vec3(0, -1, 0)
    for (const leg of this.legs) {
      const pivot = rootInStage.add(rotation.multiplyVec3(leg.hip))
      leg.suspension.update(pivot, rear, dt, this.size)
      const thigh = quat.rotationFromTo(down, toLocal.multiplyVec3(leg.suspension.thighDirection))
      const shin = thigh.invert().multiplyVec3(toLocal.multiplyVec3(leg.suspension.shinDirection))
      leg.joint.setLocalRotation(thigh)
      leg.second.setLocalRotation(quat.rotationFromTo(down, shin))
    }
  }
}
