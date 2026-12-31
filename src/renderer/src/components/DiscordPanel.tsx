// Settings → Discord: show class, level and area on your Discord profile while playing. Saves as you go.
import { useEffect, useState } from 'react'
import { Section } from './Ui'
import type { DiscordStatus, Settings, SettingsPatch } from '../../../shared/types'

const SAYS: Record<DiscordStatus, string> = {
  unavailable: "This version of the overlay isn't registered with Discord yet, so this can't be switched on.",
  off: 'Off: nothing is sent to Discord.',
  noGame: 'On. It appears on your profile when Path of Exile 2 is running.',
  noDiscord: "On, but Discord isn't open. It connects by itself within half a minute of Discord starting.",
  refused: "Discord didn't accept this version of the overlay.",
  shown: 'On your Discord profile now.'
}

export default function DiscordPanel({ saved, save }: { saved: Settings; save: (p: SettingsPatch) => Promise<void> }) {
  const [st, setSt] = useState<DiscordStatus | null>(null)
  useEffect(() => {
    const load = () => void window.poe.discord.status().then((r) => r.ok && setSt(r.data))
    load()
    const timer = setInterval(load, 3000) // only while Settings is open
    return () => clearInterval(timer)
  }, [saved.discord])
  const off = st === null || st === 'unavailable'
  return (
    <Section title="Discord">
      <label className="field inline">
        <input type="checkbox" checked={saved.discord && !off} disabled={off} onChange={(e) => void save({ discord: e.target.checked })} />
        <span className="stat-label">Show my class, level and play time on Discord</span>
      </label>
      <label className="field inline">
        <input type="checkbox" checked={saved.discordArea} disabled={off || !saved.discord} onChange={(e) => void save({ discordArea: e.target.checked })} />
        <span className="stat-label">Show the area I'm in too</span>
      </label>
      {st && <span className="muted small">{SAYS[st]} </span>}
      <span className="muted small">Your character's name is never sent. Discord has to be open on this PC.</span>
    </Section>
  )
}
