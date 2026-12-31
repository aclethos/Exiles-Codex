// Reads the game's log (logs/Client.txt) as it grows: zone changes, level-ups and whispers.
// Only reads the file the game writes anyway; nothing is sent to the game.
import { closeSync, createReadStream, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { steamLibraries } from '../linux/steam'
import { getSettings } from '../settings'
import type { CharacterInfo, GameState, TradeWhisper } from '../../shared/types'
import { readJson, writeJson } from '../store'

const GAME = 'Path of Exile 2'
const BACKLOG = 2 * 1024 * 1024 // read this much of the end of the log at start, to know where we are
const POLL_MS = 700

/** Where the game keeps its log: the setting, else the Steam libraries and the standalone install. */
export function findLog(): string | null {
  const set = getSettings().logPath.trim()
  if (set) return existsSync(set) ? set : null
  const roots: string[] = process.platform === 'linux' ? steamLibraries().map((l) => join(l, 'steamapps', 'common', GAME)) : windowsRoots()
  for (const r of roots) {
    const f = join(r, 'logs', 'Client.txt')
    if (existsSync(f)) return f
  }
  return null
}

function windowsRoots(): string[] {
  const roots: string[] = []
  const steam = ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']
  for (const s of steam) {
    roots.push(join(s, 'steamapps', 'common', GAME))
    const vdf = join(s, 'steamapps', 'libraryfolders.vdf')
    if (existsSync(vdf)) {
      for (const m of readFileSync(vdf, 'utf8').matchAll(/"path"\s+"([^"]+)"/g)) roots.push(join(m[1].replace(/\\\\/g, '\\'), 'steamapps', 'common', GAME))
    }
  }
  for (const d of 'CDEFGHIJ') roots.push(`${d}:\\SteamLibrary\\steamapps\\common\\${GAME}`)
  roots.push('C:\\Program Files (x86)\\Grinding Gear Games\\' + GAME, 'C:\\Program Files\\Grinding Gear Games\\' + GAME)
  return roots
}

/** The game's own folder: where its log is. */
export function findGame(): string | null {
  const log = findLog()
  return log && dirname(dirname(log))
}

export interface AreaEvent {
  ts: number
  areaId: string
  level: number
  seed: string
}

export interface LogHandlers {
  onState(s: GameState): void
  onArea(a: AreaEvent, live: boolean): void
  onWhisper(w: TradeWhisper, live: boolean): void
}

const LINE = /^(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d) \d+ \S+ \[\w+ Client \d+\] (.*)$/
const OPENING = /^(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d) \*+ LOG FILE OPENING/ // the game starts
const AREA = /^Generating level (\d+) area "([^"]+)" with seed (\d+)/
const SCENE = /^\[SCENE\] Set Source \[(.+)\]$/
const ENTERED = /^: You have entered (.+?)\.?$/
const LEVEL = /^: (\S+) \(([^)]+)\) is now level (\d+)/
// The log never says which character you log in as, and its level-up, death and chat lines name
// party members and strangers the same way as you. So: every name that levels up is a candidate.
// A candidate becomes "yours" when you pick it, have ticked campaign bonuses for it, or it levels up
// while nobody else has joined your area (a name ever seen joining your area is someone else).
// Only your characters' lines switch the current character.
const SLAIN = /^: (\S+) has been slain\.?$/
const JOINED = /^: (\S+) has (joined|left) the area\.?$/
const CHAT = /^[#$%&](?:<[^>]*> ?)?([^\s:<>]+): /
const LEVEL_ANY = /^(\d{4})\/(\d\d)\/(\d\d) .*\] : (\S+) \(([^)]+)\) is now level (\d+)/gm
const CHARS = 'characters.json'
interface Seen {
  charClass: string
  level: number
  /** when the log last showed this name levelling up */
  at: number
}
interface CharStore {
  seen: Record<string, Seen>
  mine: string[]
  /** names seen joining your area: other players, never taken as yours */
  others?: string[]
  /** how far through the log the one-off search for level-ups has got */
  scanned?: number
  /** the character picked by hand, and when; a later line naming one of yours wins */
  picked?: { name: string; at: number }
}
function loadChars(): CharStore {
  const c = readJson<Partial<CharStore>>(CHARS, {})
  const ticked = Object.entries(readJson<Record<string, string[]>>('campaign.json', {}))
    .filter(([k, v]) => k && v.length)
    .map(([k]) => k)
  return { seen: c.seen ?? {}, mine: [...new Set([...(c.mine ?? []), ...ticked])].filter(Boolean), others: c.others ?? [], scanned: c.scanned, picked: c.picked }
}
const WHISPER = /^@(From|To) (?:<[^>]*> )?([^:]+): (.*)$/
const BUY = /would like to buy your (.+?) listed for (.+?) in (.+?)(?: \(stash tab "(.*)"; position: left (\d+), top (\d+)\))?\s*(?:$|\.)/

