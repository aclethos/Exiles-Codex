// The campaign bonus for the zone you're in, drawn over the game like its quest tracker (on the left).
// Nothing shows in zones without one, or once it's ticked off.
// Clicks pass through to the game, except on the check marks, which tick a bonus off.
// It's shown and hidden from the Play tab.
import { useLoad } from '../lib'
import { useFit } from './useFit'
import { useClickThrough } from './useClickThrough'
import { TrackerItem } from '../components/Tracker'
import { CAMPAIGN, zoneMatches } from '../../../shared/campaign'

export default function CampaignHud() {
  const game = useLoad(() => window.poe.game.state(), ['game:state'])
  const camp = useLoad(() => window.poe.campaign.progress(), ['campaign:changed', 'game:state'])
  const done = new Set(camp.data?.done ?? [])
  // Only what this zone gives; checked-off bonuses drop away.
  const list = CAMPAIGN.filter((c) => !done.has(c.id) && zoneMatches(c, game.data?.zone))
  const ref = useFit<HTMLDivElement>([game.data, camp.data])
  useClickThrough(true)
  const check = (id: string) => window.poe.campaign.toggle(camp.data?.character ?? '', id).then((r) => r.ok && camp.setData(r.data))

  return (
    <div ref={ref} className="qt qt-hud">
      {list.map((c) => (
        <TrackerItem key={c.id} title={c.reward} sub={`· Act ${c.act}`} lines={[`${c.zone}: ${c.task}`]} onCheck={() => check(c.id)} />
      ))}
    </div>
  )
}
