import { useCallback, useEffect, useState } from 'react'
import type { PoeEvent, Result } from '../../shared/types'

export function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error)
  return r.data
}

/** Load data through the bridge; reloads on the given events. */
export function useLoad<T>(fn: () => Promise<Result<T>>, events: PoeEvent[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    setLoading(true)
    const r = await fn()
    if (r.ok) {
      setData(r.data)
      setError(null)
    } else setError(r.error)
    setLoading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    reload()
    const offs = events.map((e) => window.poe.on(e, reload))
    return () => offs.forEach((off) => off())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload])

  return { data, error, loading, reload, setData }
}

/** "Metadata/Items/Gems/SkillGemViperStrike" -> "Viper Strike" */
export function gemName(id: string): string {
  const tail = id.split('/').pop() ?? id
  return tail
    .replace(/^(SkillGem|SupportGem)/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
}

/** "Viper Strike" -> "Metadata/Items/Gems/SkillGemViperStrike" */
export function gemId(name: string, support = false): string {
  const pascal = name.replace(/[^a-zA-Z0-9 ]/g, '').split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('')
  return `Metadata/Items/Gems/${support ? 'SupportGem' : 'SkillGem'}${pascal}`
}

export function ago(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000)
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

/** Show an exalted amount in divines once it's worth at least one. */
export function money(exalted: number, divineInExalted: number): string {
  if (divineInExalted > 0 && Math.abs(exalted) >= divineInExalted) {
    const d = exalted / divineInExalted
    return `${Math.abs(d) >= 1000 ? `${fmt(d / 1000, 1)}k` : fmt(d, Math.abs(d) < 10 ? 2 : 1)} div`
  }
  return `${fmt(exalted, Math.abs(exalted) < 1 ? 3 : Math.abs(exalted) < 10 ? 2 : 0)} ex`
}

export const fmt =(n: number, digits = 1) => n.toLocaleString(undefined, { maximumFractionDigits: digits })
