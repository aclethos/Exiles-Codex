// Sound previews for the filter editor. Custom sound files are played for real; the game's
// built-in alert sounds (1-16) live inside its packed data files, so they get a stand-in chime.
import { createContext, useContext, useState } from 'react'
import { overlayVolume } from '../uiSound'

/** Audio files found in the filter folder, shared by every rule card. */
export const SoundsCtx = createContext<string[]>([])
export const useSounds = () => useContext(SoundsCtx)

let ctx: AudioContext | null = null
let playing: HTMLAudioElement | null = null
const cache = new Map<string, string>()

// Filter volumes run 0-300; the game treats roughly 100 as normal loudness.
const gainOf = (vol: number) => Math.max(0, Math.min(1, vol / 300)) * overlayVolume()

/** A short two-note chime, pitched by sound number, so different numbers sound different. */
export function playStandIn(n: number, vol: number) {
  ctx ??= new AudioContext()
  const scale = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26]
  const base = 330 * Math.pow(2, (scale[(n - 1) % 16] ?? 0) / 12)
  const t = ctx.currentTime
  const out = ctx.createGain()
  out.gain.value = gainOf(vol) * 0.5
  out.connect(ctx.destination)
  for (const [i, f] of [base, base * 1.5].entries()) {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = i ? 'sine' : 'triangle'
    o.frequency.value = f
    g.gain.setValueAtTime(0, t + i * 0.09)
    g.gain.linearRampToValueAtTime(1, t + i * 0.09 + 0.01)
    g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.45)
    o.connect(g).connect(out)
    o.start(t + i * 0.09)
    o.stop(t + i * 0.09 + 0.5)
  }
}

export async function playFile(name: string, vol: number): Promise<string | null> {
  let url = cache.get(name)
  if (!url) {
    const r = await window.poe.filters.sound(name)
    if (!r.ok) return r.error
    url = r.data
    cache.set(name, url)
  }
  playing?.pause()
  playing = new Audio(url)
  playing.volume = gainOf(vol)
  try {
    await playing.play()
  } catch (e) {
    return `Couldn't play ${name}: ${(e as Error).message}`
  }
  return null
}

/** ▶ button: plays a custom file, or the stand-in for a built-in sound number. */
export function PlayButton({ file, builtIn, vol, disabled }: { file?: string; builtIn?: number; vol: number; disabled?: boolean }) {
  const [err, setErr] = useState<string | null>(null)
  const title = file ? `Play ${file}` : `Play a stand-in for game sound ${builtIn} (the game's own sounds are packed inside its data files, so the real one can't be played here)`
  return (
    <button
      type="button"
      className={`play-btn ${err ? 'bad' : ''}`}
      disabled={disabled}
      title={err ?? title}
      onClick={async (e) => {
        e.stopPropagation()
        if (file) setErr(await playFile(file, vol))
        else if (builtIn) playStandIn(builtIn, vol)
      }}
    >
      ▶
    </button>
  )
}
