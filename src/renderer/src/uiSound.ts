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

// The logbook screens (filters) use the sounds the game gives its own logbook (ExpeditionBook* in its
// SoundEffects table). Presses and releases sound apart, as in game. Each follows the volume of the
// sound in Settings it stands in for, and stays quiet when that one is off.
const BOOK: Record<string, [Slot, string]> = {
  open: ['soundOpen', 'book-open'],
  close: ['soundClose', 'book-close'],
  tabDown: ['soundTab', 'book-tab-down'],
  tabUp: ['soundTab', 'book-tab-up'],
  partDown: ['soundTab', 'book-filter-down'], // releasing one is silent in game too
  clickDown: ['soundClick', 'book-click-down'],
  clickUp: ['soundClick', 'book-click-up'],
  // the skill browser: the Gemcutting window's own
  gemOpen: ['soundOpen', 'gem-open'],
  gemClose: ['soundClose', 'gem-close']
}
function playBook(kind: keyof typeof BOOK): void {
  const [slot, id] = BOOK[kind]
  if (settings?.uiSounds && settings[slot]) void playSound(id, settings.soundLevels?.[slot] ?? 100)
}
/** Which of the book's sounds a control makes, or null outside a book. */
const bookKind = (el: Element): 'tab' | 'part' | 'click' | null =>
  el.classList.contains('win-close') || !el.closest('.book') ? null : el.classList.contains('fx-tab') ? 'tab' : el.classList.contains('fx-part') ? 'part' : 'click'

async function refresh(): Promise<void> {
  const [s, v] = await Promise.all([window.poe.settings.get(), window.poe.ui.soundVolume()])
  if (s.ok) settings = s.data
  if (v.ok) volume = v.data
  // warm the cache so the first click isn't late
  if (settings) for (const k of ['soundOpen', 'soundClose', 'soundTab', 'soundClick', 'soundSettings'] as Slot[]) if (settings[k]) void buffer(settings[k])
}

const CLICKABLE = "button, select, summary, a[href], [role='button'], input[type='checkbox'], input[type='radio']"

/** Clicks anywhere play the click sound (tabs their own); the window's open sound plays once at start. */
export function useUiSounds(opts: { openSound: boolean; book?: boolean; gems?: boolean }): void {
  void refresh().then(() => {
    if (settings?.uiSounds) for (const [, id] of Object.values(BOOK)) void buffer(id)
    if (opts.openSound) opts.book ? playBook('open') : opts.gems ? playBook('gemOpen') : play('soundOpen')
  })
  window.poe.on('settings:changed', () => void refresh())
  window.poe.on('filters:changed', () => void refresh()) // the game rewrote its config (volume)
  if (!opts.openSound) {
    window.poe.on('filters:closed', () => playBook('close'))
    window.poe.on('skills:closed', () => playBook('gemClose'))
  }
  window.poe.on('overlay:shown', () => {
    void refresh()
    play('soundOpen')
  })
  const target = (e: Event) => {
    const el = (e.target as Element | null)?.closest?.(CLICKABLE) as HTMLButtonElement | null
    return el && !el.disabled && !el.closest('[data-silent]') ? el : null
  }
  let pressed: Element | null = null
  document.addEventListener(
    'pointerdown',
    (e) => {
      const el = e.button === 0 ? target(e) : null
      const kind = el && bookKind(el)
      pressed = kind ? el : null
      if (kind) playBook(`${kind}Down`)
    },
    true
  )
  document.addEventListener(
    'click',
    (e) => {
      const el = target(e)
      if (!el) return
      const kind = bookKind(el)
      if (kind) {
        if (pressed !== el) playBook(`${kind}Down`) // a controller or the keyboard: no press before the click
        pressed = null
        if (kind !== 'part') playBook(`${kind}Up`)
      } else if (el.classList.contains('close-x') || el.classList.contains('win-close')) {
        if (!opts.book && !opts.gems) play('soundClose') // those two sound as they close (filters:closed, skills:closed)
      }
      else if (el.classList.contains('gear-btn')) play('soundSettings')
      // the overlay's Filters tab is the book: it opens on the way in and closes on the way out
      else if (el.classList.contains('tab') && !el.classList.contains('active') && el.dataset.tab === 'Filters') playBook('open')
      else if (el.classList.contains('tab') && el.dataset.tab && el.dataset.tab !== 'Filters' && document.querySelector('.bk')) playBook('close')
      else if (el.classList.contains('tab') || el.classList.contains('tab-caret')) play('soundTab')
      else play('soundClick')
    },
    true
  )
}
