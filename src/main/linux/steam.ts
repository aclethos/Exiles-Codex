// Where Steam on Linux keeps Path of Exile 2 and the Windows "Documents" folder Proton gives it.
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const POE2_APP = '2694490'

/** Every Steam library on this PC: the usual, Flatpak and Snap installs, and the drives added to them. */
export function steamLibraries(): string[] {
  const home = homedir()
  const steams = ['.steam/steam', '.steam/root', '.local/share/Steam', '.var/app/com.valvesoftware.Steam/.local/share/Steam', '.var/app/com.valvesoftware.Steam/data/Steam', 'snap/steam/common/.local/share/Steam'].map((p) => join(home, p))
  const out = new Set<string>()
  const add = (p: string): void => {
    try {
      out.add(realpathSync(p)) // ~/.steam/steam is a link to the real one
    } catch {
      /* not there */
    }
  }
  for (const s of steams) {
    add(s)
    const vdf = join(s, 'steamapps', 'libraryfolders.vdf')
    if (existsSync(vdf)) for (const m of readFileSync(vdf, 'utf8').matchAll(/"path"\s+"([^"]+)"/g)) add(m[1])
  }
  return [...out]
}

/** The game's folder in the Documents that Proton made for it. */
export function protonGameDocs(): string | null {
  const found = steamLibraries().map((l) => join(l, 'steamapps', 'compatdata', POE2_APP, 'pfx', 'drive_c', 'users', 'steamuser'))
  for (const user of found)
    for (const docs of ['Documents', 'My Documents']) {
      const p = join(user, docs, 'My Games', 'Path of Exile 2')
      if (existsSync(p)) return p
    }
  // installed but never started: where it will be
  const user = found.find((u) => existsSync(u))
  return user ? join(user, 'Documents', 'My Games', 'Path of Exile 2') : null
}

/** Proton's Wine, newest first, to run the game's video player with. */
export function protonWine(): string[] {
  const out: { path: string; v: number }[] = []
  for (const l of steamLibraries()) {
    const common = join(l, 'steamapps', 'common')
    for (const name of ['Proton - Experimental', 'Proton Hotfix', ...Array.from({ length: 12 }, (_, i) => `Proton ${20 - i}.0`)]) {
      const p = join(common, name, 'files', 'bin', 'wine')
      if (existsSync(p)) out.push({ path: p, v: name.startsWith('Proton ') && /\d/.test(name) ? parseInt(name.slice(7)) : 0 })
    }
  }
  return out.sort((a, b) => b.v - a.v).map((p) => p.path)
}
