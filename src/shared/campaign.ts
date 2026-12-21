// Permanent character bonuses from the 1.0 campaign (Acts 1-6), for the Play tab checklist.
// Checked against several 1.0 campaign guides in December 2026; the in-game Passive Skill screen
// also lists every character bonus collected so far.

export interface CampaignReward {
  id: string
  act: number
  zone: string // as the game names the zone, so the current zone can be highlighted
  task: string
  reward: string
  points?: number // weapon set passive points
  spirit?: number
  res?: number // % to one elemental resistance
}

export const CAMPAIGN: CampaignReward[] = [
  { id: 'a1-beira', act: 1, zone: 'Clearfell', task: 'Kill Beira of the Rotten Pack, use the Head of the Winter Wolf', reward: '+10% Cold Resistance', res: 10 },
  { id: 'a1-crowbell', act: 1, zone: 'The Hunting Grounds', task: 'Kill Crowbell in the pit arena side area', reward: '+2 passive points', points: 2 },
  { id: 'a1-mists', act: 1, zone: 'Freythorn', task: 'Light the Ritual Altars, kill the King in the Mists, use the Gembloom Skull', reward: '+30 Spirit', spirit: 30 },
  { id: 'a1-lute', act: 1, zone: 'Ogham Farmlands', task: "Find Una's Lute in a hut and bring it to Una", reward: '+2 passive points', points: 2 },
  { id: 'a1-candlemass', act: 1, zone: 'Ogham Manor', task: "Read the Psalm of Madness, kill Candlemass, use Candlemass' Essence", reward: '+20 maximum Life' },
  { id: 'a2-kabala', act: 2, zone: 'Keth', task: 'Kill Kabala, Constrictor Queen in her pit', reward: '+2 passive points', points: 2 },
  { id: 'a2-letter', act: 2, zone: 'Deshar', task: 'Take the Final Letter from Fallen Dekhara to Shambrin', reward: '+2 passive points', points: 2 },
  { id: 'a2-sisters', act: 2, zone: 'The Spires of Deshar', task: 'Pray at the Sisters of Garukhan shrine', reward: '+10% Lightning Resistance', res: 10 },
  { id: 'a2-relics', act: 2, zone: 'The Valley of the Titans', task: 'Place both clan relics on the Relic Altar', reward: '+1 Charm Slot and a charm bonus of your choice' },
  { id: 'a3-silverfist', act: 3, zone: 'Jungle Ruins', task: 'Kill Mighty Silverfist', reward: '+2 passive points', points: 2 },
  { id: 'a3-venom', act: 3, zone: 'The Venom Crypts', task: 'Bring the Corpse-snake Venom to Servi', reward: 'Stun, ailment threshold or mana regen (your pick)' },
  { id: 'a3-ignagduk', act: 3, zone: 'The Azak Bog', task: 'Kill Ignagduk, the Bog Witch, use the Gemrot Skull', reward: '+30 Spirit', spirit: 30 },
  { id: 'a3-blackjaw', act: 3, zone: "Jiquani's Machinarium", task: "Open Blackjaw's room with a Small Soul Core, kill him, use the Flame Core", reward: '+10% Fire Resistance', res: 10 },
  { id: 'a3-heart', act: 3, zone: 'Aggorat', task: 'Put a Sacrificial Heart on the Blood Sacrifice altar (in the past)', reward: '+2 passive points', points: 2 },
  { id: 'a4-omniphobia', act: 4, zone: "Journey's End", task: 'Kill Omniphobia, Fear Manifest, then talk to Tujen', reward: '+2 passive points', points: 2 },
  { id: 'a4-yama', act: 4, zone: 'Halls of the Dead', task: "Kill Yama the White, give his Silver Coin to Navali, meet Hinekora", reward: '+2 passive points', points: 2 },
  { id: 'a4-tattoos', act: 4, zone: 'Halls of the Dead', task: 'Pass the three Tests of Strength', reward: 'Three tattoos: attributes or resistances' },
  { id: 'a4-silent', act: 4, zone: 'Eye of Hinekora', task: 'Find the Silent Hall near the end of the zone', reward: '+5% maximum Mana' },
  { id: 'a4-justice', act: 4, zone: 'Abandoned Prison', task: 'Visit the Goddess of Justice in the Chapel', reward: '30% increased Life or Mana flask recovery' },
  { id: 'a4-shark', act: 4, zone: 'Whakapanu Island', task: 'Kill the Great White One, bring the Shark Fin to Kaimana', reward: "Kaom's or Rakiata's Lesson (defences)" },
  { id: 'a5-vial', act: 5, zone: 'The Cisterns', task: 'Destroy the Roach Nests, drink the Mysterious Vial from Elwynian', reward: '5% increased maximum Life' },
  { id: 'a5-thrax', act: 5, zone: 'The Grand Arena', task: 'Kill Thrax, then take the Book of Specialisation from Cedrus or Elwynian', reward: '+2 passive points', points: 2 },
  { id: 'a5-blight', act: 5, zone: 'Blighted Crypt', task: 'Destroy the Heart of the Blight, use the Gemcrust Skull', reward: '+40 Spirit', spirit: 40 },
  { id: 'a5-armando', act: 5, zone: 'Den of Pleasure', task: 'Kill Armando, the Showman, read his Book of Specialisation', reward: '+2 passive points', points: 2 },
  { id: 'a6-oriana', act: 6, zone: "Oriana's Dream", task: 'Kill Oriana, the Fractured', reward: '+2 passive points', points: 2 },
  { id: 'a6-doryani', act: 6, zone: 'The Ziggurat Refuge', task: 'Talk to Doryani after killing the Beast', reward: '+2 passive points', points: 2 }
]

const norm = (z: string) => z.toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]/g, '')

export function zoneMatches(reward: CampaignReward, zone: string | undefined): boolean {
  return Boolean(zone) && norm(reward.zone) === norm(zone!)
}

/** The act of a campaign area id from the log ("G3_10_Airlock" -> 3). */
export function actOfArea(areaId: string | undefined): number | null {
  const m = areaId?.match(/^G(\d)_/)
  return m ? Number(m[1]) : null
}
