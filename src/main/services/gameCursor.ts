// The game's mouse cursor choice, read from its config ([UI] section of poe2_production_Config.ini):
//   default_mouse_cursor=<WindowCursors.Id>   (empty = Default, shown in game as "Regular")
//   mouse_cursor_size=<0|1|2>                 (MouseCursorSizeSettings: Small 1.5, Medium 2.0, Large 2.5)
//   cursor_hover_image_enabled / cursor_pressed_image_enabled = true|false
// Ids and image names come from the game's data/balance/windowcursors table (checked 2026-12-20).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getSettings } from '../settings'
import type { GameCursor } from '../../shared/types'

const FILES: Record<string, string> = {
  Default: 'default',
  HighContrast: 'contrast',
  ContrastInvert: 'contrastinvert',
  ContrastGreenArmour: 'contrastgreenarmour',
  ContrastGreenArmourInvert: 'contrastgreenarmourinv',
  ContrastPinkArmour: 'contrastpinkarmour',
  ContrastPinkArmourInvert: 'contrastpinkarmourinv',
  Maraketh: 'maraketh',
  Vaal: 'vaal',
  Eternal: 'eternal',
  Karui: 'karui',
  Ezomyte: 'ezomyte'
}
const SCALES = [1.5, 2, 2.5]
// The game draws its 128px cursor image at scale/10: Large (2.5) is 32px on a 1080p screen
// (measured from an in-game screenshot on 2026-12-20).
const BASE = 12.8

export function gameCursor(): GameCursor {
  const ini = join(getSettings().gameDocsDir, 'poe2_production_Config.ini')
  const text = existsSync(ini) ? readFileSync(ini, 'utf8') : ''
  const get = (k: string): string | undefined => text.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1].trim()
  const id = get('default_mouse_cursor') || 'Default'
  const size = Number(get('mouse_cursor_size') ?? 1)
  const scale = SCALES[size] ?? 2
  return {
    id,
    file: FILES[id] ?? 'default',
    px: Math.round(BASE * scale),
    hover: get('cursor_hover_image_enabled') !== 'false',
    pressed: get('cursor_pressed_image_enabled') === 'true',
    found: Boolean(text)
  }
}

/** The game's sound-effects volume: [SOUND] master_volume2 x sound_effects_volume2 (each 0..100). */
export function gameSoundVolume(): number {
  const ini = join(getSettings().gameDocsDir, 'poe2_production_Config.ini')
  const text = existsSync(ini) ? readFileSync(ini, 'utf8') : ''
  const pct = (k: string): number => {
    const v = Number(text.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1])
    return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) / 100 : 1
  }
  if (/^mute_all=true$/m.test(text)) return 0
  return pct('master_volume2') * pct('sound_effects_volume2')
}