export function parseBuy(text: string): TradeWhisper['buy'] | undefined {
  const m = text.match(BUY)
  if (!m) return undefined
  return {
    item: m[1].trim(),
    price: m[2].trim(),
    league: m[3].trim(),
    ...(m[4] !== undefined ? { tab: m[4], left: Number(m[5]), top: Number(m[6]) } : {})
  }
}

export class GameLog {
  state: GameState = { logPath: null }
  whispers: TradeWhisper[] = []
  // Whispers at or before this time were cleared by the player; kept across restarts,
  // since the log is re-read from near its end on every start.
  private clearedAt = readJson<{ clearedAt?: number }>('whispers.json', {}).clearedAt ?? 0
  private offset = 0
  private timer: NodeJS.Timeout | null = null
  private partial = ''
  private seq = 0
  private chars: CharStore = loadChars()
  /** other players in this area (joined since you entered, not left) */
  private company = new Set<string>()
  /** when the log last named the current character */
  private namedAt = 0

  constructor(private h: LogHandlers) {}

  start(): void {
    this.stop()
    const path = findLog()
    this.state = { logPath: path }
    if (!path) {
      this.state.logError = getSettings().logPath ? 'No log file at the path in Settings' : 'Could not find the game log. Set its path on the Play tab.'
      this.h.onState(this.state)
      return
    }
    // Catch up on the end of the log quietly (no pop-ups for old whispers), then follow it.
    const size = statSync(path).size
    this.offset = Math.max(0, size - BACKLOG)
    this.read(false)
    // A character picked by hand after the log last named one stays picked.
    const p = this.chars.picked
    if (p?.name && p.at > this.namedAt) this.use(p.name, p.at)
    this.scanCharacters(path, this.offset)
    this.h.onState(this.state)
    this.timer = setInterval(() => this.read(true), POLL_MS)
  }

