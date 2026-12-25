// Plays a skill's preview video on a canvas. The frames come from the video process (main/skills)
// through a message port, one at a time as they are drawn.
import { useEffect, useRef, useState } from 'react'
import { VideoSound } from './videoSound'
import type { VideoAsk, VideoSay } from '../../../shared/types'

export type VideoState = 'none' | 'loading' | 'playing' | 'paused' | 'error'

/** `volume`: 1 is as recorded, more is louder; the overlay's volume in Settings comes on top. */
export function useVideo(file: string | undefined, volume: number) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const port = useRef<MessagePort | null>(null)
  const id = useRef(0)
  const sound = useRef<VideoSound | null>(null)
  const [ready, setReady] = useState(0) // counts connections: the current video starts again on a new one
  const [state, setState] = useState<VideoState>('none')
  const [error, setError] = useState('')
  const [level, setLevel] = useState(1) // the overlay's volume
  const ask = (m: VideoAsk) => port.current?.postMessage(m)
  const fail = (text: string) => (setError(text), setState('error'))

  useEffect(() => {
    const s = (sound.current = new VideoSound())
    const read = () => void window.poe.settings.get().then((r) => r.ok && setLevel(r.data.soundVolume / 100))
    read()
    const offSettings = window.poe.on('settings:changed', read)
    const onPort = (e: MessageEvent) => {
      if (e.source !== window || e.data !== 'skills-video' || !e.ports[0]) return
      port.current?.close()
      const p = (port.current = e.ports[0])
      p.onmessage = (x) => {
        const m = x.data as VideoSay
        if (m.type === 'error') return void (m.id === id.current && fail(m.text))
        if (m.type === 'sound') return void (m.id === id.current && s.play(m))
        ask({ type: 'drawn' })
        const c = canvas.current
        if (m.id !== id.current || !c) return // the end of the video before
        if (c.width !== m.w || c.height !== m.h) [c.width, c.height] = [m.w, m.h]
        c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(m.data.buffer as ArrayBuffer, m.data.byteOffset, m.data.byteLength), m.w, m.h), 0, 0)
        setState((s) => (s === 'loading' ? 'playing' : s))
      }
      setReady((n) => n + 1)
    }
    const connect = () => window.poe.skills.connect().then((r) => !r.ok && fail(r.error))
    addEventListener('message', onPort)
    const off = window.poe.on('skills:videoEnded', () => {
      port.current = null
      fail('The video player stopped. Pick the skill again to restart it.')
    })
    void connect()
    return () => {
      removeEventListener('message', onPort)
      off()
      offSettings()
      port.current?.close()
      port.current = null
      s.close()
    }
  }, [])

  const play = () => {
    if (!file) return
    setState('loading')
    sound.current?.clear()
    if (port.current) ask({ type: 'play', id: ++id.current, file })
    else if (ready) void window.poe.skills.connect().then((r) => !r.ok && fail(r.error))
  }
  useEffect(() => {
    if (file) return play()
    id.current++
    ask({ type: 'stop' })
    sound.current?.clear()
    setState((s) => (s === 'error' && !ready ? s : 'none'))
  }, [file, ready])
  useEffect(() => sound.current?.volume(level * volume), [level, volume])

  const hold = (on: boolean) => (ask({ type: 'pause', on }), sound.current?.pause(on))
  // out of sight, it waits
  useEffect(() => {
    const on = () => state === 'playing' && hold(document.hidden)
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [state])

  const toggle = () => {
    if (state === 'error') return play()
    if (state !== 'playing' && state !== 'paused') return
    hold(state === 'playing')
    setState(state === 'playing' ? 'paused' : 'playing')
  }
  return { canvas, state, error, toggle }
}
