// Controller support inside every window (the panel, popups, guide, HUD and both editors).
// The main process reads the controller and sends its state to the window that has focus; this
// turns it into the game's controller feel:
//   left stick / D-pad   move the gold highlight to the next thing you can click
//   A                    click it (hold A on the free cursor to drag)
//   B                    back: close a menu, leave a text box, then close the popup or panel
//   X                    right-click
//   LB / RB              previous / next tab        LT / RT   inner tabs (act tabs, filter sections), else page up / down
//   right stick          scroll (zoom on the passive tree)
//   right stick click    switch to a free cursor (the passive tree starts with it) and back
//   left stick click     the same; with the tree open beside the panel, swaps between them (main process)
//   Menu                 settings
// These are the defaults: the main process turns the player's own buttons (Settings → Keybinds) into
// these before they get here. Clicks, hovers and scrolls are real input sent to this window by the main process, so every
// feature reacts exactly as it does to the mouse.
import { useSyncExternalStore } from 'react'
import { padBinds } from './binds'
import { padPicture } from './components/PadIcon'
import hintL from './assets/game/pad/ls.png'

type Pad = { c: boolean; b: number; lt: number; rt: number; lx: number; ly: number; rx: number; ry: number }
type Dir = 'up' | 'down' | 'left' | 'right'
const NEUTRAL: Pad = { c: false, b: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 }
const BTN = { up: 0x1, down: 0x2, left: 0x4, right: 0x8, start: 0x10, ls: 0x40, rs: 0x80, lb: 0x100, rb: 0x200, a: 0x1000, b: 0x2000, x: 0x4000, y: 0x8000 }
const DIRS: Dir[] = ['up', 'down', 'left', 'right']
const TRIGGER = 120 // of 255
const STICK = 55 // of 100: a stick past this counts as a direction press

const view = new URLSearchParams(location.search).get('view') ?? ''

let pad: Pad = NEUTRAL
let active = false // this window is the one the controller drives
let connected = false
let padMode = false // opened with the controller (or used since); else the mouse owns the window
let swap = false // the passive tree is open beside the panel: left stick click swaps
let cur: HTMLElement | null = null
/** A busy area (the War Map, marked data-pad-zone) is one stop until A enters it; B leaves it. */
let zone: HTMLElement | null = null
let free = view === 'tree'
let cx = innerWidth / 2
let cy = innerHeight / 2
let held: { x: number; y: number; right?: boolean } | null = null
let lastT = 0
let running = false
let ringOn = false
let from0: DOMRect | null = null // where the free cursor was when the D-pad took over
let lastInput = 0
const notch = { x: 0, y: 0 }
const rep: Record<Dir, number> = { up: 0, down: 0, left: 0, right: 0 }
const listeners = new Set<() => void>()

const send = (i: Parameters<typeof window.poe.pad.input>[0]): void => void window.poe.pad.input(i)

// ------------------------------------------------------------------ what can be clicked

const NATIVE =
  'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=checkbox], [role=tab], [role=option], [role=slider], [tabindex]:not([tabindex="-1"]), [data-pad]'

/** Everything clickable that is on screen and not covered, in this window. */
function candidates(): HTMLElement[] {
  const style = new Map<Element, boolean>()
  const pointer = (e: Element): boolean => {
    let v = style.get(e)
    if (v === undefined) style.set(e, (v = getComputedStyle(e).cursor.includes('pointer')))
    return v
  }
  const found = new Set<HTMLElement>(document.querySelectorAll<HTMLElement>(NATIVE))
  // Styled as clickable (the game's hover cursor) and not just inheriting it from a clickable parent.
  for (const e of document.body.getElementsByTagName('*')) {
    const p = e.parentElement
    if (p && pointer(e) && !pointer(p)) found.add(e as HTMLElement)
  }
  if (zone && !document.contains(zone)) zone = null
  const zones = [...document.querySelectorAll<HTMLElement>('[data-pad-zone]')]
  if (zone) {
    // inside a zone: only its own things
    for (const e of [...found]) if (e === zone || !zone.contains(e)) found.delete(e)
  } else {
    // outside: the zone stands for everything in it
    for (const e of [...found]) if (zones.some((z) => z !== e && z.contains(e))) found.delete(e)
    for (const z of zones) if (seen(z)) found.add(z)
  }
  const big = innerWidth * innerHeight * 0.5
  return [...found].filter((e) => {
    if (e.hasAttribute('data-pad-zone')) return true
    if ((e as HTMLButtonElement).disabled || e.getAttribute('aria-disabled') === 'true' || e.closest('[data-pad-skip]')) return false
    const r = e.getBoundingClientRect()
    return r.width * r.height < big && seen(e, r)
  })
}

