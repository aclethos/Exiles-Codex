import { app, safeStorage } from 'electron'
import { join } from 'node:path'
import { readJson, writeJson } from './store'
import type { Settings, SettingsPatch } from '../shared/types'
import { DEFAULT_DANGER } from '../shared/waystoneMods'

// The first, typed-in warning list; replaced by the picker's default if never changed.
const OLD_DANGER = ['less Recovery Rate', 'Maximum Resistances', 'periodically Cursed', 'additional Projectiles', 'as Extra']

interface StoredSettings extends Omit<Settings, 'hasSession'> {
  poesessidEnc?: string // encrypted with Windows DPAPI via safeStorage
}

function defaults(): StoredSettings {
  return {
    hotkey: 'Ctrl+Shift+Space',
    hideOnBlur: true,
    gamepad: true,
    gamepadGuide: true,
    gamepadGameBar: true,
    gamepadPriceCheck: true,
    importDownloads: false,
    league: '', // empty = current softcore challenge league, resolved from poe.ninja
    accountName: '',
    gameDocsDir: join(app.getPath('documents'), 'My Games', 'Path of Exile 2'),
    logPath: '',
    priceCheck: true,
    wealthCapture: false,
    wealthQuiet: false,
    whisperAlerts: true,
    // Waystone mods that are rough on most builds; players edit this list on the Play tab.
    dangerMods: [...DEFAULT_DANGER],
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
    if (JSON.stringify(saved.dangerMods) === JSON.stringify(OLD_DANGER)) delete saved.dangerMods
    cache = { ...defaults(), ...saved }
  }
  return cache
}

export function getSettings(): Settings {
  // Drop keys from older versions (e.g. ninjaCurrencyUrl) that are no longer settings.
  const { poesessidEnc, ninjaCurrencyUrl: _old, ...rest } = load() as StoredSettings & { ninjaCurrencyUrl?: string }
  return { ...rest, hasSession: Boolean(poesessidEnc) }
}

export function updateSettings(patch: SettingsPatch): Settings {
  if (patch.accountName !== undefined) {
    const name = patch.accountName.trim()
    if (name && !/#\d+$/.test(name)) throw new Error('Account name needs its #1234 suffix (shown on your pathofexile.com profile)')
    patch = { ...patch, accountName: name }
  }
  cache = { ...load(), ...patch }
  writeJson('settings.json', cache)
  return getSettings()
}

export async function setSession(poesessid: string): Promise<Settings> {
  const value = poesessid.trim()
  if (!/^[0-9a-f]{32}$/i.test(value)) throw new Error('POESESSID should be 32 hex characters')
  if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('OS encryption unavailable; refusing to store the session in plain text')
  const enc = await safeStorage.encryptStringAsync(value)
  cache = { ...load(), poesessidEnc: enc.toString('base64') }
  writeJson('settings.json', cache)
  return getSettings()
}

export function clearSession(): Settings {
  const { poesessidEnc: _drop, ...rest } = load()
  cache = rest
  writeJson('settings.json', cache)
  return getSettings()
}

/** Main-process only. Never send this to the renderer. */
export async function getSession(): Promise<string | null> {
  const enc = load().poesessidEnc
  if (!enc) return null
  const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(enc, 'base64'))
  if (shouldReEncrypt) await setSession(result)
  return result
}
