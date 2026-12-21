// Uses the game's own mouse cursor (the one picked in the game's settings) in every window.
// CSS reads --cur / --cur-hover / --cur-down; see "game cursor" in poe.css.
import type { GameCursor } from '../../shared/types'

const urls = import.meta.glob('./assets/game/cursors/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const cache = new Map<string, string>()

async function image(file: string, px: number): Promise<string | null> {
  const src = urls[`./assets/game/cursors/${file}.png`]
  if (!src) return null
  const dpr = window.devicePixelRatio || 1
  const key = `${file}|${px}|${dpr}`
  const hit = cache.get(key)
  if (hit) return hit
  const img = new Image()
  img.src = src
  await img.decode()
  const n = Math.min(128, Math.round(px * dpr))
  const c = document.createElement('canvas')
  c.width = c.height = n
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, 0, 0, n, n)
  const url = c.toDataURL('image/png')
  const css = dpr === 1 ? `url(${url})` : `-webkit-image-set(url(${url}) ${n / px}x)`
  cache.set(key, css)
  return css
}

let last = ''
async function apply(): Promise<void> {
  const r = await window.poe.ui.cursor()
  if (!r.ok) return
  const c: GameCursor = r.data
  const sig = JSON.stringify(c)
  if (sig === last) return
  last = sig
  const [normal, hover, down] = await Promise.all([image(c.file, c.px), image(`${c.file}_hover`, c.px), image(`${c.file}_click`, c.px)])
  const root = document.documentElement
  if (!normal) {
    root.classList.remove('game-cursor', 'cur-pressed')
    return
  }
  root.style.setProperty('--cur', `${normal} 0 0, default`)
  root.style.setProperty('--cur-hover', `${(c.hover && hover) || normal} 0 0, pointer`)
  root.style.setProperty('--cur-down', `${(c.pressed && down) || normal} 0 0, default`)
  root.classList.add('game-cursor')
  root.classList.toggle('cur-pressed', c.pressed && Boolean(down))
}

/** Apply now, and again whenever the game's config may have changed. */
export function useGameCursor(): void {
  apply()
  // The filter watcher also fires when the game rewrites its config file.
  window.poe.on('filters:changed', () => apply())
  window.poe.on('overlay:shown', () => apply())
}
