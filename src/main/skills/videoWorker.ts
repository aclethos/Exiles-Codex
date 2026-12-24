// Runs in its own process (Electron utilityProcess): plays the game's own skill preview videos.
// They are Bink 2 files lying loose in the game's folder, which browsers can't play, so the player
// library the game ships beside them (bink2w64.dll) decodes them, as the game does. Both are only
// read from the player's own install; nothing is copied or written. The process ends when the skill
// browser closes, so no game file stays open.
//   argv: <game folder>
import { existsSync } from 'fs'
import { join } from 'path'
import type { VideoAsk, VideoSay } from '../../shared/types'

const game = process.argv.at(-1)!
const VIDEOS = join(game, 'Art', 'Videos', 'SkillTutorials')
const RGBA = 5 // BINKSURFACE32RA: bytes in the order a canvas takes them
const FULL = 32768 // volume 1.0
const MAX_WIDTH = 1000 // wider ones are halved: they show smaller than that

type Fn = (...a: unknown[]) => any
let bink: Record<'open' | 'error' | 'doFrame' | 'copy' | 'next' | 'wait' | 'close' | 'pause' | 'volume' | 'track', Fn> & { header: (p: unknown) => number[] }

function load(): void {
  if (bink) return
  const dll = join(game, 'bink2w64.dll')
  if (!existsSync(dll)) throw new Error("The game's video player (bink2w64.dll) is not in its folder")
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require('koffi')
  const lib = koffi.load(dll)
  bink = {
    open: lib.func('void* BinkOpen(const char* name, uint32_t flags)'),
    error: lib.func('const char* BinkGetError()'),
    doFrame: lib.func('int32_t BinkDoFrame(void* b)'),
    copy: lib.func('int32_t BinkCopyToBuffer(void* b, _Out_ uint8_t* dest, int32_t pitch, uint32_t height, uint32_t x, uint32_t y, uint32_t flags)'),
    next: lib.func('void BinkNextFrame(void* b)'),
    wait: lib.func('int32_t BinkWait(void* b)'),
    close: lib.func('void BinkClose(void* b)'),
    pause: lib.func('int32_t BinkPause(void* b, int32_t on)'),
    volume: lib.func('void BinkSetVolume(void* b, uint32_t track, int32_t volume)'),
    track: lib.func('uint32_t BinkGetTrackID(void* b, uint32_t index)'),
    header: (p) => koffi.decode(p, koffi.array('uint32_t', 7, 'Array'))
  }
  // sound through Windows; without a sound device the videos play silent
  lib.func('int32_t BinkSetSoundSystem(void* open, uintptr_t param)')(lib.symbol('BinkOpenDirectSound', 'void*'), 0)
}

let port: Electron.MessagePortMain | null = null
const say = (m: VideoSay): void => port?.postMessage(m)
let playing: { b: unknown; w: number; h: number; buf: Uint8Array; id: number } | null = null
let paused = false
let volume = 1
let waiting = 0 // frames the window hasn't drawn yet
let timer: NodeJS.Timeout | null = null

function stop(): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (playing) bink.close(playing.b)
  playing = null
  waiting = 0
}

/** Half the size, each point the average of two of its four. */
function halved(src: Uint8Array, w: number, h: number): Uint8Array {
  const a = new Uint32Array(src.buffer, src.byteOffset, w * h)
  const [W, H] = [w >> 1, h >> 1]
  const out = new Uint32Array(W * H)
  for (let y = 0, o = 0; y < H; y++)
    for (let x = 0, i = y * 2 * w; x < W; x++, i += 2) out[o++] = ((a[i] >>> 1) & 0x7f7f7f7f) + ((a[i + w + 1] >>> 1) & 0x7f7f7f7f)
  return new Uint8Array(out.buffer)
}

function step(): void {
  timer = null
  const p = playing
  if (!p || paused) return
  // Bink keeps the time (with the sound, when there is some); it goes back to the start by itself
  if (waiting < 3 && !bink.wait(p.b)) {
    bink.doFrame(p.b)
    bink.copy(p.b, p.buf, p.w * 4, p.h, 0, 0, RGBA)
    bink.next(p.b)
    const half = p.w > MAX_WIDTH
    waiting++
    say({ type: 'frame', id: p.id, w: half ? p.w >> 1 : p.w, h: half ? p.h >> 1 : p.h, data: half ? halved(p.buf, p.w, p.h) : p.buf })
  }
  timer = setTimeout(step, 2)
}

function play(id: number, file: string): void {
  stop()
  load()
  if (!/^[\w' -]+\.bk2$/i.test(file)) throw new Error('Not a skill video')
  const path = join(VIDEOS, file)
  if (!existsSync(path)) throw new Error("This skill's video is not in the game's folder")
  const b = bink.open(path, 0)
  if (!b) throw new Error(`The video could not be opened: ${bink.error() || 'unknown format'}`)
  const [w, h] = bink.header(b)
  playing = { b, w, h, buf: new Uint8Array(w * h * 4), id }
  setVolume()
  paused = false
  step()
}

function setVolume(): void {
  if (playing) bink.volume(playing.b, bink.track(playing.b, 0), Math.round(volume * FULL))
}

function heard(m: VideoAsk): void {
  if (m.type === 'drawn') waiting = Math.max(0, waiting - 1)
  else if (m.type === 'stop') stop()
  else if (m.type === 'volume') ((volume = Math.max(0, Math.min(1, m.volume))), setVolume())
  else if (m.type === 'pause') {
    paused = m.on
    if (playing) bink.pause(playing.b, m.on ? 1 : 0)
    if (!m.on && !timer) step()
  } else if (m.type === 'play') {
    try {
      volume = Math.max(0, Math.min(1, m.volume))
      play(m.id, m.file)
    } catch (e) {
      stop()
      say({ type: 'error', id: m.id, text: (e as Error).message })
    }
  }
}

process.parentPort.on('message', (e) => {
  stop()
  port = e.ports[0]
  port.on('message', (x) => heard(x.data as VideoAsk))
  port.start()
})
