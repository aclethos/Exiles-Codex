// Plays the sound of a skill video. The game's video library can only make it quieter, never louder
// than recorded, so it hands over the raw sound and it is played here, where it can be turned up.
import type { VideoSay } from '../../../shared/types'

type Chunk = Extract<VideoSay, { type: 'sound' }>

const LAG = 0.05 // seconds a sound waits, for the frame it belongs to to reach the screen
const DRIFT = 0.12 // further off than this, it is moved back in step with the picture
const TRIM = 0.822 // takes back the gain Chromium's compressor adds by itself with the settings below

export class VideoSound {
  private ctx = new AudioContext()
  private plain = this.ctx.createGain() // up to normal volume: the sound as recorded
  private boost = this.ctx.createGain() // above it: through a limiter, so loud hits don't crackle
  private queued = new Set<AudioBufferSourceNode>()
  private end = 0 // when the last queued sound stops

  constructor() {
    const limiter = new DynamicsCompressorNode(this.ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.12 })
    const trim = new GainNode(this.ctx, { gain: TRIM })
    this.plain.connect(this.ctx.destination)
    this.boost.connect(limiter).connect(trim).connect(this.ctx.destination)
    this.volume(0)
  }

  /** 1 is as recorded; more is louder. */
  volume(v: number): void {
    const t = this.ctx.currentTime
    this.plain.gain.setTargetAtTime(v > 1 ? 0 : v, t, 0.01)
    this.boost.gain.setTargetAtTime(v > 1 ? v : 0, t, 0.01)
  }

  play(c: Chunk): void {
    const frames = c.data.byteLength / 2 / c.channels
    const pcm = new Int16Array(c.data.buffer.slice(c.data.byteOffset, c.data.byteOffset + c.data.byteLength) as ArrayBuffer)
    const buffer = this.ctx.createBuffer(c.channels, frames, c.rate)
    for (let ch = 0; ch < c.channels; ch++) {
      const out = buffer.getChannelData(ch)
      for (let i = 0; i < frames; i++) out[i] = pcm[i * c.channels + ch] / 32768
    }
    const due = this.ctx.currentTime + LAG + c.ahead
    let at = this.end
    if (Math.abs(at - due) > DRIFT) {
      at = Math.max(this.ctx.currentTime, due)
      for (const s of this.queued) s.stop(at)
    }
    const s = new AudioBufferSourceNode(this.ctx, { buffer })
    s.connect(this.plain)
    s.connect(this.boost)
    s.onended = () => this.queued.delete(s)
    this.queued.add(s)
    s.start(at)
    this.end = at + buffer.duration
  }

  pause(on: boolean): void {
    void (on ? this.ctx.suspend() : this.ctx.resume())
  }

  /** Silence now, for another video. */
  clear(): void {
    for (const s of this.queued) s.stop()
    this.queued.clear()
    this.end = 0
    this.pause(false)
  }

  close(): void {
    void this.ctx.close()
  }
}