/** On screen, inside its scroll box, and not under something else (a menu, a dialog). */
function seen(e: Element, r = e.getBoundingClientRect()): boolean {
  if (r.width < 2 || r.height < 2) return false
  const x0 = Math.max(r.left, 0), x1 = Math.min(r.right, innerWidth), y0 = Math.max(r.top, 0), y1 = Math.min(r.bottom, innerHeight)
  if (x1 - x0 < 2 || y1 - y0 < 2) return false
  for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.2], [0.5, 0.8]]) {
    const h = document.elementFromPoint(x0 + (x1 - x0) * fx, y0 + (y1 - y0) * fy)
    if (h && (h === e || e.contains(h))) return true
  }
  return false
}

const mid = (r: DOMRect): { x: number; y: number } => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 })

/** Left / right inside a clickable card (a build row with its tree, folder and delete buttons):
 *  step through the card's own buttons, with the card itself as a stop at its middle, before leaving. */
function pickInside(dir: 'left' | 'right', list: HTMLElement[]): HTMLElement | null | undefined {
  if (!cur) return undefined
  const inner = (root: HTMLElement) => list.filter((e) => e !== root && root.contains(e))
  const root = inner(cur).length ? cur : list.find((e) => e !== cur && e.contains(cur!) && inner(e).length)
  if (!root) return undefined
  const members = [root, ...inner(root)]
  const x0 = cur === root ? mid(cur.getBoundingClientRect()).x : mid(cur.getBoundingClientRect()).x
  let best: HTMLElement | null = null
  let gap = Infinity
  for (const e of members) {
    if (e === cur) continue
    const x = mid(e.getBoundingClientRect()).x
    const d = dir === 'right' ? x - x0 : x0 - x
    if (d > 2 && d < gap) [gap, best] = [d, e]
  }
  if (best) return best
  // nothing more inside that way: leave the card, but not back into it
  return null
}

/** The nearest candidate in a direction: closest along the way, strongly preferring ones in line. */
function pick(dir: Dir, from: DOMRect, list: HTMLElement[]): HTMLElement | null {
  if ((dir === 'left' || dir === 'right') && cur && document.contains(cur)) {
    const inside = pickInside(dir, list)
    if (inside) return inside
    if (inside === null) {
      // leaving the card: skip the card and everything in it
      const root = list.find((e) => e.contains(cur!) && e !== cur && list.some((x) => x !== e && e.contains(x))) ?? cur
      list = list.filter((e) => !root.contains(e))
    }
  }
  const f = mid(from)
  let best: HTMLElement | null = null
  let score = Infinity
  for (const e of list) {
    if (e === cur || (cur && (e.contains(cur) || cur.contains(e)))) continue
    const r = e.getBoundingClientRect()
    const c = mid(r)
    let major: number, minor: number
    const gapX = Math.max(0, r.left - from.right, from.left - r.right)
    const gapY = Math.max(0, r.top - from.bottom, from.top - r.bottom)
    if (dir === 'down') {
      if (c.y <= f.y + 2 || r.top <= from.top + 1) continue
      ;[major, minor] = [gapY + (c.y - f.y) * 0.25, gapX]
    } else if (dir === 'up') {
      if (c.y >= f.y - 2 || r.bottom >= from.bottom - 1) continue
      ;[major, minor] = [gapY + (f.y - c.y) * 0.25, gapX]
    } else if (dir === 'right') {
      if (c.x <= f.x + 2 || r.left <= from.left + 1) continue
      ;[major, minor] = [gapX + (c.x - f.x) * 0.25, gapY]
    } else {
      if (c.x >= f.x - 2 || r.right >= from.right - 1) continue
      ;[major, minor] = [gapX + (f.x - c.x) * 0.25, gapY]
    }
    // stay roughly in line: sideways moves keep to the row, up/down allow a wide cone
    const overlapX = r.left < from.right && r.right > from.left
    const overlapY = r.top < from.bottom && r.bottom > from.top
    const dx = Math.abs(c.x - f.x), dy = Math.abs(c.y - f.y)
    if ((dir === 'left' || dir === 'right') && !overlapY && dy > dx * 0.8) continue
    if ((dir === 'up' || dir === 'down') && !overlapX && dx > dy * 4) continue
    const s = major + minor * 3 + (dir === 'up' || dir === 'down' ? Math.abs(c.x - f.x) : Math.abs(c.y - f.y)) * 0.05
    if (s < score) [score, best] = [s, e]
  }
  return best
}

