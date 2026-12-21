import type { TradeWhisper } from '../../../shared/types'

/** Chat lines for answering a trade whisper. Each button copies one; the player pastes it in game. */
export function replies(w: TradeWhisper): { label: string; text: string; title: string }[] {
  const who = w.who
  const item = w.buy?.item ?? 'it'
  return [
    { label: 'Invite', text: `/invite ${who}`, title: 'Invite them to your party' },
    { label: 'Trade', text: `/tradewith ${who}`, title: 'Ask them to trade' },
    { label: 'Wait', text: `@${who} One moment please, finishing a map`, title: 'Ask them to wait' },
    { label: 'Sold', text: `@${who} Sorry, ${item} is already sold`, title: 'Tell them it is gone' },
    { label: 'Thanks', text: `@${who} Thanks, good luck!`, title: 'Thank them' },
    { label: 'Kick', text: `/kick ${who}`, title: 'Remove them from your party' }
  ]
}
