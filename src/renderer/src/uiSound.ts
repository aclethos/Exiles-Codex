// The game's own interface sounds (decoded from its FMOD UI banks), played on clicks and window opens.
// Which sound plays where is picked in Settings; volume follows the game's master x effects volume.
import type { Settings, SoundSlot } from '../../shared/types'

const urls = import.meta.glob('./assets/game/sounds/*.wav', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
export const SOUNDS = Object.keys(urls)
  .map((k) => k.split('/').pop()!.replace('.wav', ''))
  .sort()

type Slot = SoundSlot
let settings: Pick<Settings, 'uiSounds' | 'soundVolume' | 'soundLevels' | Slot> | null = null
let volume = 1
let ctx: AudioContext | null = null
const buffers = new Map<string, Promise<AudioBuffer | null>>()

function buffer(id: string): Promise<AudioBuffer | null> {
  let b = buffers.get(id)
  if (!b) {
    const url = urls[`./assets/game/sounds/${id}.wav`]
    ctx ??= new AudioContext()
    const c = ctx
    b = url ? fetch(url).then((r) => r.arrayBuffer()).then((a) => c.decodeAudioData(a)).catch(() => null) : Promise.resolve(null)
    buffers.set(id, b)
  }
  return b
}

/** Play a sound by id at a level (0..100, on top of the game's volume and the overall setting). */
export async function playSound(id: string, level = 100, overall = settings?.soundVolume ?? 100): Promise<void> {
  const gainValue = volume * (overall / 100) * (level / 100)
  if (!id || gainValue <= 0) return
  const b = await buffer(id)
  if (!b || !ctx) return
  if (ctx.state === 'suspended') await ctx.resume()
  const src = ctx.createBufferSource()
  const gain = ctx.createGain()
  gain.gain.value = gainValue
  src.buffer = b
  src.connect(gain).connect(ctx.destination)
  src.start()
}

export function play(slot: Slot): void {
  if (settings?.uiSounds) void playSound(settings[slot], settings.soundLevels?.[slot] ?? 100)
}

async function refresh(): Promise<void> {
  const [s, v] = await Promise.all([window.poe.settings.get(), window.poe.ui.soundVolume()])
  if (s.ok) settings = s.data
  if (v.ok) volume = v.data
  // warm the cache so the first click isn't late
  if (settings) for (const k of ['soundOpen', 'soundClose', 'soundTab', 'soundClick', 'soundSettings'] as Slot[]) if (settings[k]) void buffer(settings[k])
}

const CLICKABLE = "button, select, summary, a[href], [role='button'], input[type='checkbox'], input[type='radio']"

/** Clicks anywhere play the click sound (tabs their own); the window's open sound plays once at start. */
export function useUiSounds(opts: { openSound: boolean }): void {
  void refresh().then(() => {
    if (opts.openSound) play('soundOpen')
  })
  window.poe.on('settings:changed', () => void refresh())
  window.poe.on('filters:changed', () => void refresh()) // the game rewrote its config (volume)
  window.poe.on('overlay:shown', () => {
    void refresh()
    play('soundOpen')
  })
  document.addEventListener(
    'click',
    (e) => {
      const el = (e.target as Element | null)?.closest?.(CLICKABLE) as HTMLButtonElement | null
      if (!el || el.disabled || el.closest('[data-silent]')) return
      if (el.classList.contains('close-x') || el.classList.contains('win-close')) play('soundClose')
      else if (el.classList.contains('gear-btn')) play('soundSettings')
      else if (el.classList.contains('tab') || el.classList.contains('tab-caret')) play('soundTab')
      else play('soundClick')
    },
    true
  )
}