/** Scroll the box the highlight is in (or the page) one step that way. True if anything moved. */
function scrollToward(dir: Dir): boolean {
  const vert = dir === 'up' || dir === 'down'
  const sign = dir === 'down' || dir === 'right' ? 1 : -1
  for (let e: Element | null = cur ?? document.elementFromPoint(innerWidth / 2, innerHeight / 2); e; e = e.parentElement) {
    const s = getComputedStyle(e)
    const ov = vert ? s.overflowY : s.overflowX
    const room = vert ? e.scrollHeight - e.clientHeight : e.scrollWidth - e.clientWidth
    if (room > 2 && /(auto|scroll|overlay)/.test(ov)) {
      const before = vert ? e.scrollTop : e.scrollLeft
      e.scrollBy({ [vert ? 'top' : 'left']: sign * (vert ? e.clientHeight : e.clientWidth) * 0.6, behavior: 'instant' as ScrollBehavior })
      if ((vert ? e.scrollTop : e.scrollLeft) !== before) return true
    }
  }
  const se = document.scrollingElement
  if (!se) return false
  const before = vert ? se.scrollTop : se.scrollLeft
  se.scrollBy({ [vert ? 'top' : 'left']: sign * (vert ? innerHeight : innerWidth) * 0.6, behavior: 'instant' as ScrollBehavior })
  return (vert ? se.scrollTop : se.scrollLeft) !== before
}

/** The nearest scrolling box around e that can still scroll that way (not the page itself). */
function scrollBox(e: Element, dir: Dir): HTMLElement | null {
  const vert = dir === 'up' || dir === 'down'
  for (let p = e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const st = getComputedStyle(p)
    if (!/(auto|scroll|overlay)/.test(vert ? st.overflowY : st.overflowX)) continue
    const room = vert ? p.scrollHeight - p.clientHeight : p.scrollWidth - p.clientWidth
    if (room < 2) continue
    const pos = vert ? p.scrollTop : p.scrollLeft
    const more = dir === 'down' || dir === 'right' ? pos < room - 1 : pos > 0
    if (more) return p
  }
  return null
}

