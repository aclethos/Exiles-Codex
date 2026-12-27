// Skill preview videos on Linux. The game's video player is a Windows library, so a small program of
// ours (vendor/linux/binkpipe.exe) runs it under the Proton that Steam installed for the game, and
// sends the pictures and sound back through a pipe. It has its own Wine folder: the game's is not touched.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { VideoAsk, VideoSay } from '../../shared/types'
import { protonWine } from './steam'

const HEAD = 24
const windows = (p: string): string => 'Z:' + p.replaceAll('/', '\\')

export class BinkPipe {
  private p: ChildProcessWithoutNullStreams | null = null
  private parts: Buffer[] = []
  private have = 0
  private id = 0 // the video asked for last; what is still coming from the one before is dropped
  private ready = false

  constructor(private game: string, private vendor: string, private prefix: string, private say: (m: VideoSay) => void) {}

  private start(): void {
    if (this.p) return
    const wine = protonWine()[0]
    if (!wine) throw new Error('The videos need Proton, which Steam installs with the game. It was not found on this PC.')
    const dll = join(this.game, 'bink2w64.dll')
    if (!existsSync(dll)) throw new Error("The game's video player (bink2w64.dll) is not in its folder")
    mkdirSync(this.prefix, { recursive: true })
    // an AppImage's own libraries are not for Wine
    const { LD_LIBRARY_PATH: _l, LD_PRELOAD: _p, ...env } = process.env
    const p = spawn(wine, [join(this.vendor, 'linux', 'binkpipe.exe'), windows(dll), windows(join(this.game, 'Art', 'Videos', 'SkillTutorials'))], {
      env: {
        ...env,
        WINEPREFIX: this.prefix,
        WINEDEBUG: '-all',
        WINEDLLOVERRIDES: 'mscoree=;mshtml=;winemenubuilder.exe=', // no first-run downloads, no menu entries
        WINESERVER: join(dirname(wine), 'wineserver')
      }
    })
    this.p = p
    this.ready = false
    p.stderr.resume()
    p.stdin.on('error', () => {})
    p.stdout.on('data', (b: Buffer) => this.read(b))
    const gone = (): void => {
      if (this.p !== p) return
      this.p = null
      this.parts = []
      this.have = 0
      if (this.id) this.say({ type: 'error', id: this.id, text: this.ready ? 'The video player stopped' : 'The video player could not be started with Proton' })
    }
    p.on('error', gone)
    p.on('exit', gone)
  }

  private read(b: Buffer): void {
    this.parts.push(b)
    this.have += b.length
    // joined only when a whole message is there: a picture comes in many pieces
    for (;;) {
      if (this.have < HEAD) return
      if (this.parts[0].length < HEAD) this.parts = [Buffer.concat(this.parts)]
      const h = this.parts[0]
      const size = HEAD + h.readUInt32LE(20)
      if (this.have < size) return
      const all = this.parts.length > 1 ? Buffer.concat(this.parts) : h
      this.have -= size
      this.parts = this.have ? [all.subarray(size)] : []
      this.message(all.readUInt32LE(0), all.readUInt32LE(4), all.readUInt32LE(8), all.readUInt32LE(12), all.readFloatLE(16), new Uint8Array(all.subarray(HEAD, size)))
    }
  }

  private message(type: number, id: number, a: number, b: number, ahead: number, data: Uint8Array): void {
    if (type === 4) this.ready = true
    else if (type === 3) this.say({ type: 'error', id: id || this.id, text: Buffer.from(data).toString('utf8') })
    else if (id !== this.id) return
    else if (type === 1) this.say({ type: 'frame', id, w: a, h: b, data })
    else if (type === 2) this.say({ type: 'sound', id, rate: a, channels: b, ahead, data })
  }

  private tell(line: string): void {
    this.p?.stdin.write(line + '\n')
  }

  heard(m: VideoAsk): void {
    if (m.type === 'play') {
      this.id = m.id
      if (!/^[\w' -]+\.bk2$/i.test(m.file)) throw new Error('Not a skill video')
      if (!existsSync(join(this.game, 'Art', 'Videos', 'SkillTutorials', m.file))) {
        this.tell('stop')
        throw new Error("This skill's video is not in the game's folder")
      }
      this.start()
      this.tell(`play ${m.id} ${m.file}`)
    } else if (m.type === 'pause') this.tell(`pause ${m.on ? 1 : 0}`)
    else if (m.type === 'drawn') this.tell('drawn')
    else {
      this.id = 0
      this.tell('stop')
    }
  }

  close(): void {
    this.id = 0
    this.p?.stdin.end()
    this.p?.stdout.destroy() // it may be waiting to write
    this.p = null
  }
}
