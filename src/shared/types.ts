// Types shared by the main process, preload bridge and renderer.

import type { LabelStyle } from './filterModel'
import type { Keys, PadBinds } from './binds'
import type { BestJewels, Faction, Goal, Power, TimelessFixes } from './timeless'
import type { SavedSearch, SearchData } from './searchText'
export type Result<T> = { ok: true; data: T } | { ok: false; error: string }

// ---- .build files (BuildPlanner folder). Format observed from Mobalytics exports. ----
export type LevelInterval = [number, number]

export interface BuildSkill {
  id: string // e.g. Metadata/Items/Gems/SkillGemViperStrike
  level_interval?: LevelInterval
  support_skills?: { id: string; [k: string]: unknown }[]
  [k: string]: unknown
}

export interface BuildSlot {
  inventory_id: string // Weapon1, Offhand2, Helm, ...
  additional_text?: string
  unique_name?: string
  level_interval?: LevelInterval
  slot_x?: number
  slot_y?: number
  [k: string]: unknown
}

export interface BuildFile {
  name: string
  author?: string
  link?: string
  description?: string
  ascendancy?: string // e.g. Monk3
  passives?: { id: string; [k: string]: unknown }[]
  skills?: BuildSkill[]
  inventory_slots?: BuildSlot[]
  [k: string]: unknown
}

// ---- Passive tree (layout from Path of Building's PoE2 tree data) ----
export type TreeNodeKind = 'normal' | 'notable' | 'keystone' | 'jewel' | 'attribute' | 'classStart' | 'ascStart'

export interface TreeNodeView {
  h: number // node number (Maxroll / PoB "skill")
  id: string // .build id, e.g. "energy_shield15"
  name: string
  x: number
  y: number
  kind: TreeNodeKind
  stats: string[]
  asc?: string // ascendancy internal id, e.g. "Ranger1"; absent for the main tree
  ws?: boolean // weapon-set points only
  /** Different name/stats for some classes or ascendancies (keyed by class or ascendancy name). */
  options?: Record<string, { name: string; stats: string[]; icon?: string }>
  /** Art, as names in the app's own atlas (assets/game/tree/atlas.json). */
  icon?: string
  frame?: [string, string, string] // allocated, on the path, not allocated; absent = the usual frame for its kind
  fx?: string // pattern that lights up behind it
  flavour?: string
  start?: string // class whose starting point it opens (Pathfinder's Path of the Sorceress)
  choice?: number // the passive that offers it as one of several, of which only one can be had
  needs?: number[] // only on the tree while all of these are allocated (Oracle's hidden passives)
  socket?: boolean // a notable that also holds a jewel (Lich)
  granted?: number // a socket opened by something else: 1-5 by the Voices jewel, 0 by gear ("Allocates …")
}

/** What a jewel is and does, read by Path of Building. */
export interface JewelInfo {
  ok: boolean
  name: string
  base: string
  rarity: string // "RARE", "UNIQUE"…
  subType?: string // "Radius" (Time-Lost) or "Timeless"
  limit?: number
  lines: string[]
  unknown: string[] // lines Path of Building doesn't count
  radius?: { inner: number; outer: number } // tree units; inner is above 0 for a ring
  free?: boolean // passives in the radius need no connection (Controlled Metamorphosis)
  around?: string[] // keystones (lower case) the radius is around, instead of the socket (From Nothing)
  start?: string // class whose starting point it opens (Split Personality)
  conquered?: { by: 'kalguur' | 'abyss'; keystone?: JewelPassive; small?: JewelPassive; attribute?: string; notables: Record<string, JewelPassive> } // notables: every one a notable can become, by id
}
export interface JewelPassive {
  name: string
  stats: string[]
  icon: string
}
/** A build's jewels, and where they sit on the tree. */
export interface BuildJewels {
  items: { slot: string; text: string }[]
  sockets: Record<string, string> // passive id -> jewel slot
  gear: string[] // items that allocate a passive
  open: string[] // sockets the build has now, the tree window's unsaved changes included
}

/** What an attribute passive can grant. */
export interface TreeAttribute {
  name: string // "Strength"
  stats: string[]
  icon: string
  needs?: number[] // any one of these allocated unlocks it (Pathfinder's Traveller's Wisdom)
}

/** A pattern drawn behind a cluster; it lights up when one of its passives is allocated. */
export interface TreeImage {
  x: number
  y: number
  fx: string
  of: number[]
  needs?: number[]
}

export interface TreeEdge {
  a: number
  b: number
  planned?: boolean // the game draws it in its second line style
  arc?: { r: number; sweep: 0 | 1 } // drawn along an orbit instead of a straight line
}