function focus(e: HTMLElement): void {
  cur = e
  from0 = null
  free = false
  ringOn = true
  e.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const a = document.activeElement as HTMLElement | null
  if (a && a !== e && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur()
  if (e.matches('select, input[type=range], [role=slider]')) e.focus({ preventScroll: true })
  const c = mid(e.getBoundingClientRect())
  send({ type: 'move', x: c.x, y: c.y }) // hover, as the mouse would
  draw()
}

/** For menus that open from the controller: highlight their first button (remembering the free
 *  cursor, which padResume brings back when the menu closes). */
let wasFree = false
export function padFocus(e: HTMLElement): void {
  if (free) wasFree = true
  lastInput = performance.now()
  focus(e)
}
/** What the controller is on now (a window that opens remembers it to come back to). */
export function padCurrent(): HTMLElement | null {
  return cur
}

export function padResume(): void {
  if (wasFree) {
    free = true
    wasFree = false
  }
  cur = null
  draw()
}

/** A window marked data-pad-linear (the price popup) is one list in reading order: down or right
 *  goes to the next thing, up or left to the one before, whatever the layout. */
function linearList(root: HTMLElement): HTMLElement[] {
  const pointer = (e: Element): boolean => getComputedStyle(e).cursor.includes('pointer')
  const found = new Set<HTMLElement>(root.querySelectorAll<HTMLElement>(NATIVE))
  for (const e of root.getElementsByTagName('*')) {
    const p = e.parentElement
    if (p && pointer(e) && !pointer(p)) found.add(e as HTMLElement)
  }
  const ok = [...found].filter((e) => !(e as HTMLButtonElement).disabled && e.getAttribute('aria-disabled') !== 'true' && !e.closest('[data-pad-skip]') && e.getClientRects().length > 0)
  // a checkbox inside its clickable line is one stop: the line
  return ok.filter((e) => !ok.some((o) => o !== e && o.contains(e))).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
}

function moveLinear(root: HTMLElement, dir: Dir): void {
  const list = linearList(root)
  if (!list.length) return
  const at = cur && document.contains(cur) ? list.findIndex((e) => e === cur || e.contains(cur!)) : -1
  const step = dir === 'down' || dir === 'right' ? 1 : -1
  // first press: the first thing after the close button
  const first = Math.max(0, list.findIndex((e) => !e.matches('.close-x')))
  const i = at < 0 ? first : Math.min(list.length - 1, Math.max(0, at + step))
  focus(list[i])
}

function move(dir: Dir): void {
  const lin = !zone && document.querySelector<HTMLElement>('[data-pad-linear]')
  if (lin && lin.getClientRects().length) return moveLinear(lin, dir)
  const list = candidates()
  if (!list.length && !scrollToward(dir)) return
  let from: DOMRect
  if (cur && document.contains(cur) && seen(cur)) from = cur.getBoundingClientRect()
  else if (from0) from = from0
  else {
    // Nothing highlighted yet: start on the open tab, as the game does.
    if (!cur) {
      const g = document.querySelector<HTMLElement>('[data-pad-tabs]')
      const on = g && [...g.querySelectorAll<HTMLElement>(g.dataset.padTabs || 'button')].find((e) => /\b(active|on)\b/.test(e.className) && seen(e))
      if (on) return focus(on)
    }
    // It scrolled away: start from the edge we're moving away from.
    cur = null
    from = new DOMRect(dir === 'left' ? innerWidth : dir === 'right' ? -1 : 0, dir === 'up' ? innerHeight : dir === 'down' ? -1 : 0, dir === 'left' || dir === 'right' ? 1 : innerWidth, dir === 'up' || dir === 'down' ? 1 : innerHeight)
  }
  // Inside a list that scrolls (the price popup's mods): show the rest of the list before leaving it.
  const box = cur && document.contains(cur) ? scrollBox(cur, dir) : null
  const hit = pick(dir, from, list)
  if (box && (!hit || !box.contains(hit))) {
    const vert = dir === 'up' || dir === 'down'
    const sign = dir === 'down' || dir === 'right' ? 1 : -1
    box.scrollBy({ [vert ? 'top' : 'left']: sign * Math.max(24, (vert ? box.clientHeight : box.clientWidth) * 0.5), behavior: 'instant' as ScrollBehavior })
    const again = pick(dir, cur!.getBoundingClientRect(), candidates())
    if (again) return focus(again)
  }
  if (hit) return focus(hit)
  // Nothing more on screen that way: scroll, then try again.
  if (scrollToward(dir)) requestAnimationFrame(() => {
    const again = pick(dir, cur && document.contains(cur) ? cur.getBoundingClientRect() : from, candidates())
    if (again) focus(again)
  })
}

// ------------------------------------------------------------------ actions

const nativeSet = (e: HTMLElement, v: string): void => {
  const proto = e instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(e, v)
}

/** Left/right on a list box or slider changes its value instead of moving away. */
function adjust(e: HTMLElement, d: number): boolean {
  if (e instanceof HTMLSelectElement) {
    const n = e.options.length
    if (!n) return true
    let i = e.selectedIndex
    for (let k = 0; k < n; k++) {
      i = (i + d + n) % n
      if (!e.options[i].disabled) break
    }
    nativeSet(e, e.options[i].value)
    e.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }
  if (e instanceof HTMLInputElement && e.type === 'range') {
    const step = Number(e.step) || 1
    const v = Math.min(Number(e.max || 100), Math.max(Number(e.min || 0), Number(e.value) + d * step * (Number(e.max || 100) - Number(e.min || 0) > 40 ? 5 : 1)))
    nativeSet(e, String(v))
    e.dispatchEvent(new Event('input', { bubbles: true }))
    e.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true })) // the slider saves on key up
    return true
  }
  return false
}

const scrollsY = (e: Element): boolean => e.scrollHeight - e.clientHeight > 2 && /(auto|scroll|overlay)/.test(getComputedStyle(e).overflowY)

/** Where the right stick scrolls: the box the highlight is in, else the biggest scrolling box. */
function scrollPoint(): { x: number; y: number } {
  if (free) return { x: cx, y: cy }
  for (let e: Element | null = cur && document.contains(cur) ? cur : null; e; e = e.parentElement)
    if (scrollsY(e)) {
      const c = mid(cur!.getBoundingClientRect())
      return c
    }
  let best: Element | null = null
  let area = 0
  for (const e of document.body.getElementsByTagName('*')) {
    if (!scrollsY(e)) continue
    const r = e.getBoundingClientRect()
    if (r.width * r.height > area && seen(e, r)) [best, area] = [e, r.width * r.height]
  }
  if (best) return mid(best.getBoundingClientRect())
  return { x: innerWidth / 2, y: innerHeight / 2 }
}

function point(): { x: number; y: number } | null {
  if (free) return { x: cx, y: cy }
  if (!cur || !document.contains(cur)) return null
  return mid(cur.getBoundingClientRect())
}

function press(right = false): void {
  if (!free && (!cur || !document.contains(cur) || !seen(cur))) return move('down')
  if (!free && !right && cur && cur !== zone && cur.hasAttribute('data-pad-zone')) return enterZone(cur)
  // A on a list box picks the next entry; sliders move with left / right only
  if (!free && cur && !right && cur instanceof HTMLSelectElement) return void adjust(cur, 1)
  if (!free && cur && cur.matches('input[type=range], [role=slider]')) return
  const p = point()
  if (!p) return
  held = { ...p, right }
  send({ type: 'down', ...p, button: right ? 'right' : 'left' })
}
function release(): void {
  if (!held) return
  const p = free ? { x: cx, y: cy } : held
  send({ type: 'up', ...p, button: held.right ? 'right' : 'left' })
  held = null
}