  /** Your characters first, then the 20 other names that levelled up most recently in the log. */
  characters(): CharacterInfo[] {
    const info = (name: string, mine: boolean): CharacterInfo => ({ name, mine, charClass: this.chars.seen[name]?.charClass ?? '', level: this.chars.seen[name]?.level ?? 0 })
    const mine = new Set(this.chars.mine)
    const others = Object.entries(this.chars.seen)
      .filter(([n]) => !mine.has(n))
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 20)
      .map(([n]) => info(n, false))
    return [...[...mine].sort((a, b) => a.localeCompare(b)).map((n) => info(n, true)), ...others]
  }

  /** The player says which character they're on; from then on it counts as theirs. */
  setCharacter(name: string): void {
    name = name.trim()
    if (!name) return
    const at = Date.now()
    if (!this.chars.mine.includes(name)) this.chars.mine.push(name)
    this.chars.picked = { name, at }
    this.saveChars()
    this.use(name, at)
    this.h.onState(this.state)
  }

  private mine(name: string): boolean {
    return this.chars.mine.includes(name)
  }

  private use(name: string, at: number): void {
    const k = this.chars.seen[name]
    this.state.character = name
    this.state.charClass = k?.charClass || undefined
    this.state.level = k?.level || undefined
    this.namedAt = at
  }

  private saveChars(): void {
    writeJson(CHARS, this.chars)
  }

  /** Once, in the background: every name that ever levelled up in the whole log, with its last level. */
  private scanCharacters(path: string, end: number): void {
    const from = Math.min(this.chars.scanned ?? 0, end)
    if (end - from < 1024) return
    let tail = ''
    const s = createReadStream(path, { start: from, end: end - 1, highWaterMark: 1 << 20 })
    s.on('data', (b) => {
      const text = tail + b.toString('utf8')
      const cut = text.lastIndexOf('\n')
      tail = cut < 0 ? text : text.slice(cut + 1)
      for (const m of (cut < 0 ? '' : text.slice(0, cut)).matchAll(LEVEL_ANY)) {
        // what the backlog (read already) found is newer than anything found here
        const at = new Date(+m[1], +m[2] - 1, +m[3]).getTime()
        if ((this.chars.seen[m[4]]?.at ?? 0) > at) continue
        this.chars.seen[m[4]] = { charClass: m[5], level: Number(m[6]), at }
      }
    })
    s.on('end', () => {
      this.chars.scanned = end
      this.saveChars()
    })
    s.on('error', () => {})
  }

  /** Forget every whisper so far (the list in the Play tab). */
  clearWhispers(): void {
    this.whispers = []
    this.clearedAt = Date.now()
    writeJson('whispers.json', { clearedAt: this.clearedAt })
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private read(live: boolean): void {
    const path = this.state.logPath
    if (!path) return
    let size: number
    try {
      size = statSync(path).size
    } catch {
      return
    }
    if (size < this.offset) this.offset = 0 // the game started a fresh log
    if (size === this.offset) return
    const fd = openSync(path, 'r')
    try {
      const len = Math.min(size - this.offset, 8 * 1024 * 1024)
      const buf = Buffer.alloc(len)
      readSync(fd, buf, 0, len, this.offset)
      this.offset += len
      const text = this.partial + buf.toString('utf8')
      const lines = text.split('\n')
      this.partial = lines.pop() ?? ''
      // The first chunk of the backlog starts mid-line.
      if (!live && this.offset - len > 0) lines.shift()
      const before = JSON.stringify(this.state)
      for (const l of lines) this.line(l.replace(/\r$/, ''), live)
      if (JSON.stringify(this.state) !== before && live) this.h.onState(this.state)
    } finally {
      closeSync(fd)
    }
  }

  private line(raw: string, live: boolean): void {
    const m = raw.match(LINE)
    if (!m) {
      const o = raw.match(OPENING)
      if (o) this.state.startedAt = new Date(+o[1], +o[2] - 1, +o[3], +o[4], +o[5], +o[6]).getTime()
      return
    }
    const ts = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime()
    const msg = m[7]
    let x: RegExpMatchArray | null
    if ((x = msg.match(AREA))) {
      this.state.areaId = x[2]
      this.state.areaLevel = Number(x[1])
      this.state.enteredAt = ts
      this.company.clear()
      this.state.zone = undefined
      this.h.onArea({ ts, areaId: x[2], level: Number(x[1]), seed: x[3] }, live)
    } else if ((x = msg.match(SCENE))) {
      if (!/^\((null|unknown)\)$/.test(x[1])) this.state.zone = x[1]
    } else if ((x = msg.match(ENTERED))) {
      this.state.zone = x[1]
    } else if ((x = msg.match(LEVEL))) {
      this.chars.seen[x[1]] = { charClass: x[2], level: Number(x[3]), at: ts }
      if (live) {
        this.saveChars()
        this.h.onState(this.state) // the character list changed, even if the current character didn't
      }
      // A level-up while you're alone in the area is yours; a party member's doesn't count.
      if (!this.mine(x[1]) && !this.company.size && !this.chars.others?.includes(x[1])) {
        this.chars.mine.push(x[1])
        this.saveChars()
      }
      if (this.mine(x[1])) this.use(x[1], ts)
    } else if ((x = msg.match(JOINED))) {
      if (x[2] === 'joined') this.company.add(x[1])
      else this.company.delete(x[1])
      if (x[2] === 'joined' && !this.chars.others?.includes(x[1]) && !this.mine(x[1])) {
        ;(this.chars.others ??= []).push(x[1])
        if (this.chars.others.length > 500) this.chars.others.shift()
        if (live) this.saveChars()
      }
    } else if ((x = msg.match(SLAIN) ?? msg.match(CHAT)) && this.mine(x[1])) {
      if (this.state.character !== x[1]) this.use(x[1], ts)
    } else if ((x = msg.match(WHISPER))) {
      const dir = x[1] === 'From' ? 'from' : 'to'
      const w: TradeWhisper = { id: `${ts}-${this.seq++}`, ts, dir, who: x[2].trim(), text: x[3] }
      const buy = parseBuy(x[3])
      if (buy) w.buy = buy
      if (ts <= this.clearedAt) return
      this.whispers.push(w)
      if (this.whispers.length > 60) this.whispers.shift()
      this.h.onWhisper(w, live)
    }
  }
}
