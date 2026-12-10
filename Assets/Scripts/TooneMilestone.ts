import { IK } from "InteractionKit.lspkg/IK"
import {
  Interactor, InteractorInputType, InteractorTriggerType,
} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import { hitRoomMesh, hitWallRectangle, MockWall, Ray, SurfaceDetector } from "./SurfaceDetector"
import { feedback, SpatialVisuals } from "./SpatialVisuals"
import {
  add, cross, dot, evaluateSample, fitRoomWall, footprint, length, Point3, point, rejectCandidate, Rejection,
  sameCandidate, Sample, scale, subtract, summarizeSamples, SurfaceHit, SurfaceSettings, unit,
  roomMeshSettings,
  ValidationResult, WallFrame, wallFrame,
} from "./SurfaceValidator"

type State = "SEARCHING" | "ANALYZING" | "INSUFFICIENT_DATA" | "INVALID_SURFACE" | "VALID_SURFACE" | "CONFIRMED"
type ExperiencePhase =
  "INITIALIZATION" | "INTRODUCTION" | "SURFACE_SEARCH" | "SURFACE_VALIDATION" |
  "PLACEMENT_CONFIRMATION" | "THEATRE_REVEAL" | "PERFORMANCE" | "THEATRE_CLOSING" |
  "EXPERIENCE_END" | "TRACKING_RECOVERY" | "ERROR"

const ENDING_SECONDS = 20

interface Scan {
  frame: WallFrame
  points: Point3[]
  samples: Sample[]
  hits: (SurfaceHit | null)[]
  fittedFrame: WallFrame | null
  startedAt: number
  result: ValidationResult | null
  evaluatedAt: number
}

const messages: Record<State, string> = {
  SEARCHING: "Look at a wall\nA little Brussels theatre is hiding here",
  ANALYZING: "Hold your gaze\nChecking room for the theatre",
  INSUFFICIENT_DATA: "Look around slowly\nExplore a clear part of the wall",
  INVALID_SURFACE: "Try another spot\nLook at a bigger, flatter wall",
  VALID_SURFACE: "Pinch to place\nPinch thumb and index finger to open the theater",
  CONFIRMED: "",
}

@component
export class TooneMilestone extends BaseScriptComponent {
  @input theatreWidth: number = 80
  @input theatreHeight: number = 60
  @input theatreDepth: number = 40
  @input
  @hint("Duration of the frame reveal and curtain opening, in seconds.")
  revealDuration: number = 10
  @input maximumInclination: number = 15
  @input minimumDistance: number = 100
  @input maximumDistance: number = 300
  @input samplingResolution: number = 5
  @input planarityDeviation: number = 3
  @input
  @hint("Desktop room mesh only. Maximum sample deviation from the fitted wall in centimetres.")
  previewMeshDeviation: number = 6
  @input minimumValidRatio: number = 0.9
  @input stabilityDuration: number = 1

  @input
  @hint("0 = recessed, 1 = semi-recessed, 2 = wall-mounted")
  presentation: number = 0

  @input
  @hint("Experimental World Query classifications. Geometry is used by default.")
  useSemanticClassification: boolean = false

  @input diagnostics: boolean = false

  @input showSurfaceDebug: boolean = false

  @input
  @hint("Development fixture only. Leave off to use the walls of the Interactive Preview room.")
  simulateWallInEditor: boolean = false

  @input tracking: DeviceTracking
  @input material: Material
  @input
  @allowUndefined
  @hint("Not used any more: the theatre has no storyline or sound.")
  performanceAudio: AudioTrackAsset
  @input
  @hint("Optional: the theatre_toone model prefab. Leave empty to use the original procedural theatre.")
  @allowUndefined
  theatreModel: ObjectPrefab

  @input
  @hint("Use the theatre_toone model above instead of the original procedural theatre. Off = original theatre.")
  useTheatreModel: boolean = false

