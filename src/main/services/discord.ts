// Shows what you're playing on your Discord profile (Rich Presence): class, level, area and how long.
// It talks to the Discord program on this PC through its own local connection, nothing else; the
// character's name is never sent. Off unless switched on in Settings, and it does nothing while off.
import { connect, type Socket } from 'node:net'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DISCORD_APP_ID } from '../../shared/brand'
import type { DiscordStatus, GameState } from '../../shared/types'

const appId = (): string => process.env['POE_COMPANION_DISCORD_ID'] ?? DISCORD_APP_ID
const LOOK_MS = 5000 // is the game running?
const GAP_MS = 4000 // Discord takes 5 updates per 20 seconds; loading screens also settle within this
const RETRY_MS = 30_000 // Discord isn't open: look again this often
const OP = { hello: 0, message: 1, close: 2, ping: 3, pong: 4 }

export interface DiscordWants {
  on: boolean
  area: boolean
}

/** Discord's local connections: a named pipe on Windows, a socket on Linux (also where the Flatpak and Snap put it). */
function addresses(): string[] {
  const ids = [...Array(10).keys()]
  if (process.platform === 'win32') return ids.map((i) => `\\\\?\\pipe\\discord-ipc-${i}`)
  const run = process.env['XDG_RUNTIME_DIR'] ?? process.env['TMPDIR'] ?? '/tmp'
  const dirs = ['', 'app/com.discordapp.Discord', '.flatpak/com.discordapp.Discord/xdg-run', 'app/com.discordapp.DiscordCanary', 'app/dev.vencord.Vesktop', 'snap.discord']
  return dirs.flatMap((d) => ids.map((i) => join(run, d, `discord-ipc-${i}`))).filter((f) => existsSync(f))
}

function frame(op: number, data: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(data))
  const head = Buffer.alloc(8)
  head.writeUInt32LE(op, 0)
  head.writeUInt32LE(body.length, 4)
  return Buffer.concat([head, body])
}

/** What the profile shows. Discord wants 2 to 128 characters a line. */
export function activityOf(s: GameState, since: number, area: boolean): Record<string, unknown> {
  const line = (t: string): string | undefined => (t.length >= 2 ? t.slice(0, 128) : undefined)
  const who = s.charClass && s.level ? `Level ${s.level} ${s.charClass}` : ''
  const where = area && s.zone ? s.zone + (s.areaLevel ? ` (${s.areaLevel})` : '') : ''
  return { details: line(who || where), state: line(who ? where : ''), timestamps: { start: since }, instance: false }
}

export class Discord {
  private wants: DiscordWants = { on: false, area: true }
  private game: GameState = { logPath: null }
  private sock: Socket | null = null
  private ready = false
  private refused = false // Discord doesn't know our application: asking again won't help
  private seenAt = 0 // when the game was first seen running, 0 while it isn't
  private triedAt = 0
  private sentAt = 0
  private sent = ''
  private look: NodeJS.Timeout | null = null
  private later: NodeJS.Timeout | null = null
  private nonce = 0

  constructor(private gameRunning: () => boolean) {}

  /** Settings changed (or the app started). */
  set(wants: DiscordWants): void {
    this.wants = wants
    const run = wants.on && Boolean(appId())
    if (run && !this.look) {
      this.refused = false
      this.triedAt = 0
      this.look = setInterval(() => this.tick(), LOOK_MS)
      this.tick()
    } else if (!run && this.look) this.stop()
    else this.update()
  }

  onState(s: GameState): void {
    this.game = { ...s }
    if (this.look) this.update()
  }

  status(): DiscordStatus {
    if (!appId()) return 'unavailable'
    if (!this.look) return 'off'
    if (this.refused) return 'refused'
    if (!this.seenAt) return 'noGame'
    return this.ready ? 'shown' : 'noDiscord'
  }

  /** Closing the connection takes the status off the profile. */
  stop(): void {
    if (this.look) clearInterval(this.look)
    this.look = null
    this.seenAt = 0
    this.drop()
  }

  private tick(): void {
    if (!this.gameRunning()) {
      this.seenAt = 0
      this.drop()
      return
    }
    this.seenAt ||= Date.now()
    if (!this.sock && !this.refused && Date.now() - this.triedAt >= RETRY_MS) void this.open()
  }

  private async open(): Promise<void> {
    this.triedAt = Date.now()
    for (const path of addresses()) {
      const s = await new Promise<Socket | null>((done) => {
        const c = connect(path)
        c.once('connect', () => done(c))
        c.once('error', () => done(null))
      })
      if (!s) continue
      if (!this.look || !this.seenAt || this.sock) {
        s.destroy()
        return
      }
      this.listen(s)
      return
    }
  }

  private listen(s: Socket): void {
    this.sock = s
    let buf: Buffer = Buffer.alloc(0)
    const gone = (): void => {
      if (this.sock === s) this.drop()
    }
    s.on('error', gone)
    s.on('close', gone)
    s.on('data', (b: Buffer) => {
      buf = Buffer.concat([buf, b])
      while (buf.length >= 8 && this.sock === s) {
        const [op, len] = [buf.readUInt32LE(0), buf.readUInt32LE(4)]
        if (len > 1 << 20) return this.drop() // not Discord
        if (buf.length < 8 + len) return
        const body = buf.subarray(8, 8 + len).toString('utf8')
        buf = buf.subarray(8 + len)
        try {
          this.heard(op, JSON.parse(body || '{}'))
        } catch {
          return this.drop()
        }
      }
    })
    s.write(frame(OP.hello, { v: 1, client_id: appId() }))
  }

  private heard(op: number, m: { evt?: string; code?: number }): void {
    if (op === OP.ping) this.sock?.write(frame(OP.pong, m))
    else if (op === OP.close) {
      this.refused = m.code === 4000 // invalid client id
      this.drop()
    } else if (op === OP.message && m.evt === 'READY') {
      this.ready = true
      this.update()
    }
  }

  /** Sends the present state if it differs from what Discord has, not more often than it takes. */
  private update(): void {
    if (!this.ready || !this.sock || this.later) return
    const wait = this.sentAt + GAP_MS - Date.now()
    if (wait > 0) {
      this.later = setTimeout(() => {
        this.later = null
        this.update()
      }, wait)
      return
    }
    const activity = activityOf(this.game, this.game.startedAt ?? this.seenAt, this.wants.area)
    const text = JSON.stringify(activity)
    if (text === this.sent) return
    this.sent = text
    this.sentAt = Date.now()
    this.sock.write(frame(OP.message, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: String(++this.nonce) }))
  }

  private drop(): void {
    if (this.later) clearTimeout(this.later)
    this.later = null
    this.ready = false
    this.sent = ''
    const s = this.sock
    this.sock = null
    s?.destroy()
  }
}