/** LB/RB: the outer tab row; LT/RT: the next one in (act tabs, filter sections). */
function tabs(level: 0 | 1, d: number): boolean {
  const groups = [...document.querySelectorAll<HTMLElement>('[data-pad-tabs]')].filter((g) => g.offsetParent || g === document.body)
  const g = groups[level]
  if (!g) return false
  const items = [...g.querySelectorAll<HTMLElement>(g.dataset.padTabs || 'button')].filter((e) => !(e as HTMLButtonElement).disabled && e.offsetParent)
  if (!items.length) return true
  const i = items.findIndex((e) => /\b(active|on)\b/.test(e.className) || e.getAttribute('aria-selected') === 'true')
  const next = items[(i + d + items.length) % items.length]
  next.click()
  if (!free) requestAnimationFrame(() => (cur && document.contains(cur) && seen(cur) ? draw() : (cur = null)))
  return true
}


function enterZone(z: HTMLElement): void {
  zone = z
  // start on what's nearest the middle of it
  const c = mid(z.getBoundingClientRect())
  const inside = candidates()
  let best: HTMLElement | null = null
  let d = Infinity
  for (const e of inside) {
    const m = mid(e.getBoundingClientRect())
    const k = Math.hypot(m.x - c.x, m.y - c.y)
    if (k < d) [d, best] = [k, e]
  }
  if (best) focus(best)
  else draw()
}
function leaveZone(): void {
  const z = zone!
  zone = null
  if (document.contains(z)) focus(z)
  else draw()
}

/** Open layers that B closes before anything else (their own Escape handling closes them). */
const LAYERS = '.em-backdrop, .sk-menu, .gem-picker-list, [data-pad-closable]'

function back(): void {
  if (zone) return leaveZone()
  // a menu is open: Escape closes it (from its search box, where its Escape handler lives)
  const layer = [...document.querySelectorAll<HTMLElement>(LAYERS)].find((e) => e.getClientRects().length)
  if (layer) {
    layer.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true })
    return send({ type: 'key', key: 'Escape' })
  }
  // typing in a box: Escape (cancels "new folder" and the like), and leave the box
  const a = document.activeElement as HTMLElement | null
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/range|checkbox|radio/.test((a as HTMLInputElement).type)) {
    send({ type: 'key', key: 'Escape' })
    return void setTimeout(() => a.blur(), 60)
  }
  // nothing open: close the popup or the panel (editor windows stay; Start has Close Window)
  void window.poe.pad.back()
}

function onButtons(now: Pad, was: Pad): void {
  const down = now.b & ~was.b
  const up = was.b & ~now.b
  if (down || up || (now.lt > TRIGGER) !== (was.lt > TRIGGER) || (now.rt > TRIGGER) !== (was.rt > TRIGGER)) lastInput = performance.now()
  if (down & BTN.a) press()
  if (up & BTN.a) release()
  if (down & BTN.x) press(true)
  if (up & BTN.x) release()
  if (down & BTN.b) back()
  if (down & BTN.lb) tabs(0, -1)
  if (down & BTN.rb) tabs(0, 1)
  const page = (d: number) => {
    if (tabs(1, d)) return
    send({ type: 'wheel', ...scrollPoint(), dx: 0, dy: -d * innerHeight * 0.85 })
  }
  if (now.lt > TRIGGER && was.lt <= TRIGGER) page(-1)
  if (now.rt > TRIGGER && was.rt <= TRIGGER) page(1)
  if (down & BTN.start) {
    // a window may take Start for its own menu (the editors); otherwise it opens settings
    const ev = new Event('pad-start', { cancelable: true })
    dispatchEvent(ev)
    if (!ev.defaultPrevented) document.querySelector<HTMLElement>('[data-pad-menu]')?.click()
  }
  if (down & (BTN.ls | BTN.rs)) {
    free = !free
    if (free) {
      const p = cur && document.contains(cur) ? mid(cur.getBoundingClientRect()) : { x: innerWidth / 2, y: innerHeight / 2 }
      ;[cx, cy] = [p.x, p.y]
      send({ type: 'move', x: cx, y: cy })
    }
    draw()
  }
}

// ------------------------------------------------------------------ drawing: highlight, cursor, hints

let ring: HTMLDivElement | null = null
let hints: HTMLDivElement | null = null
const hint = (img: string, text: string) => `<span><img src="${img}" alt="">${text}</span>`