  private settings: SurfaceSettings
  private previewSettings: SurfaceSettings
  private visuals: SpatialVisuals
  private detector: SurfaceDetector
  private camera: Transform
  private previewCamera: Camera
  private state: State = "SEARCHING"
  private phase: ExperiencePhase = "INITIALIZATION"
  private phaseBeforeTrackingLoss: ExperiencePhase = "SURFACE_SEARCH"
  private closingElapsed = 0
  private experienceStartedAt = 0
  private placementStartedAt = 0
  private tracked = true
  private failed = false
  private desktopPreview = false
  private simulated = false
  private mockWall: MockWall | null = null
  private previewPointer: vec2 | null = null
  private lastPreviewClick = -Infinity
  private hand: Interactor | null = null
  private scan: Scan | null = null
  private candidate: WallFrame | null = null
  private rejection: Rejection | undefined
  private lastCenter = -Infinity
  private nextCenter = 0
  private nextSample = 0
  private lastTick = 0
  private introUntil = 0
  private facadeAttached = false
  private facadeReady = false
  private facadeHit: { hit: SurfaceHit | null; time: number } | null = null
  private lockedFacadeFrame: WallFrame | null = null

  registerFacadeDiscovery(): void { this.facadeAttached = true }
  getFacadeObservation() { return this.facadeHit }
  /** The displayed rectangle is the sole placement source for decorative discovery. */
  getFacadeRectangle(): {frame: WallFrame; width: number; height: number} | null {
    if (!this.visuals || !this.visuals.preview.enabled || !this.settings) return null
    const transform = this.visuals.preview.getTransform()
    const rotation = transform.getWorldRotation()
    const size = transform.getWorldScale()
    return {
      frame: {
        center: transform.getWorldPosition(),
        normal: rotation.multiplyVec3(new vec3(0,0,1)),
        right: rotation.multiplyVec3(new vec3(1,0,0)),
        up: rotation.multiplyVec3(new vec3(0,1,0)),
      },
      width: this.settings.width * Math.abs(size.x),
      height: this.settings.height * Math.abs(size.y),
    }
  }
  getFacadeSession(): number { return this.experienceStartedAt }
  getFacadeReservation(): WallFrame | null { return this.lockedFacadeFrame }
  reportFacadeBreakthroughComplete(): void {
    if (!this.lockedFacadeFrame || this.facadeReady) return
    this.facadeReady = true
    if (this.state === "CONFIRMED" && (this.tracked || this.simulated)) {
      this.visuals.theatre.enabled = true
      this.visuals.preview.enabled = false
    }
  }

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => this.start())
    this.createEvent("LateUpdateEvent").bind(() => this.tick())
    this.createEvent("TouchStartEvent").bind((event) => this.onPreviewClick(event.getTouchPosition()))
    this.createEvent("TapEvent").bind((event) => this.onPreviewClick(event.getTapPosition()))
    this.createEvent("KeyPressEvent").bind((event) => {
      if (!this.desktopPreview || event.key !== Keys.F) return
      if (!this.restartExperience()) this.confirm()
    })
    this.createEvent("OnDestroyEvent").bind(() => {
      this.detector?.stop()
      this.visuals?.destroy()
    })
  }

  private start(): void {
    if (!this.tracking || !this.material) {
      this.phase = "ERROR"
      print("[Toone] Missing DeviceTracking or material Inspector input.")
      return
    }

    const near = Math.max(1, this.minimumDistance)
    this.settings = {
      width: Math.max(10, this.theatreWidth),
      height: Math.max(10, this.theatreHeight),
      maxInclination: Math.min(45, Math.max(0, this.maximumInclination)),
      minDistance: near,
      maxDistance: Math.max(near + 1, this.maximumDistance),
      resolution: Math.max(2, Math.min(9, Math.round(this.samplingResolution))),
      maxDeviation: Math.max(0.1, this.planarityDeviation),
      minimumRatio: Math.max(0.5, Math.min(1, this.minimumValidRatio)),
      stabilitySeconds: Math.max(0, this.stabilityDuration),
    }
    this.previewSettings = roomMeshSettings(this.settings, this.previewMeshDeviation)
    const cameraObject = this.tracking.getSceneObject()
    this.camera = cameraObject.getTransform()
    this.previewCamera = cameraObject.getComponent("Component.Camera")
    this.desktopPreview = global.deviceInfoSystem.isEditor() || global.deviceInfoSystem.isDesktop()
    if (this.desktopPreview) this.tracking.worldOptions.enableWorldMeshesTracking = true
    this.visuals = new SpatialVisuals(
      this.sceneObject, cameraObject, this.material,
      this.settings.width, this.settings.height, Math.max(2, this.theatreDepth),
      Math.max(0.5, this.revealDuration),
      this.performanceAudio, this.useTheatreModel ? this.theatreModel ?? null : null,
    )
    this.setPresentation(this.presentation)
    this.detector = new SurfaceDetector(this.useSemanticClassification)
    this.experienceStartedAt = getTime()
    this.phase = this.desktopPreview ? "SURFACE_SEARCH" : "INTRODUCTION"
    this.introUntil = this.desktopPreview ? 0 : this.experienceStartedAt + 8
    this.tracking.trackingStatus.onChange.add((tracked) => this.onTrackingChanged(tracked))
    if (this.simulateWallInEditor && this.desktopPreview) this.setSimulationForTest(true)
    else this.startQueries()
    print("[Toone] Milestone 0 ready. Source: " + this.sourceName())
  }

  private startQueries(): void {
    if (this.desktopPreview || this.simulated || !this.tracked) return
    try {
      this.detector.start()
      this.failed = false
    } catch (error) {
      this.detector.stop()
      this.failed = true
      this.phase = "ERROR"
      print("[Toone] Spatial source unavailable: " + error)
    }
  }

  private sourceName(): string {
    return this.simulated ? "MOCK" : this.desktopPreview ? "ROOM_MESH" : "WORLD_QUERY"
  }

  setSimulationForTest(enabled: boolean): void {
    if (!this.desktopPreview || !this.visuals || this.state === "CONFIRMED") return
    this.detector.stop()
    this.simulated = enabled
    this.previewPointer = null
    this.failed = false
    this.resetSelection("SEARCHING")
    this.phase = "SURFACE_SEARCH"
    this.introUntil = 0
    if (enabled) {
      const direction = this.camera.back
      const towardWall = unit(point(direction.x, 0, direction.z)) ?? point(0, 0, -1)
      const up = point(0, 1, 0)
      const normal = scale(towardWall, -1)
      this.mockWall = {
        frame: {
          center: add(this.camera.getWorldPosition(), scale(towardWall, 180)),
          normal, right: cross(up, normal), up,
        },
        width: Math.max(360, this.settings.width * 2.5),
        height: Math.max(240, this.settings.height * 2.5),
      }
    } else {
      this.mockWall = null
      this.startQueries()
    }
    this.visuals.showSimulatedWall(this.mockWall)
    print("[Toone] Source switched to " + this.sourceName())
  }

  private onPreviewClick(position: vec2): void {
    const now = getTime()
    if (!this.desktopPreview || !this.visuals || (!this.tracked && !this.simulated) ||
        now - this.lastPreviewClick < 0.22) return
    this.lastPreviewClick = now
    if (this.restartExperience()) return
    if (this.state === "CONFIRMED") { this.confirm(); return }
    if (!this.simulated && !this.tracking.worldOptions.enableWorldMeshesTracking) {
      this.tracking.worldOptions.enableWorldMeshesTracking = true
    }
    if (this.diagnostics && !this.simulated) {
      const ray = this.previewRay(position)
      const screenHit = WorldRaycast.hitTestWorldMesh(position, this.previewCamera)[0]
      const rayHit = hitRoomMesh(ray)
      print("[Toone] Room probe " + JSON.stringify({
        trackingMode: this.tracking.getActualDeviceTrackingMode(),
        supportsMesh: this.tracking.worldTrackingCapabilities.sceneReconstructionSupported,
        meshesEnabled: this.tracking.worldOptions.enableWorldMeshesTracking,
        start: [ray.start.x, ray.start.y, ray.start.z],
        end: [ray.end.x, ray.end.y, ray.end.z],
        screenHit: screenHit ? [screenHit.position.x, screenHit.position.y, screenHit.position.z] : null,
        rayHit: rayHit ? [rayHit.position.x, rayHit.position.y, rayHit.position.z] : null,
      }))
    }
    const scan = this.scan
    if (scan && this.state === "VALID_SURFACE") {
      const inside = hitWallRectangle(this.previewRay(position), {
        frame: scan.fittedFrame ?? scan.frame,
        width: this.settings.width,
        height: this.settings.height,
      })
      if (inside && this.confirm()) return
    }

    if (this.previewPointer && Math.hypot(
      position.x - this.previewPointer.x, position.y - this.previewPointer.y,
    ) < 0.002) return
    this.previewPointer = position
    this.nextCenter = 0
    this.resetSelection("ANALYZING")
  }

  setPresentation(mode: number): void {
    this.visuals?.setPresentation(Math.min(2, Math.max(0, Math.round(mode) || 0)))
  }

  getValidationState(): State {
    return this.state
  }

  getExperiencePhase(): ExperiencePhase {
    return this.phase
  }

  /** Stage measurements of the theatre model (anchor-local cm), or null with the procedural theatre. */
  getStageMetrics() {
    return this.visuals ? this.visuals.stageMetrics : null
  }

  getPlacedObject(): SceneObject | null {
    return this.state === "CONFIRMED" && (!this.facadeAttached || this.facadeReady) ? this.visuals.theatre : null
  }

  confirm(): boolean {
    if ((!this.tracked && !this.simulated) || this.state !== "CONFIRMED" ||
        this.phase !== "PLACEMENT_CONFIRMATION" || (this.facadeAttached && !this.facadeReady)) return false
    this.phase = "THEATRE_REVEAL"
    this.placementStartedAt = getTime()
    this.visuals.showText("")
    return true
  }

  /** Shared query service: placement owns it until locked; discovery owns its idle time thereafter. */
  queryFacadeSurface(ray: Ray, reply: (hit: SurfaceHit | null) => void): boolean {
    if (!this.detector || this.state !== "CONFIRMED" || (!this.tracked && !this.simulated)) return false
    if (this.detector.hasTimedOut(getTime())) { this.detector.stop(); this.startQueries() }
    if (this.detector.isBusy() || this.failed) return false
    this.query(ray, reply)
    return true
  }

  getDiscoverySettings(): SurfaceSettings | null {
    return this.settings ? { ...(this.desktopPreview && !this.simulated ? this.previewSettings : this.settings) } : null
  }

  isDiscoveryTracked(): boolean { return this.tracked || this.simulated }

  private lockValidatedSurface(): boolean {
    const now = getTime()
    if ((!this.tracked && !this.simulated) || this.state !== "VALID_SURFACE" || !this.scan ||
        now - this.lastCenter > 0.45 || now - this.scan.evaluatedAt > this.scanValidity() ||
        this.scan.samples.some((sample) => sample.kind === "obstacle")) return false

    const placement = this.scan.fittedFrame ?? this.scan.frame
    this.lockedFacadeFrame = {
      // Explicit x/y/z copy: object spread drops the fields of native vec3 values.
      center: {x: placement.center.x, y: placement.center.y, z: placement.center.z},
      normal: {x: placement.normal.x, y: placement.normal.y, z: placement.normal.z},
      right: {x: placement.right.x, y: placement.right.y, z: placement.right.z},
      up: {x: placement.up.x, y: placement.up.y, z: placement.up.z},
    }
    // Re-evaluate the surrounding visible tiles after reserving the final strict footprint.
    if (this.facadeAttached) this.facadeReady = false

    this.visuals.place(placement)
    this.visuals.theatre.enabled = !this.facadeAttached
    if (this.facadeAttached) this.visuals.showCandidate(placement, feedback.green, 1)
    this.state = "CONFIRMED"
    this.phase = "PLACEMENT_CONFIRMATION"
    this.placementStartedAt = now
    this.detector.stop()
    this.startQueries()
    this.visuals.showText("")
    print("[Toone] Placement frozen. Source: " + this.sourceName())
    return true
  }

  private onTrackingChanged(tracked: boolean): void {
    this.tracked = tracked
    if (this.diagnostics) print("[Toone] Tracking available: " + tracked)
    if (this.simulated) return
    if (!tracked && this.phase !== "TRACKING_RECOVERY") {
      this.phaseBeforeTrackingLoss = this.phase
      this.phase = "TRACKING_RECOVERY"
    } else if (tracked && this.phase === "TRACKING_RECOVERY") {
      this.phase = this.phaseBeforeTrackingLoss
    }
    if (this.state === "CONFIRMED") {
      if (tracked) this.startQueries()
      else this.detector.stop()
      if (!tracked) this.visuals.setPerformancePaused(true)
      this.visuals.theatre.enabled = tracked && (!this.facadeAttached || this.facadeReady)
      if (tracked) this.visuals.setPerformancePaused(false)
      return
    }
    this.resetSelection("SEARCHING")
    this.visuals.preview.enabled = false
    if (tracked) this.startQueries()
    else this.detector.stop()
  }

  private updateHand(): void {
    const hands = IK.InteractionManager.getTargetingInteractors().filter((interactor) =>
      (interactor.inputType & InteractorInputType.BothHands) !== 0 &&
      interactor.isActive() && interactor.startPoint !== null && interactor.direction !== null,
    )
    if (!this.hand || !hands.includes(this.hand)) this.hand = hands[0] ?? null
  }

  private pinchStarted(): boolean {
    return this.hand !== null && (this.hand.currentTrigger & InteractorTriggerType.Pinch) !== 0 &&
      (this.hand.previousTrigger & InteractorTriggerType.Pinch) === 0
  }

  restartExperience(): boolean {
    if (!this.visuals || (!this.tracked && !this.simulated) ||
        (this.phase !== "EXPERIENCE_END" && this.phase !== "ERROR")) return false

    this.visuals.resetExperience()
    this.facadeReady = false
    this.facadeHit = null
    this.lockedFacadeFrame = null
    this.detector.stop()
    this.hand = null
    this.previewPointer = null
    this.lastCenter = -Infinity
    this.nextCenter = 0
    this.nextSample = 0
    this.closingElapsed = 0
    this.failed = false
    this.resetSelection("SEARCHING")
    this.experienceStartedAt = getTime()
    // A desktop pointer can deliver both touch-start and tap for the same click.
    if (this.desktopPreview) this.lastPreviewClick = this.experienceStartedAt + 0.8
    this.phase = this.desktopPreview ? "SURFACE_SEARCH" : "INTRODUCTION"
    this.introUntil = this.desktopPreview ? 0 : this.experienceStartedAt + 8
    this.startQueries()
    print("[Toone] Experience restarted")
    return true
  }

  private aim(): Ray | null {
    return this.previewRay(this.desktopPreview ? this.previewPointer : null)
  }

  private previewRay(position: vec2 | null): Ray {
    const start = this.camera.getWorldPosition()
    const end = position && this.previewCamera ? this.previewCamera.screenSpaceToWorldSpace(position, 600) :
      add(start, scale(this.camera.back, 600))
    return { start, end }
  }

  private tick(): void {
    if (!this.visuals) return
    const now = getTime()
    const deltaTime = this.lastTick ? now - this.lastTick : 1 / 60
    this.lastTick = now

    if (!this.tracked && !this.simulated) {
      this.visuals.showText("Tracking lost\nLook around slowly")
      return
    }
    if (this.state === "CONFIRMED") {
      this.updatePlacedExperience(deltaTime)
      return
    }
    if (this.failed) {
      this.visuals.showText(this.desktopPreview ? "Scan failed\nClick to try again" :
        "Scan failed\nPinch to try again")
      if (!this.desktopPreview) {
        this.updateHand()
        if (this.pinchStarted()) this.restartExperience()
      }
      return
    }
    if (now < this.introUntil) {
      const introRay = this.aim()
      if (introRay) this.stepQueries(introRay, now)
      this.visuals.showText("A little theatre hides in your walls\nLook slowly around to discover it")
      return
    }
    if (this.phase === "INTRODUCTION") this.phase = "SURFACE_SEARCH"

    if (!this.desktopPreview) this.updateHand()
    const ray = this.aim()
    if (!ray) {
      this.resetSelection("SEARCHING")
    } else {
      if (this.pinchStarted() && this.confirm()) return
      this.stepQueries(ray, now)
    }
    if (this.getValidationState() === "CONFIRMED") return
    this.phase = this.state === "VALID_SURFACE" ? "PLACEMENT_CONFIRMATION" :
      this.state === "ANALYZING" ? "SURFACE_VALIDATION" : "SURFACE_SEARCH"

    const color = this.state === "VALID_SURFACE" ? feedback.green :
      this.state === "INVALID_SURFACE" ? feedback.red :
      this.state === "SEARCHING" ? feedback.neutral : feedback.amber
    const displayedFrame = this.state === "VALID_SURFACE" ? this.scan?.fittedFrame ?? this.candidate : this.candidate
    if (displayedFrame) this.visuals.showCandidate(displayedFrame, color, deltaTime)
    else this.visuals.preview.enabled = false

    const message = !this.desktopPreview && !ray && this.state === "SEARCHING" ? "Raise your hand\nHold it up in front of you and point at a wall" :
      this.desktopPreview && this.state === "SEARCHING" ? "Find a wall\nClick on a wall in the room" :
      this.desktopPreview && this.state === "VALID_SURFACE" ? "Click to place\nClick inside the green frame" :
      this.rejection === "tooNear" ? "Step back\nYou are a bit too close" :
      this.rejection === "tooFar" ? "Move closer\nYou are a bit too far" :
      this.rejection === "orientation" ? "Pick a wall\nThe surface must be vertical" :
      this.rejection === "obstacle" ? "Wall not clear\nPick a spot with nothing in front" : messages[this.state]
    this.visuals.showText(message + (this.simulated ? " (simulation)" : ""))
  }

  private updatePlacedExperience(deltaTime: number): void {
    if (this.phase === "PLACEMENT_CONFIRMATION") {
      if (this.facadeAttached && !this.facadeReady) {
        this.visuals.showText("A theatre behind the scenery\nWatch the cardboard come to life")
        return
      }
      this.visuals.showText(this.desktopPreview ? "Your theatre is here\nLook around to discover Brussels; click to open the curtains" :
        "Your theatre is here\nLook around to discover Brussels; pinch to open the curtains")
      if (!this.desktopPreview) {
        this.updateHand()
        if (this.pinchStarted()) this.confirm()
      }
      return
    }
    this.visuals.showText("")
    if (this.phase === "THEATRE_REVEAL" || this.phase === "PERFORMANCE") {
      this.visuals.updateTheatre(deltaTime)
      if (this.visuals.revealComplete) this.phase = "PERFORMANCE"
      if (this.visuals.performanceComplete) {
        this.phase = "THEATRE_CLOSING"
        this.closingElapsed = 0
        print("[Toone] Curtain closing")
      }
      return
    }
    if (this.phase === "THEATRE_CLOSING") {
      this.closingElapsed = Math.min(ENDING_SECONDS, this.closingElapsed + deltaTime)
      if (this.visuals.closeTheatre(this.closingElapsed)) this.visuals.showEnding(this.desktopPreview, false)
      if (this.closingElapsed >= ENDING_SECONDS) {
        this.phase = "EXPERIENCE_END"
        const now = getTime()
        print("[Toone] Ending ready. Seconds since placement: " + (now - this.placementStartedAt).toFixed(2) +
          ". Seconds since start: " + (now - this.experienceStartedAt).toFixed(2))
      }
      return
    }
    if (this.phase === "EXPERIENCE_END") {
      this.visuals.showEnding(this.desktopPreview, true)
      if (!this.desktopPreview) {
        this.updateHand()
        if (this.pinchStarted()) this.restartExperience()
      }
    }
  }

  private stepQueries(ray: Ray, now: number): void {
    if (this.detector.hasTimedOut(now)) {
      this.detector.stop()
      this.resetSelection("INSUFFICIENT_DATA")
      this.startQueries()
    }
    if (this.detector.isBusy()) return
    if (now >= this.nextCenter) {
      this.nextCenter = now + 0.20
      const pointer = this.previewPointer
      this.query(ray, (hit) => {
        if (this.state === "CONFIRMED" || this.previewPointer !== pointer || !this.aim()) return
        this.facadeHit = {hit, time:getTime()}
        this.observeCenter(hit, getTime())
      })
      return
    }

    const scan = this.scan
    if (!scan || now < this.nextSample) return
    this.nextSample = now + 0.035
    const start = this.camera.getWorldPosition()
    const target = scan.points[scan.samples.length]
    const direction = unit(subtract(target, start))
    if (!direction) {
      this.resetSelection("INSUFFICIENT_DATA")
      return
    }
    const roomMesh = this.desktopPreview && !this.simulated
    const validation = roomMesh ? this.previewSettings : this.settings
    const normalTolerance = roomMesh ? 35 : 20
    this.query({ start, end: add(target, scale(direction, 75)) }, (hit) => {
      if (this.scan !== scan) return
      const sample = evaluateSample(scan.fittedFrame ?? scan.frame, hit, validation, normalTolerance)
      scan.samples.push(sample)
      scan.hits.push(hit)
      if (scan.samples.length === scan.points.length) {
        if (roomMesh) {
          scan.fittedFrame = fitRoomWall(scan.frame, scan.hits, this.settings)
          scan.samples = scan.hits.map((hit) =>
            evaluateSample(scan.fittedFrame ?? scan.frame, hit, validation, normalTolerance),
          )
        }
        scan.result = summarizeSamples(scan.samples, validation)
        scan.evaluatedAt = getTime()
        if (this.diagnostics) print("[Toone] " + JSON.stringify({
          source: this.sourceName(),
          state: scan.result.state, reason: scan.result.reason, normal: (scan.fittedFrame ?? scan.frame).normal,
          distance: length(subtract(start, scan.frame.center)),
          validRatio: scan.result.validRatio, observedRatio: scan.result.observedRatio,
          maxDeviation: scan.result.maxDeviation, confidence: scan.result.confidence,
          samples: scan.samples.map((sample) => [sample.kind, Math.round(sample.deviation * 10) / 10]),
          scanSeconds: scan.evaluatedAt - scan.startedAt,
          classification: this.useSemanticClassification ? "requested" : "off",
        }))
        scan.samples = []
        scan.hits = []
      }
      this.updateVerdict(getTime())
    })
  }

  private query(ray: Ray, reply: (hit: SurfaceHit | null) => void): void {
    if (this.mockWall) {
      reply(hitWallRectangle(ray, this.mockWall))
      return
    }
    if (this.desktopPreview) {
      reply(hitRoomMesh(ray))
      return
    }
    this.detector.query(ray, reply)
  }

  private observeCenter(hit: SurfaceHit | null, now: number): void {
    this.lastCenter = now
    if (!hit) {
      this.resetSelection("INSUFFICIENT_DATA")
      return
    }
    const viewer = this.camera.getWorldPosition()
    const frame = wallFrame(hit, viewer)
    const rejection = rejectCandidate(hit, viewer, this.settings)
    if (rejection) {
      this.resetSelection("INVALID_SURFACE")
      this.candidate = frame
      this.rejection = rejection
      return
    }
    if (!frame) {
      this.resetSelection("INSUFFICIENT_DATA")
      return
    }

    this.candidate = frame
    if (!this.scan || !sameCandidate(this.scan.frame, frame, 7)) {
      this.scan = {
        frame, points: footprint(frame, this.settings), samples: [], hits: [], fittedFrame: null,
        startedAt: now, result: null, evaluatedAt: -Infinity,
      }
    }
    this.updateVerdict(now)
  }

  private scanValidity(): number {
    return Math.max(1.6, this.settings.resolution ** 2 * 0.075)
  }

  private updateVerdict(now: number): void {
    const scan = this.scan
    const result = scan?.result
    this.rejection = undefined
    if (!scan || !result || now - scan.evaluatedAt > this.scanValidity()) {
      this.state = "ANALYZING"
      return
    }
    if (result.state === "VALID_SURFACE" && (now - scan.startedAt < this.settings.stabilitySeconds ||
        scan.samples.some((sample) => sample.kind === "obstacle"))) {
      this.state = "ANALYZING"
      return
    }
    this.state = result.state
    this.rejection = result.reason
    if (this.state === "VALID_SURFACE") this.lockValidatedSurface()
  }

  private resetSelection(state: State): void {
    this.state = state
    this.scan = null
    this.candidate = null
    this.rejection = undefined
  }
}