export interface TreeAscendancy {
  id: string // internal id used in .build files, e.g. "Ranger1"
  name: string // e.g. "Deadeye"
  className: string // e.g. "Ranger"
  start: number // node number of its start node
}

export interface TreeLayout {
  version: string
  nodes: TreeNodeView[]
  edges: TreeEdge[]
  classes: { name: string; root: number }[]
  ascendancies: TreeAscendancy[]
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
  attributes: TreeAttribute[]
  images: TreeImage[]
}

/** User-made categories per base class, and which category each build file is in. */
export interface BuildCategories {
  byClass: Record<string, string[]> // "Duelist" -> ["Bleed", "Poison"]
  assign: Record<string, string> // build file -> category name (within its class)
}

// ---- Skill and support gems (from RePoE's export of the game data) ----
export interface GemInfo {
  id: string // as .build files use it, e.g. "Metadata/Items/Gems/SkillGemPerforate"
  name: string
  color: 'r' | 'g' | 'b' | 'w'
  kind: 'active' | 'spirit' | 'support'
  /** Active/spirit: skill types of the skills it grants (Attack, Melee, Strike…). */
  types?: string[]
  /** Support: postfix type expressions, read the way the game reads them. */
  allowed?: string[]
  excluded?: string[]
  added?: string[]
  family?: string // tiers of one support share a family (Brutality I / II / Pure Brutality)
  /** The uncut gem level that makes it: supports 1–5, skills 1–14; absent when no uncut gem does. */
  tier?: number
  /** Skills no uncut gem makes: granted by unique items only, or by an ascendancy. */
  from?: 'unique' | 'ascendancy'
  /** Nothing in the current game gives it: known, so old builds still show it, but not offered. */
  gone?: boolean
  lineage?: boolean
}

export interface GemData {
  version: string
  /** layout of the saved list (see gems.ts) */
  format?: number
  skills: GemInfo[]
  supports: GemInfo[]
  ascendancies: { id: string; name: string; className: string }[]
}

export interface BuildImportResult {
  builds: BuildSummary[] // a Maxroll planner gives one per profile (Campaign, Maps, Endgame…)
  notes: string[]
}

export interface BuildSummary {
  file: string
  name: string
  author?: string
  ascendancy?: string
  link?: string
  passiveCount: number
  skillCount: number
  mtime: number
  size: number
  error?: string
}

// ---- DPS simulator: Path of Building's engine on a build, with gear kept beside the .build ----

