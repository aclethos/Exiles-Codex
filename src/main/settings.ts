import { app } from 'electron'
import { join } from 'node:path'
import { readJson, writeJson } from './store'
import type { Settings, SettingsPatch } from '../shared/types'
import { cleanBinds, DEFAULT_HOTKEY } from '../shared/binds'
import { protonGameDocs } from './linux/steam'
import { DEFAULT_DANGER } from '../shared/waystoneMods'

// The first, typed-in warning list; replaced by the picker's default if never changed.
const OLD_DANGER = ['less Recovery Rate', 'Maximum Resistances', 'periodically Cursed', 'additional Projectiles', 'as Extra']

type StoredSettings = Settings

function defaults(): StoredSettings {
  return {
    hotkey: DEFAULT_HOTKEY,
    keys: {},
    padButtons: {},
    hideOnBlur: true,
    gamepad: true,
    gamepadGuide: true,
    gamepadGameBar: true,
    gamepadPriceCheck: true,
    importDownloads: false,
    importHideouts: true,
    league: '', // empty = current softcore challenge league, resolved from poe.ninja
    accountName: '',
    gameDocsDir: (process.platform === 'linux' && protonGameDocs()) || join(app.getPath('documents'), 'My Games', 'Path of Exile 2'),
    logPath: '',
    priceCheck: true,
    wealthCapture: false,
    wealthQuiet: false,
    discord: false,
    discordArea: true,
    whisperAlerts: true,
    // Waystone mods that are rough on most builds; players edit this list on the Play tab.
    dangerMods: [...DEFAULT_DANGER],
    searches: [],
    uiSounds: true,
    soundOpen: 'open-panel', // the game's UI_PanelOpenF
    soundClose: 'click-default-e', // the game's X uses UI_DefaultClickE
    soundTab: 'click-tab',
    soundClick: 'click-regular',
    soundSettings: 'click-default-e', // the pause menu's Options button, same as the X
    soundVolume: 100,
    soundLevels: {}
  }
}

let cache: StoredSettings | null = null

function load(): StoredSettings {
  if (!cache) {
    const saved = readJson<Partial<StoredSettings>>('settings.json', {})
    // A blank hotkey falls back to the default. Drop settings of removed features.
    if (!saved.hotkey?.trim()) delete saved.hotkey
    for (const old of ['scanHotkey', 'scanButton', 'ninjaCurrencyUrl']) delete (saved as Record<string, unknown>)[old]
    // Older versions could store a POESESSID (the website login). Nothing uses it, and GGG's terms say
    // to keep login details to yourself, so it is deleted from the file.
    if ('poesessidEnc' in saved) {
      delete (saved as Record<string, unknown>)['poesessidEnc']
      writeJson('settings.json', saved)
    }
    if (JSON.stringify(saved.dangerMods) === JSON.stringify(OLD_DANGER)) delete saved.dangerMods
    cache = { ...defaults(), ...saved, ...cleanBinds(saved) }
  }
  return cache
}

export function getSettings(): Settings {
  // Drop keys from older versions (e.g. ninjaCurrencyUrl) that are no longer settings.
  const { ninjaCurrencyUrl: _old, ...rest } = load() as StoredSettings & { ninjaCurrencyUrl?: string }
  return rest
}

export function updateSettings(patch: SettingsPatch): Settings {
  if (patch.accountName !== undefined) {
    const name = patch.accountName.trim()
    if (name && !/#\d+$/.test(name)) throw new Error('Account name needs its #1234 suffix (shown on your pathofexile.com profile)')
    patch = { ...patch, accountName: name }
  }
  cache = { ...load(), ...patch }
  cache = { ...cache, ...cleanBinds(cache) }
  writeJson('settings.json', cache)
  return getSettings()
}