/** The part of an element you can actually see: cut by every scrolling box around it and the window. */
function visibleRect(e: Element): DOMRect | null {
  const r = e.getBoundingClientRect()
  let [l, t, rt, b] = [r.left, r.top, r.right, r.bottom]
  for (let p = e.parentElement; p; p = p.parentElement) {
    const s = getComputedStyle(p)
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue
    const c = p.getBoundingClientRect()
    ;[l, t, rt, b] = [Math.max(l, c.left), Math.max(t, c.top), Math.min(rt, c.right), Math.min(b, c.bottom)]
  }
  ;[l, t, rt, b] = [Math.max(l, 0), Math.max(t, 0), Math.min(rt, innerWidth), Math.min(b, innerHeight)]
  return rt - l > 0 && b - t > 0 ? new DOMRect(l, t, rt - l, b - t) : null
}

/** The controller's buttons for a zone, in its bottom-right corner, while the controller is in use. */
function drawHints(): void {
  hints ??= layer('pad-zone-hints')
  const z = zone ?? [...document.querySelectorAll<HTMLElement>('[data-pad-zone]')].find((e) => e.getBoundingClientRect().height > 0)
  // only while enough of the map is in view to hold them (not once it has scrolled away)
  const r = z ? visibleRect(z) : null
  const on = Boolean(z && r && active && connected && padMode && r.height >= 70 && r.width >= 220)
  hints.style.display = on ? 'flex' : 'none'
  if (!on || !z || !r) return
  const { select, back } = padBinds()
  const button = (c: typeof select, text: string) => (c ? hint(padPicture(c), text) : '')
  const html = zone ? button(select, 'Select') + button(back, 'Exit') + hint(hintL, 'Navigate') : button(select, 'Interact')
  if (hints.dataset.html !== html) {
    hints.dataset.html = html
    hints.innerHTML = html
  }
  hints.classList.toggle('lit', zone === z || cur === z)
  Object.assign(hints.style, { right: `${innerWidth - r.right + 8}px`, bottom: `${innerHeight - r.bottom + 8}px` })
}
let arrow: HTMLDivElement | null = null

function layer(cls: string): HTMLDivElement {
  const d = document.createElement('div')
  d.className = cls
  d.dataset.padSkip = ''
  document.body.appendChild(d)
  return d
}