/** PoB's gear slot names, in the order the simulator shows them. */
export const SIM_SLOTS = ['Weapon 1', 'Weapon 2', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring 1', 'Ring 2', 'Belt', 'Flask 1', 'Flask 2', 'Charm 1', 'Charm 2', 'Charm 3', 'Weapon 1 Swap', 'Weapon 2 Swap'] as const

/** <build>.sim.json, next to <build>.build. The game only reads .build files, so it ignores this one. */
export interface SimFile {
  version: 1
  level: number
  className?: string // only needed when the build has no ascendancy
  gemLevel: number // skill gems
  gemQuality: number
  mainSkill?: number // which skill and part, numbered by skillEntries in headless.lua; empty = the strongest
  buffs?: Record<string, boolean> // buff skills the player ticked or unticked, by name; the rest keep their default
  items: Record<string, string> // PoB slot name -> item text as the game copies it (Ctrl+C)
  /** What each attribute passive grants, by .build passive id. The game's own file has no place for it. */
  attributes?: Record<string, string>
  /** Which jewel is in which socket of the tree: .build passive id -> "Jewel 1". */
  sockets?: Record<string, string>
  /** A whole build pasted from Path of Building or PoB Redux, used instead of the above when "use" is on. */
  pob?: { xml: string; name: string; use: boolean; at: number }
}

export interface SimSkill {
  index: number
  label: string
  enabled: boolean
  active: boolean
  dps?: number
  problem?: string
}

/** Another skill in the build whose buff changes the main skill's damage. */
export interface SimBuff {
  name: string
  on: boolean
  charges: ('Power' | 'Frenzy' | 'Endurance')[] // counted at maximum while it's on
}

export interface SimResult {
  /** worked out with the tree window's unsaved changes */
  draft?: boolean
  source: 'build' | 'pob'
  name: string
  level: number
  className?: string
  ascendancy?: string
  mainSkill: number
  problem?: string
  skills: SimSkill[]
  buffs?: SimBuff[]
  stats: Record<string, number>
  warnings: string[]
  ms: number
  spirit?: SimSpirit
}

export interface SimBase {
  name: string
  type: string
  /** armour and shields: the attributes it's for, "Str", "Str/Dex"… */
  attr?: string
  subType?: string
  level: number
  implicit?: string
}

export interface SimModTier {
  id: string
  level: number
  affix?: string
  lines: string[] // e.g. "+(10-19) to maximum Life"
}

export interface SimModGroup {
  key: string
  type: 'Prefix' | 'Suffix'
  group: string
  label: string
  tiers: SimModTier[] // best first
}

export interface SimItemCheck {
  ok: boolean
  name?: string
  rarity?: string
  base?: string
  unknown?: string[]
}

/** An affinity of Pale Sovereign's Demand: bonus n needs n equipped items with a modifier of its tag. */
export interface Affinity {
  name: string // "moderate elusion affinity"
  tag: string // "evasion"
  lines: string[]
}
export interface AffinityMod {
  line: string
  tags: string // space between them
  known: boolean // false: not in the game data, so its tags are unknown
}
export interface AffinityInfo {
  list: Affinity[]
  items: { ok: boolean; mods: AffinityMod[] }[] // one per text asked for
}

export interface SimSpirit {
  /** Spirit the character has (level, quest rewards counted by PoB, gear in the simulator). */
  total?: number
  /** Spirit all the build's persistent skills reserve together. */
  required: number
  list: { name: string; cost: number }[]
}

export interface SimUnique {
  name: string
  base: string
  type: string
  text: string
}

// ---- Item filters ----
/** How a filter shows three well-known orbs, for its row in the list. */
export interface FilterSample {
  text: string
  style: LabelStyle
}
export interface FilterSummary {
  file: string
  sample: FilterSample[]
  neversink?: { level: string; style: string; version: string } // from the file's own header
  size: number
  mtime: number
  active: boolean
}

export interface FilterBlock {
  line: number
  kind: 'Show' | 'Hide' | 'Minimal'
  comment?: string
}

/** User-named folders: folder names in order, and which item (file or online id) sits in which. */
export interface FolderSet {
  folders: string[]
  assign: Record<string, string>
}
export interface FilterFolders {
  local: FolderSet
  online: FolderSet
}

/** A filter followed on pathofexile.com, as the game caches it in OnlineFilters/. */
export interface OnlineFilterSummary {
  id: string
  name: string
  sample: FilterSample[]
  version?: string
  updated?: string
  size: number
  active: boolean
}

/** One row of the official "Popular Item Filters" ladder. */
export interface LadderEntry {
  rank: number
  name: string
  author: string
  version: string
  followers: number
  copies: number
  url: string
  neversink?: string // strictness key, e.g. "2-SEMI-STRICT", when it's one of NeverSink's
}

/** NeverSink's strictness levels, from showing the most to hiding the most. */
export const NEVERSINK_LEVELS = [
  ['0-SOFT', 'Soft'],
  ['1-REGULAR', 'Regular'],
  ['2-SEMI-STRICT', 'Semi-Strict'],
  ['3-STRICT', 'Strict'],
  ['4-VERY-STRICT', 'Very Strict'],
  ['5-UBER-STRICT', 'Uber Strict'],
  ['6-UBER-PLUS-STRICT', 'Uber Plus']
] as const

export const NEVERSINK_STYLES = ['Default', 'Aura', 'Cobalt', 'CustomSounds', 'DarkMode', 'Mythic', 'Nebula', 'SunPrism', 'Vaal', 'Zen'] as const
export type NeverSinkStyle = (typeof NEVERSINK_STYLES)[number]

/** Item bases for the loot preview (from the game data). */
export interface ItemBase {
  name: string
  cls: string // filter class name, e.g. "Body Armours"
  drop: number
  w: number
  h: number
  armour?: number
  evasion?: number
  es?: number
  stack?: number
}

/** The newest problem in the crash log, if there is one. */
export interface CrashLogStatus {
  last?: { at: string; what: string }
}

// ---- Hideout layouts (.hideout files) ----
export interface HideoutSummary {
  file: string
  name: string
  mtime: number
  base: string // the hideout it was made in; the game only imports it there
  music?: string
  decorations: { name: string; count: number }[]
  total: number
  error?: string
}
export interface HideoutImport extends HideoutSummary {
  already?: boolean // the same layout was there before
}

// ---- Settings (public view: secrets are never sent to the renderer) ----
export interface Settings {
  hotkey: string // opens and closes the overlay, anywhere
  keys: Partial<Keys> // the app's other keys, where changed (shared/binds.ts)
  padButtons: Partial<PadBinds> // controller buttons, where changed
  hideOnBlur: boolean
  importHideouts: boolean // copy .hideout files that land in Downloads into the game's folder
  importDownloads: boolean // copy .build files that land in Downloads into BuildPlanner
  league: string
  accountName: string
  gameDocsDir: string
  logPath: string // game's logs\Client.txt; empty = find it automatically
  priceCheck: boolean // show the price popup when an item is copied with Ctrl+C in game
  wealthCapture: boolean // record copied stacks (Ctrl+C) into Wealth
  wealthQuiet: boolean // while recording, Ctrl+C records stacks without opening the price popup
  discord: boolean // show class, level and area on your Discord profile while playing
  discordArea: boolean // the area too
  whisperAlerts: boolean // pop up a card for trade whispers
  dangerMods: string[] // waystone mod text to warn about (case-insensitive, part of the line is enough)
  searches: SavedSearch[] // Search Builder: the searches saved on the Play tab
  uiSounds: boolean // play the game's interface sounds on clicks and window opens
  soundOpen: string // sound ids from assets/game/sounds; '' = none
  soundClose: string
  soundTab: string
  soundClick: string
  soundSettings: string // the gear (the game's Options button)
  soundVolume: number // 0..100: everything the overlay plays, apart from the game's own volume
  soundLevels: Partial<Record<SoundSlot, number>> // 0..100 per sound
  gamepad: boolean // drive the companion with an Xbox controller
  gamepadGuide: boolean // the Guide (home) button opens and closes the companion
  gamepadPriceCheck: boolean // in game, the left stick click copies the selected item (Ctrl+C) to price it
  gamepadGameBar: boolean // while running, turn off Game Bar's own controller button (restored on quit)
}

export type SoundSlot = 'soundOpen' | 'soundClose' | 'soundTab' | 'soundClick' | 'soundSettings'

/** 'unavailable': this version has no Discord application; 'refused': Discord doesn't know it. */
export type DiscordStatus = 'unavailable' | 'off' | 'noGame' | 'noDiscord' | 'refused' | 'shown'

export type SettingsPatch = Partial<Settings>

// ---- Game cursor (from the game's config) ----
export interface GameCursor {
  id: string // WindowCursors id, e.g. Default, HighContrast, ContrastGreenArmour
  file: string // image base name under assets/game/cursors
  px: number // drawn size in CSS px
  hover: boolean // cursor_hover_image_enabled
  pressed: boolean // cursor_pressed_image_enabled
  found: boolean // false when the config file couldn't be read
}

// ---- Endgame castles (GGG public feed) ----
export interface Castle {
  index: number
  x: number
  y: number
  faction: string
  account: string
  strength: number // relative_strength, 0..1
  commanders: number
  captured: number // ms epoch
  adjacent: number[]
  flags: string[]
}

export interface CastleMap {
  league: string
  fetchedAt: number
  lastUpdate: number // feed's meta.last_update, ms epoch
  castles: Castle[]
}

// ---- Economy (poe.ninja) ----
export interface NinjaLeague {
  name: string
  displayName: string
  hardcore: boolean
  current: boolean
}

export interface EconomyCategory {
  type: string // poe.ninja "type" param, e.g. Currency, Ritual (= Omens), UniqueArmours
  label: string
  source: 'exchange' | 'stash'
}

export interface PriceLine {
  id: string
  name: string
  baseType?: string // uniques only
  variant?: string // e.g. "Temporalis Runemastered Silk Robe"
  corrupted?: boolean
  category: string
  primaryValue: number // in PriceTable.primary (divine)
  exaltedValue: number
  icon?: string
  change: number | null // 7-day % change
  volume?: number // exchange volume, or listing count for uniques
}

export interface PriceTable {
  league: string
  type: string
  fetchedAt: number
  primary: string // currency the values are quoted in, normally "divine"
  exaltedPerPrimary: number
  divineInExalted: number
  lines: PriceLine[]
}

// ---- Wealth ----
export interface ValuedItem {
  name: string
  qty: number
  each: number // exalted
  total: number // exalted
  tab: string
  icon?: string
}

export interface WealthSnapshot {
  ts: number
  league: string
  totalExalted: number
  divineInExalted: number
  tabs: { name: string; value: number; items: number }[]
  topItems: ValuedItem[]
  unpriced: number // item stacks we found no price for
  note?: string
}

export interface Holding {
  item: string
  qty: number
  source: string // 'stash:Stash'
  base?: string // base type, for uniques (poe.ninja prices them by name + base)
  updatedAt: number
}

/** One stack from a public stash tab, as the browser extension sends it. */
export interface PublicItem {
  stash: string
  name: string // unique name, or the type line for currency etc.
  base?: string
  qty: number
  // Where it sits in its stash tab (from the trade listing), for the stash price overlay.
  x?: number
  y?: number
  w?: number
  h?: number
}

// ---- Stash price overlay ----
export interface StashCell {
  tab: string
  name: string
  base?: string
  qty: number
  x: number
  y: number
  w: number
  h: number
  each?: number // exalted
  total?: number
}
export interface StashLayout {
  league: string
  syncedAt: number | null
  tabs: string[]
  cells: StashCell[]
  divineInExalted: number
}
export interface StashOverlayPrefs {
  tab: string
  grid: 12 | 24
  minValue: number // hide labels under this many exalted
}

// ---- Game log (logs/Client.txt) ----
export interface GameState {
  logPath: string | null
  logError?: string
  zone?: string
  areaId?: string
  areaLevel?: number
  enteredAt?: number
  startedAt?: number // when the game was started
  character?: string
  charClass?: string
  level?: number
}

/** One trade listing for the price popup's quick search. */
export interface QuickListing {
  amount: number | null
  currency: string
  /** when it was listed (ms) */
  indexed: number
  seller: string
  online: boolean
  ilvl?: number
  corrupted: boolean
}
export interface QuickResult {
  total: number
  listings: QuickListing[]
  /** the same search on the trade site */
  url: string
}

/** A name seen levelling up in the game log; "mine" once the player picked it (or ticked bonuses for it). */
export interface CharacterInfo {
  name: string
  mine: boolean
  charClass: string
  level: number
}

export interface TradeWhisper {
  id: string
  ts: number
  dir: 'from' | 'to'
  who: string
  text: string
  buy?: { item: string; price?: string; league?: string; tab?: string; left?: number; top?: number }
}

export interface PlaySession {
  start: number
  end?: number
  lastActive: number
  maps: number
  mapMs: number
  seeds: string[] // map instances already counted
  inMapSince?: number
  startWealth?: { ts: number; total: number }
  endWealth?: { ts: number; total: number }
}
export interface SessionInfo {
  current: PlaySession | null
  past: PlaySession[]
  latestWealth?: { ts: number; total: number }
  divineInExalted?: number
}

// ---- Campaign checklist ----
export interface CampaignProgress {
  character: string // whose ticks these are ('' before the log names a character)
  done: string[]
  characters: string[]
}

// ---- Price check popup ----
export interface TradeStat {
  id: string
  text: string // the mod line as copied
  value?: number
  kind: string // explicit, implicit, rune, enchant, ...
}
export interface PriceCheckItem {
  text: string // the copied text
  name?: string
  base: string
  cls: string
  rarity: string // as copied: Normal, Magic, Rare, Unique, Currency, Gem ...
  ilvl: number
  stack?: number
  /** Set when Record stacks is on and this copy was saved to Wealth. */
  recorded?: { qty: number; prev?: number }
  quality?: number
  gemLevel?: number
  waystoneTier?: number
  corrupted: boolean
  mods: string[]
  props: string[] // waystone/item property lines (Item Quantity: +40% ...)
  stats: TradeStat[]
  danger: string[] // mod lines that matched dangerMods
  isMap: boolean
  filter?: FilterMatchInfo
  league: string
}
export interface FilterMatchInfo {
  file: string
  online: boolean
  vis: 'Show' | 'Hide' | 'Default'
  rule?: string // label of the deciding rule
  ours: boolean // a quick rule made by the companion decides it
  size?: number
}
export interface ItemPrice {
  each: number // exalted
  total: number
  divineInExalted: number
  change: number | null
  volume?: number
  matched: string
  icon?: string
}
export type FilterQuickAction = 'hide' | 'highlight' | 'show' | 'undo'

// ---- Build guide overlay ----
export interface GuidePrefs {
  build: string // build file
}


// ---- Bridge exposed on window.poe ----
export interface UpdateStatus {
  state: 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error'
  current: string
  kind: 'installed' | 'portable' | 'dev' // only the installed copy can update itself
  latest?: string
  url?: string
  notes?: string
  percent?: number
  error?: string
}

/** The gem qualities the skill browser shows, in %. */
export const SKILL_QUALITY = [0, 5, 10, 15, 20]
/** One heading of a skill's tooltip (a skill can have several parts), at levels 1 to 20. */
export interface SkillPart {
  head: string
  desc: string // may hold the game's keyword links: [Poison] or [Poison|Poisoned]
  levels: { facts: [string, string][]; lines: string[] }[]
  quality: string[][] // the bonus lines at each of SKILL_QUALITY; empty when quality does nothing here
}
export interface BookSkill {
  id: string
  name: string
  tier: number
  weapons: string[] // the game's gemcutting groups ("Bow", "Occult"); each belongs to a class
  spirit: boolean // cut from uncut spirit gems
  tags: string[]
  needs: string[] // Str, Dex, Int
  video?: string // file in the game's Art/Videos/SkillTutorials
  art?: string // still picture (assets/game/gemcut/art)
  parts: SkillPart[]
}
export interface SkillBook {
  format: number
  skills: BookSkill[]
}
/** Between the skill browser and its video process. */
export type VideoAsk = { type: 'play'; id: number; file: string } | { type: 'pause'; on: boolean } | { type: 'drawn' } | { type: 'stop' }
export type VideoSay = { type: 'frame'; id: number; w: number; h: number; data: Uint8Array }
  /** 16-bit sound; `ahead`: seconds until its moment in the picture */
  | { type: 'sound'; id: number; rate: number; channels: number; ahead: number; data: Uint8Array }
  | { type: 'error'; id: number; text: string }

export type PoeEvent =
  | 'skills:videoEnded'
  | 'update:status'
  | 'builds:changed'
  | 'tree:saved'
  | 'tree:draft'
  | 'sim:changed'
  | 'timeless:changed' // a correction, or a build's jewel changed from the tree window (payload: { file? })
  | 'filters:changed'
  | 'filters:closed' // an editor window closed
  | 'skills:closed'
  | 'overlay:shown'
  | 'holdings:changed'
  | 'game:state'
  | 'game:whisper' // payload: TradeWhisper
  | 'session:changed'
  | 'settings:changed'
  | 'campaign:changed'
  | 'price:item' // payload: PriceCheckItem
  | 'stash:changed'
  | 'quick:changed' // payload: QuickCopy
  | 'quick:done' // payload: { kind, file, text }
  | 'pad:state' // payload: PadState, to the window the controller drives
  | 'pad:captured' // payload: PadControl, the button Quick set was waiting for
  | 'pad:status' // payload: { connected, active }
  | 'hideouts:changed'
  | 'hideouts:imported' // payload: HideoutImport or { error }, from the Downloads watcher
  | 'builds:imported' // payload: { name } or { error }, from the Downloads watcher

/** Quick skills / Quick gear: items copied in game go into a build until Done. */
export type QuickKind = 'skills' | 'gear'
export interface QuickGem {
  id: string
  name: string
  color: GemInfo['color']
  /** a skill inside a meta gem, rather than a support */
  held?: boolean
}
export interface QuickCopy {
  kind: QuickKind
  file: string
  build: string
  skills: (QuickGem & { supports: QuickGem[]; inBuild: boolean })[]
  gear: { slot: string; label: string; name: string; base: string; rarity: string }[]
  /** what the last copy did */
  msg?: { ok: boolean; text: string }
}

export interface PoeApi {
  discord: { status(): Promise<Result<DiscordStatus>> }
  crashLog: { status(): Promise<Result<CrashLogStatus>>; open(): Promise<Result<void>>; report(text: string): Promise<Result<void>> }
  update: { status(): Promise<Result<UpdateStatus>>; check(): Promise<Result<UpdateStatus>>; install(): Promise<Result<UpdateStatus>> }
  gems: { data(): Promise<Result<GemData>> }
  /** The skill browser's window. `connect` answers with a 'skills-video' window message carrying the videos' port. */
  skills: { open(): Promise<Result<void>>; book(): Promise<Result<SkillBook>>; connect(): Promise<Result<void>> }
  tree: {
    layout(): Promise<Result<TreeLayout>>
    /** The attribute chosen on each attribute passive of a build, by passive id. */
    attributes(file: string): Promise<Result<Record<string, string>>>
    /** The build's jewels (made in the gear section) and which socket each is in. */
    jewels(file: string): Promise<Result<BuildJewels>>
    jewelInfo(texts: string[]): Promise<Result<(JewelInfo | null)[]>>
    /** Saves the build, its attribute choices and its socketed jewels together. */
    save(file: string, build: BuildFile, attributes: Record<string, string>, sockets: Record<string, string>): Promise<Result<{ file: string }>>
    /** Unsaved changes, so the simulator can count them (null when there are none). Nothing is written. */
    draft(file: string, draft: { ascendancy: string; passives: { id: string; weapon_set?: number }[]; attributes: Record<string, string>; sockets: Record<string, string> } | null): Promise<Result<void>>
    /** Timeless jewels: what the player saw in game where the calculation differs. */
    fixes(): Promise<Result<TimelessFixes>>
    /** Adds a correction; '' goes back to the calculation. */
    fix(key: string, passive: number, to: string): Promise<Result<TimelessFixes>>
    /** Changes a jewel in the build's gear, or adds one ('' as slot): the slot it is in. */
    setJewel(file: string, slot: string, text: string): Promise<Result<string>>
    /** The build's DPS and EHP now, or with this jewel in that socket (passive id). Nothing is saved. */
    tryJewel(file: string, socket: string, text: string): Promise<Result<Power>>
    /** The timeless jewels of a kind that give the build the most in one of its sockets (passive id). */
    bestJewels(file: string, socket: string, by: Faction, goal: Goal, who?: string): Promise<Result<BestJewels>>
    /** The trade site, searching for timeless jewels with this number, and one name if given. */
    tradeTimeless(by: 'kalguur' | 'abyss', number: number, who?: string): Promise<Result<void>>
    /** Opens the passive tree editor window for a build file; beside: next to the panel, which stays open. */
    open(file: string, beside?: boolean): Promise<Result<void>>
  }
  hide(): Promise<Result<void>>
  settings: {
    get(): Promise<Result<Settings>>
    update(patch: SettingsPatch): Promise<Result<Settings>>
    /** Frees the overlay's hotkey while Quick set listens for a new one. */
    captureHotkey(on: boolean): Promise<Result<void>>
  }
  builds: {
    dir(): Promise<Result<string>>
    list(): Promise<Result<BuildSummary[]>>
    read(file: string): Promise<Result<BuildFile>>
    write(file: string, data: BuildFile): Promise<Result<BuildSummary>>
    create(data: BuildFile): Promise<Result<BuildSummary>>
    remove(file: string): Promise<Result<void>>
    categories(): Promise<Result<BuildCategories>>
    setCategories(c: BuildCategories): Promise<Result<BuildCategories>>
    importUrl(url: string): Promise<Result<BuildImportResult>>
    importText(text: string): Promise<Result<BuildSummary>>
    openFolder(): Promise<Result<void>>
  }
  sim: {
    read(file: string): Promise<Result<SimFile>>
    write(file: string, data: SimFile): Promise<Result<SimFile>>
    run(file: string, mainSkill?: number): Promise<Result<SimResult>>
    importPob(file: string, text: string): Promise<Result<SimFile>>
    uniques(query: string): Promise<Result<SimUnique[]>>
    classes(): Promise<Result<string[]>>
    clipboard(): Promise<Result<string>>
    bases(slot: string): Promise<Result<SimBase[]>>
    mods(base: string, ilvl: number): Promise<Result<{ base: string; implicit?: string; groups: SimModGroup[] }>>
    checkItem(text: string): Promise<Result<SimItemCheck>>
    affinities(texts: string[]): Promise<Result<AffinityInfo>>
    spirit(file: string): Promise<Result<SimSpirit>>
  }
  filters: {
    list(): Promise<Result<FilterSummary[]>>
    read(file: string): Promise<Result<{ text: string; blocks: FilterBlock[] }>>
    write(file: string, text: string): Promise<Result<FilterSummary>>
    create(file: string, text: string): Promise<Result<FilterSummary>>
    remove(file: string): Promise<Result<void>>
    online(): Promise<Result<OnlineFilterSummary[]>>
    readOnline(id: string): Promise<Result<{ text: string; name: string }>>
    ladder(): Promise<Result<LadderEntry[]>>
    getNeverSink(strictness: string, style: NeverSinkStyle, overwrite: boolean): Promise<Result<{ file: string; version?: string } | { exists: string }>>
    neverSinkVersion(strictness: string): Promise<Result<string>>
    open(file: string, online?: boolean): Promise<Result<void>>
    openFolder(): Promise<Result<void>>
    openUrl(url: string): Promise<Result<void>>
    bases(): Promise<Result<ItemBase[]>>
    sounds(): Promise<Result<string[]>>
    sound(name: string): Promise<Result<string>>
    folders(): Promise<Result<FilterFolders>>
    setFolders(f: FilterFolders): Promise<Result<FilterFolders>>
    reload(file: string): Promise<Result<string>>
  }
  ninja: {
    leagues(): Promise<Result<NinjaLeague[]>>
    categories(): Promise<Result<EconomyCategory[]>>
    category(league: string, type: string, force?: boolean): Promise<Result<PriceTable>>
  }
  castles: {
    get(league: string, force?: boolean): Promise<Result<CastleMap>>
  }
  holdings: {
    list(): Promise<Result<Holding[]>>
    remove(item: string, base?: string): Promise<Result<Holding[]>>
    clear(): Promise<Result<void>>
  }
  wealth: {
    snapshot(): Promise<Result<WealthSnapshot>>
    history(): Promise<Result<WealthSnapshot[]>>
    clearHistory(): Promise<Result<void>>
  }
  game: {
    state(): Promise<Result<GameState>>
    whispers(): Promise<Result<TradeWhisper[]>>
    clearWhispers(): Promise<Result<void>>
    /** Your characters, then other names that levelled up recently in the log (party members too). */
    characters(): Promise<Result<CharacterInfo[]>>
    /** Say which character you're on; the log doesn't name it on login. */
    setCharacter(name: string): Promise<Result<void>>
    /** Put a chat command or reply on the clipboard, ready to paste in game. */
    copy(text: string): Promise<Result<void>>
    dismissWhisper(id: string): Promise<Result<void>>
  }
  session: {
    info(): Promise<Result<SessionInfo>>
    start(): Promise<Result<SessionInfo>>
    stop(): Promise<Result<SessionInfo>>
    snapshot(): Promise<Result<SessionInfo>>
    clear(): Promise<Result<SessionInfo>>
  }
  hideouts: {
    list(): Promise<Result<HideoutSummary[]>>
    waiting(): Promise<Result<HideoutSummary[]>>
    importUrl(url: string): Promise<Result<HideoutImport>>
    importData(name: string, data: Uint8Array): Promise<Result<HideoutImport>>
    importDownload(file: string): Promise<Result<HideoutImport>>
    remove(file: string): Promise<Result<void>>
    openSite(site: 'pathofhideouts' | 'hideoutshowcase'): Promise<Result<void>>
  }
  campaign: {
    progress(character?: string): Promise<Result<CampaignProgress>>
    toggle(character: string, id: string): Promise<Result<CampaignProgress>>
  }
  price: {
    /** The item the popup is showing (the popup asks for it when it loads). */
    current(): Promise<Result<PriceCheckItem | null>>
    lookup(): Promise<Result<ItemPrice | null>>
    openTrade(stats: string[], useName: boolean): Promise<Result<void>>
    /** The same search, with the cheapest listings returned for the popup. */
    quickTrade(stats: string[], useName: boolean): Promise<Result<QuickResult>>
    filterAction(action: FilterQuickAction): Promise<Result<FilterMatchInfo>>
    /** Show the popup for this item text, as if it was copied in game (for trying it out). */
    test(text: string): Promise<Result<void>>
    /** Waystone drawback mods (patterns with #) for the warning-list picker. */
    waystoneMods(): Promise<Result<string[]>>
  }
  search: {
    /** The mods the Search Builder lists, per kind of item. */
    mods(): Promise<Result<SearchData>>
  }
  quick: {
    /** Hide the panel and send copied items to this build. */
    start(kind: QuickKind, file: string): Promise<Result<void>>
    state(): Promise<Result<QuickCopy | null>>
    /** Save what was copied and bring the panel back. */
    done(): Promise<Result<void>>
    cancel(): Promise<Result<void>>
    /** Make the skill just put inside a meta gem its own skill. */
    split(): Promise<Result<void>>
  }
  guide: {
    open(): Promise<Result<void>>
  }
  /** The campaign bonuses tracker drawn over the game. */
  hud: {
    /** Show or hide it; returns whether it's showing now. */
    toggle(): Promise<Result<boolean>>
    isOpen(): Promise<Result<boolean>>
  }
  /** For the small floating windows (popup, guide, stash overlay, whisper cards). */
  ui: {
    /** The game's mouse cursor setting. */
    cursor(): Promise<Result<GameCursor>>
    fit(height: number): Promise<Result<void>>
    /** Resize from the window's own grip (transparent windows have no resizable border). */
    size(width: number, height: number): Promise<Result<void>>
    close(): Promise<Result<void>>
    /** Let clicks fall through to the game (true) or be caught by the window (false). */
    clickThrough(on: boolean): Promise<Result<void>>
    /** Hand keyboard focus back to the game (when the mouse leaves a pinned window). */
    release(): Promise<Result<void>>
    /** The editor windows' own title bar buttons. */
    window(action: 'minimize' | 'maximize' | 'close'): Promise<Result<void>>
    /** Pressed on (true) or let go of (false) a header: the window follows the mouse in between. */
    drag(on: boolean): Promise<Result<void>>
  }
  stash: {
    layout(): Promise<Result<StashLayout>>
    prefs(): Promise<Result<StashOverlayPrefs>>
    setPrefs(p: StashOverlayPrefs): Promise<Result<StashOverlayPrefs>>
    open(): Promise<Result<void>>
  }
  /** Controller support: real input into this window, and "back" with nothing left to close. */
  pad: {
    input(
      i:
        | { type: 'move' | 'down' | 'up'; x: number; y: number; button?: 'left' | 'right'; held?: boolean }
        | { type: 'wheel'; x: number; y: number; dx: number; dy: number }
        | { type: 'key'; key: string }
    ): Promise<Result<void>>
    back(): Promise<Result<void>>
    /** Quick set: the next button pressed comes back as 'pad:captured' instead of doing its job. */
    capture(on: boolean): Promise<Result<void>>
    /** An editor's Start menu: close this window and hand the controller back to the panel. */
    closeWindow(): Promise<Result<void>>
    status(): Promise<Result<{ connected: boolean; active: boolean; mode: boolean; swap: boolean }>>
  }
  on(event: PoeEvent, cb: (payload?: unknown) => void): () => void
}
