// Plays a skill's preview video on a canvas. The frames come from the video process (main/skills)
// through a message port, one at a time as they are drawn.
import { useEffect, useRef, useState } from 'react'
import type { VideoAsk, VideoSay } from '../../../shared/types'

export type VideoState = 'none' | 'loading' | 'playing' | 'paused' | 'error'

export function useVideo(file: string | undefined, sound: boolean) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const port = useRef<MessagePort | null>(null)
  const id = useRef(0)
  const [ready, setReady] = useState(0) // counts connections: the current video starts again on a new one
  const [state, setState] = useState<VideoState>('none')
  const [error, setError] = useState('')
  const [level, setLevel] = useState(1) // the game's own volume
  const volume = sound ? level : 0
  const ask = (m: VideoAsk) => port.current?.postMessage(m)
  const fail = (text: string) => (setError(text), setState('error'))

  useEffect(() => {
    void window.poe.ui.soundVolume().then((v) => v.ok && setLevel(v.data))
    const onPort = (e: MessageEvent) => {
      if (e.source !== window || e.data !== 'skills-video' || !e.ports[0]) return
      port.current?.close()
      const p = (port.current = e.ports[0])
      p.onmessage = (x) => {
        const m = x.data as VideoSay
        if (m.type === 'error') return void (m.id === id.current && fail(m.text))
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
      port.current?.close()
      port.current = null
    }
  }, [])

  const play = () => {
    if (!file) return
    setState('loading')
    if (port.current) ask({ type: 'play', id: ++id.current, file, volume })
    else if (ready) void window.poe.skills.connect().then((r) => !r.ok && fail(r.error))
  }
  useEffect(() => {
    if (file) return play()
    id.current++
    ask({ type: 'stop' })
    setState((s) => (s === 'error' && !ready ? s : 'none'))
  }, [file, ready])
  useEffect(() => void ask({ type: 'volume', volume }), [volume])

  // out of sight, it waits
  useEffect(() => {
    const on = () => state === 'playing' && ask({ type: 'pause', on: document.hidden })
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [state])

  const toggle = () => {
    if (state === 'error') return play()
    if (state !== 'playing' && state !== 'paused') return
    ask({ type: 'pause', on: state === 'playing' })
    setState(state === 'playing' ? 'paused' : 'playing')
  }
  return { canvas, state, error, toggle }
}