function draw(): void {
  ring ??= layer('pad-ring')
  arrow ??= layer('pad-cursor')
  const showRing = active && connected && padMode && ringOn && !free && cur && document.contains(cur)
  ring.style.display = showRing ? 'block' : 'none'
  if (showRing && cur) {
    const r = cur.getBoundingClientRect()
    const round = (cur instanceof SVGElement && !(cur instanceof SVGSVGElement)) || parseFloat(getComputedStyle(cur).borderTopLeftRadius) >= Math.min(r.width, r.height) / 2 - 1
    Object.assign(ring.style, { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px`, borderRadius: round ? '50%' : '4px' })
  }
  const showArrow = active && connected && padMode && free
  arrow.style.display = showArrow ? 'block' : 'none'
  if (showArrow) {
    // the game's own cursor picture (see cursor.ts), else a plain arrow
    const img = /url\("?(data:[^")]+)"?\)/.exec(getComputedStyle(document.documentElement).getPropertyValue('--cur'))?.[1]
    if (img && arrow.dataset.img !== img) {
      arrow.dataset.img = img
      arrow.style.backgroundImage = `url("${img}")`
      const i = new Image()
      i.onload = () => arrow && Object.assign(arrow.style, { width: `${i.width / devicePixelRatio}px`, height: `${i.height / devicePixelRatio}px` })
      i.src = img
    }
    arrow.classList.toggle('plain', !img)
    arrow.style.transform = `translate(${cx}px, ${cy}px)`
  }
  drawHints()
  document.documentElement.classList.toggle('pad-on', active && connected && padMode)
  document.documentElement.classList.toggle('pad-idle', performance.now() - lastInput > 5000)
}

// ------------------------------------------------------------------ the loop

function heldDirs(): Set<Dir> {
  const s = new Set<Dir>()
  if (pad.b & BTN.up) s.add('up')
  if (pad.b & BTN.down) s.add('down')
  if (pad.b & BTN.left) s.add('left')
  if (pad.b & BTN.right) s.add('right')
  if (!free) {
    const { lx, ly } = pad
    if (Math.max(Math.abs(lx), Math.abs(ly)) > STICK) s.add(Math.abs(ly) >= Math.abs(lx) ? (ly > 0 ? 'up' : 'down') : lx > 0 ? 'right' : 'left')
  }
  return s
}

function frame(t: number): void {
  const dt = Math.min(0.05, lastT ? (t - lastT) / 1000 : 0.016)
  lastT = t
  if (!active) {
    running = false
    lastT = zoomV = 0
    stick = null
    return draw()
  }
  const dirs = heldDirs()
  if (dirs.size) lastInput = t
  for (const d of DIRS) {
    if (!dirs.has(d)) {
      rep[d] = 0
      continue
    }
    if (rep[d] && t < rep[d]) continue
    const first = !rep[d]
    rep[d] = t + (first ? 380 : 110)
    if ((pad.b & (BTN.up | BTN.down | BTN.left | BTN.right)) && free) {
      free = false // the D-pad always snaps, to what is next to the cursor
      cur = null
      from0 = new DOMRect(cx, cy, 1, 1)
    }
    if ((d === 'left' || d === 'right') && cur && document.contains(cur) && cur.matches('select, input[type=range]')) adjust(cur, d === 'right' ? 1 : -1)
    else move(d)
  }
  // free cursor: left stick moves it, faster the further it's pushed
  if (free && (pad.lx || pad.ly)) {
    lastInput = t
    const m = Math.min(1, Math.hypot(pad.lx, pad.ly) / 100)
    const speed = 1300 * Math.pow(m, 1.8)
    const a = Math.atan2(-pad.ly, pad.lx)
    const vx = Math.cos(a) * speed, vy = Math.sin(a) * speed
    const [px, py] = [cx, cy]
    cx = Math.min(innerWidth - 1, Math.max(0, cx + vx * dt))
    cy = Math.min(innerHeight - 1, Math.max(0, cy + vy * dt))
    edgePan(px, py, vx, vy, dt)
    send({ type: 'move', x: cx, y: cy, held: Boolean(held) })
  }
  // right stick on a map: zoom, a little every frame, easing in and out of speed
  // (what it is on when first pushed keeps it until it is let go: a list scrolling away under the
  // highlight doesn't turn into zooming the map behind it)
  if (!pad.rx && !pad.ry) {
    if (!zoomV) stick = null
  } else if (!stick || (!stick.pushed && zoomV)) stick = { map: zoomMap(), at: scrollPoint(), pushed: true }
  if (stick) stick.pushed = Boolean(pad.rx || pad.ry)
  const map = stick?.map ?? null
  const spot = free || !stick ? scrollPoint() : stick.at
  const want = map ? Math.sign(pad.ry) * Math.pow(Math.abs(pad.ry) / 100, 1.6) * 1.9 : 0
  zoomV += (want - zoomV) * (1 - Math.exp(-dt / 0.09))
  if (!want && Math.abs(zoomV) < 0.01) zoomV = 0
  if (map && zoomV) {
    lastInput = t
    map.dispatchEvent(new CustomEvent('pad-zoom', { detail: { k: Math.exp(-zoomV * dt), ...spot } }))
  }
  // right stick elsewhere: scroll where the highlight (or cursor) is
  if (!map && (pad.rx || pad.ry)) {
    lastInput = t
    const p = spot
    const k = (v: number) => Math.sign(v) * Math.pow(Math.abs(v) / 100, 1.6) * 1500 * dt
    if (!free) send({ type: 'wheel', ...p, dx: -k(pad.rx), dy: k(pad.ry) })
    else {
      // On the free cursor (the passive tree zooms a step per wheel event) send whole notches, a few a second.
      notch.x -= k(pad.rx)
      notch.y += k(pad.ry)
      const step = (v: number) => (Math.abs(v) >= 240 ? Math.sign(v) * 120 : 0)
      const nx = step(notch.x), ny = step(notch.y)
      if (nx || ny) {
        send({ type: 'wheel', ...p, dx: nx, dy: ny })
        notch.x = nx ? 0 : notch.x
        notch.y = ny ? 0 : notch.y
      }
    }
  }
  draw()
  const busy = dirs.size || pad.lx || pad.ly || pad.rx || pad.ry || held || zoomV
  if (busy || t - lastInput < 6000) requestAnimationFrame(frame)
  else {
    running = false
    lastT = 0
  }
}

/** A map (the passive tree, marked data-pad-pan) pans when the free cursor pushes against its edge:
 *  the cursor stops at the edge and the map scrolls that way, faster the harder the stick is pushed. */
const EDGE = 36
function edgePan(px: number, py: number, vx: number, vy: number, dt: number): void {
  const box = document.querySelector<HTMLElement>('[data-pad-pan]')
  if (!box || held) return // holding A drags the map itself
  const r = box.getBoundingClientRect()
  // only while the cursor is on the map (it was there before this step)
  if (px < r.left || px > r.right || py < r.top || py > r.bottom) return
  let dx = 0, dy = 0
  if (cx < r.left + EDGE && vx < 0) dx = vx
  if (cx > r.right - EDGE && vx > 0) dx = vx
  if (cy < r.top + EDGE && vy < 0) dy = vy
  if (cy > r.bottom - EDGE && vy > 0) dy = vy
  // keep the cursor inside the edge band while it pans
  cx = Math.min(r.right - EDGE / 2, Math.max(r.left + EDGE / 2, cx))
  cy = Math.min(r.bottom - EDGE / 2, Math.max(r.top + EDGE / 2, cy))
  if (dx || dy) box.dispatchEvent(new CustomEvent('pad-pan', { detail: { dx: dx * dt * 0.75, dy: dy * dt * 0.75 } }))
}

/** The map the right stick zooms (the passive tree): the one the cursor or highlight is on. Over a
 *  list or panel on top of it the stick scrolls instead. */
let zoomV = 0
let stick: { map: HTMLElement | null; at: { x: number; y: number }; pushed: boolean } | null = null
function zoomMap(): HTMLElement | null {
  const box = document.querySelector<HTMLElement>('[data-pad-pan]')
  if (!box || document.querySelector('.em-backdrop')) return null
  const p = scrollPoint()
  const at = document.elementFromPoint(p.x, p.y)
  for (let e = at; e && e !== box; e = e.parentElement) if (scrollsY(e)) return null
  return at && box.contains(at) ? box : null
}

function wake(): void {
  if (running) return
  running = true
  requestAnimationFrame(frame)
}

export function startPad(): void {
  // for the self-test: what the highlight is on
  ;(window as unknown as { __pad: unknown }).__pad = { cur: () => cur, list: () => candidates() }
  const css = document.createElement('style')
  css.textContent = PAD_CSS
  document.head.appendChild(css)
  window.poe.on('pad:state', (p) => {
    const was = pad
    pad = (p as Pad) ?? NEUTRAL
    if (!active) return
    onButtons(pad, was)
    wake()
  })
  const onStatus = (s: { connected: boolean; active: boolean; mode: boolean; swap: boolean }): void => {
    const changed = s.connected !== connected || s.mode !== padMode || s.swap !== swap
    swap = s.swap
    padMode = s.mode
    if (!padMode) ringOn = false
    connected = s.connected
    if (active && !s.active) release()
    active = s.active
    if (active) wake()
    else draw()
    if (changed) listeners.forEach((l) => l())
  }
  window.poe.on('pad:status', (p) => onStatus(p as { connected: boolean; active: boolean; mode: boolean; swap: boolean }))
  window.poe.pad.status().then((r) => r.ok && onStatus(r.data))
  // The real mouse takes over: hide the highlight until the controller moves it again.
  addEventListener('mousemove', (e) => {
    if (!e.isTrusted || !ringOn) return
    if (performance.now() - lastInput > 400) {
      ringOn = false
      draw()
    }
  })
  // Lists reflow and windows resize: keep the highlight on its element.
  addEventListener('resize', () => draw())
  addEventListener('scroll', () => draw(), true)
}

/** True in controller mode with a controller connected (for the LB / RB tab badges). */
export function usePadConnected(): boolean {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => connected && padMode
  )
}

/** True while left stick click swaps between the panel and the passive tree beside it. */
export function usePadSwap(): boolean {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => connected && padMode && swap
  )
}

const PAD_CSS = `
.pad-ring { position: fixed; z-index: 2147483646; pointer-events: none; box-sizing: border-box; display: none;
  border: 2px solid rgba(240, 205, 130, 0.95); box-shadow: 0 0 10px 2px rgba(255, 190, 90, 0.55), inset 0 0 8px rgba(255, 200, 110, 0.35);
  transition: left 0.08s ease-out, top 0.08s ease-out, width 0.08s ease-out, height 0.08s ease-out; }
.pad-zone-hints { position: fixed; z-index: 2147483645; pointer-events: none; display: none; gap: 12px; align-items: center;
  padding: 4px 10px; background: rgba(0, 0, 0, 0.72); border: 1px solid rgba(180, 143, 85, 0.35);
  font-family: var(--head); font-size: 13px; color: #c8bfae; opacity: 0.8; }
.pad-zone-hints.lit { opacity: 1; border-color: rgba(227, 196, 126, 0.7); }
.pad-zone-hints span { display: inline-flex; align-items: center; gap: 4px; }
.pad-zone-hints img { width: 24px; height: 24px; }
.pad-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none; display: none; width: 32px; height: 32px;
  background: center / 100% 100% no-repeat; will-change: transform; }
.pad-cursor.plain { width: 0; height: 0; border-left: 9px solid #f0d28a; border-bottom: 14px solid transparent; filter: drop-shadow(0 0 2px #000); }
`
