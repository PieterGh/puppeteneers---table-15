/**
 * Plays the game's sound effects. A few audio voices are shared so quick sounds
 * (dodge + jump + bird) can overlap. A missing track is simply skipped.
 */
export class DodgeSound {
  private voices: AudioComponent[] = []
  private next = 0

  constructor(host: SceneObject, voiceCount = 4) {
    for (let i = 0; i < voiceCount; i++) {
      this.voices.push(host.createComponent("Component.AudioComponent") as AudioComponent)
    }
  }

  play(track: AudioTrackAsset | null | undefined, volume = 1) {
    if (!track || this.voices.length === 0) return
    const voice = this.voices[this.next]
    this.next = (this.next + 1) % this.voices.length
    try {
      voice.audioTrack = track
      voice.volume = volume
      voice.play(1)
    } catch (e) {
      print("[Dodge] sound failed: " + e)
    }
  }
}
