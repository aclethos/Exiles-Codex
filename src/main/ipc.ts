import { DEFAULT_HOTKEY } from '../shared/binds'
import type { BuildCategories } from '../shared/types'
import { BrowserWindow, clipboard, ipcMain, shell } from 'electron'
import { GameLog } from './services/gameLog'
import { Discord } from './services/discord'
import * as session from './services/session'
import * as campaign from './services/campaign'
import * as price from './services/priceCheck'
import * as stash from './services/stashLayout'
import { waystoneMods } from './services/waystoneMods'
import { searchMods } from './services/searchMods'
import { campaignHudOpen, dismissWhisper, hideQuick, openGuide, openStash, showPricePopup, showQuick, toggleCampaignHud, whisperCard } from './floating'
import { gameRunning, giveBackFocus } from './gameFocus'
import type { FilterQuickAction, QuickKind, StashOverlayPrefs } from '../shared/types'
import * as settings from './settings'
import { clipboardSeq, copiedByPad, copiedText, gameInFront } from './padCopy'
import { afterRelease, isPadMode } from './gamepad'
import { addQuick, cancelQuick, finishQuick, quickState, splitQuick, startQuick } from './services/quickCopy'
import { crashLogFile, crashLogStatus, logProblem } from './crashLog'
import * as builds from './services/builds'
import * as importer from './services/buildImport'
import * as filters from './services/filters'
import * as hideouts from './services/hideouts'
import * as ninja from './services/ninja'
import { castles } from './services/castles'
import { gameCursor } from './services/gameCursor'
import * as wealth from './services/wealth'
import * as holdings from './services/holdings'
import { treeLayout } from './services/treeLayout'
import { skillBook } from './services/skillBook'
import { connectVideo } from './skills/window'
import { gemData } from './services/gems'
import { getCategories, setCategories } from './services/buildCategories'
import * as sim from './services/dpsSim'
import * as timeless from './services/timeless'
import type { SimFile } from '../shared/types'
import * as filterLadder from './services/filterLadder'
import { itemBases } from './services/itemBases'
import { listSounds, readSound } from './services/filterSounds'
import { getFolders, setFolders } from './services/filterFolders'
import type { FilterFolders } from '../shared/types'
import type { NeverSinkStyle } from '../shared/types'
import { app } from 'electron'
import { join } from 'node:path'

import type { PoeEvent, Result } from '../shared/types'
import * as updater from './services/updater'

type Handler = (...args: any[]) => unknown

function handle(channel: string, fn: Handler): void {
  ipcMain.handle(channel, async (_e, ...args): Promise<Result<unknown>> => {
    try {
      return { ok: true, data: await fn(...args) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}

export interface IpcOptions {
  win: () => BrowserWindow | null
  hide: () => void
  show: (tab?: string, viaPad?: boolean) => void
  onSettings: () => void
  useHotkey: (key: string | null) => boolean
  openTree: (file: string, beside?: boolean) => void
  openFilter: (file: string, online: boolean) => void
  openSkills: () => void
}

export function registerIpc(opts: IpcOptions): () => void {
  // Every window hears events (the overlay and any open passive tree editors).
  const emit = (event: PoeEvent, payload?: unknown) => {
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(event, payload)
  }

  // Optional: pick up .build files the browser downloads (e.g. from Mobalytics).
  let stopDownloads: (() => void) | null = null
  const applyDownloadWatch = () => {
    const on = settings.getSettings().importDownloads
    if (on && !stopDownloads)
      stopDownloads = importer.watchDownloads(
        (b) => emit('builds:imported', { name: b.name, file: b.file }),
        (error) => emit('builds:imported', { error })
      )
    else if (!on && stopDownloads) {
      stopDownloads()
      stopDownloads = null
    }
  }
  applyDownloadWatch()

  handle('overlay:hide', () => opts.hide())

  handle('settings:get', () => settings.getSettings())
  updater.onUpdateStatus((s) => emit('update:status', s))
  handle('update:status', () => updater.updateStatus())
  handle('update:check', () => updater.checkForUpdate())
  handle('update:install', () => updater.installUpdate())
  handle('crashLog:status', () => crashLogStatus())
  handle('crashLog:open', async () => {
    const error = await shell.openPath(crashLogFile())
    if (error) throw new Error(error)
  })
  handle('crashLog:report', (text: string) => logProblem('An error in a window:', String(text)))
  // While Quick set listens, the present hotkey must reach the window instead of closing it.
  handle('settings:captureHotkey', (on: boolean) => {
    opts.useHotkey(on ? null : settings.getSettings().hotkey)
  })
  handle('settings:update', (patch) => {
    if (patch.hotkey !== undefined && patch.hotkey !== settings.getSettings().hotkey) {
      const hotkey = String(patch.hotkey).trim() || DEFAULT_HOTKEY
      if (!opts.useHotkey(hotkey)) throw new Error(`${hotkey} can't be used: it isn't a valid hotkey, or another app already uses it.`)
      patch = { ...patch, hotkey }
    }
    const oldLog = settings.getSettings().logPath
    const s = settings.updateSettings(patch)
    if (s.logPath !== oldLog) gameLog.start()
    opts.onSettings()
    applyDownloadWatch()
    applyDiscord()
    emit('settings:changed')
    return s
  })

  handle('builds:dir', () => builds.buildsDir())
  handle('builds:list', () => builds.listBuilds())
  handle('builds:read', (f: string) => builds.readBuild(f))
  handle('builds:write', (f: string, d) => builds.writeBuild(f, d))
  handle('builds:create', (d) => builds.createBuild(d))
  handle('builds:remove', async (f: string) => {
    await builds.removeBuild(f)
    await sim.removeSim(f)
  })
  // DPS simulator (Path of Building's engine)
  handle('sim:read', (f: string) => sim.readSim(f))
  handle('sim:write', (f: string, d: SimFile) => {
    const r = sim.writeSimEdits(f, d)
    emit('sim:changed', { file: f }) // the tree window lists this build's jewels
    return r
  })
  handle('sim:run', (f: string, mainSkill?: number) => sim.simulate(f, typeof mainSkill === 'number' ? mainSkill : undefined))
  handle('sim:importPob', (f: string, text: string) => sim.importPob(f, text))
  handle('sim:uniques', (q: string) => sim.uniques(q))
  handle('sim:classes', () => sim.classes())
  handle('sim:bases', (slot: string) => sim.bases(slot))
  handle('sim:mods', (base: string, ilvl: number) => sim.mods(base, ilvl))
  handle('sim:checkItem', (text: string) => sim.checkItem(text))
  handle('sim:affinities', (texts: string[]) => sim.affinities(Array.isArray(texts) ? texts : []))
  handle('sim:spirit', (file: string) => sim.spirit(file))
  // one read, when the player presses Paste
  handle('sim:clipboard', async () => String(await Promise.resolve(clipboard.readText())).slice(0, 4_000_000))
  handle('builds:categories', () => getCategories())
  handle('builds:setCategories', (c: BuildCategories) => setCategories(c))
  handle('builds:importUrl', (u: string) => importer.importFromUrl(u))
  handle('builds:importText', (t: string) => importer.importFromText(t))
  handle('builds:openFolder', async () => {
    const err = await shell.openPath(builds.buildsDir())
    if (err) throw new Error(err)
  })

  handle('filters:list', () => filters.listFilters())
  handle('filters:read', (f: string) => filters.readFilter(f))
  handle('filters:write', (f: string, t: string) => filters.writeFilter(f, t))
  handle('filters:reload', (f: string) => filters.reloadFilter(f))
  handle('filters:create', (f: string, t: string) => filters.createFilter(f, t))
  handle('filters:remove', (f: string) => filters.removeFilter(f))
  handle('filters:online', () => filters.listOnline())
  handle('filters:readOnline', (id: string) => filters.readOnline(id))
  handle('filters:ladder', () => filterLadder.ladder())
  handle('filters:getNeverSink', (level: string, style: NeverSinkStyle, overwrite: boolean) => filterLadder.getNeverSink(level, style, Boolean(overwrite)))
  handle('filters:neverSinkVersion', (level: string) => filterLadder.neverSinkVersion(level))
  handle('filters:bases', () => itemBases())
  handle('filters:sounds', () => listSounds())
  handle('filters:folders', () => getFolders())
  handle('filters:setFolders', (f: FilterFolders) => setFolders(f))
  handle('filters:sound', (name: string) => readSound(name))
  handle('filters:open', (file: string, online?: boolean) => {
    if (online) filters.readOnline(file)
    else filters.readFilter(file) // throws if missing
    opts.openFilter(file, Boolean(online))
  })
  handle('filters:openFolder', async () => {
    const err = await shell.openPath(filters.filtersDir())
    if (err) throw new Error(err)
  })
  // Only pathofexile.com filter pages, so a page can't make the app open arbitrary links.
  handle('filters:openUrl', async (url: string) => {
    if (!/^https:\/\/www\.pathofexile\.com\/item-filter\/[A-Za-z0-9/]+$/.test(url)) throw new Error('Not a pathofexile.com filter link')
    await shell.openExternal(url)
  })

  handle('ninja:leagues', () => ninja.leagues())
  handle('ninja:categories', () => ninja.CATEGORIES)
  handle('ninja:category', async (league: string, type: string, force?: boolean) =>
    ninja.category(await ninja.activeLeague(league || settings.getSettings().league), type, force)
  )

  handle('ui:cursor', () => gameCursor())
  handle('castles:get', async (league: string, force?: boolean) =>
    castles(league?.trim() || (await ninja.activeLeague(settings.getSettings().league)), force)
  )

  handle('tree:layout', () => treeLayout())
  handle('tree:attributes', (file: string) => sim.readSim(file).attributes ?? {})
  handle('tree:save', (file: string, build: Parameters<typeof builds.writeBuild>[1], attributes: Record<string, string>, sockets: Record<string, string>) => {
    const r = builds.writeBuild(file, build)
    sim.writeTreeChoices(file, attributes ?? {}, sockets ?? {})
    sim.setDraft(file, null)
    emit('tree:saved', { file })
    return r
  })
  handle('tree:jewels', (file: string) => sim.buildJewels(file))
  handle('tree:jewelInfo', (texts: string[]) => sim.jewelInfo(Array.isArray(texts) ? texts : []))
  handle('tree:fixes', () => timeless.fixes())
  handle('tree:fix', (key: string, passive: number, to: string) => {
    const r = timeless.fix(String(key), Number(passive), String(to ?? ''))
    emit('timeless:changed', {})
    return r
  })
  handle('tree:setJewel', (file: string, slot: string, text: string) => {
    const r = sim.setJewel(file, String(slot ?? ''), String(text ?? ''))
    emit('sim:changed', { file })
    emit('timeless:changed', { file })
    return r
  })
  handle('tree:tryJewel', (file: string, socket: string, text: string) => sim.tryJewel(file, String(socket), String(text ?? '')))
  handle('tree:bestJewels', (file: string, socket: string, by: 'kalguur' | 'abyss', goal: 'dps' | 'ehp' | 'both', who?: string) => sim.bestJewels(file, String(socket), by, goal, who))
  handle('tree:tradeTimeless', (by: 'kalguur' | 'abyss', number: number, who?: string) => timeless.openTrade(by, Number(number), who))
  handle('gems:data', () => gemData())
  handle('skills:open', () => opts.openSkills())
  handle('skills:book', () => skillBook())
  ipcMain.handle('skills:connect', (e) => {
    try {
      connectVideo(BrowserWindow.fromWebContents(e.sender))
      return { ok: true, data: undefined }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  // The tree window's unsaved changes, for the simulator only: nothing is written.
  handle('tree:draft', (file: string, draft: sim.TreeDraft | null) => {
    if (sim.setDraft(file, draft)) emit('tree:draft', { file })
  })
  handle('tree:open', (file: string, beside?: boolean) => {
    builds.readBuild(file) // throws if the file is missing or unreadable
    opts.openTree(file, beside === true)
  })
  handle('holdings:list', () => holdings.listHoldings())
  handle('holdings:remove', async (item: string, base?: string) => {
    const r = await holdings.removeHolding(String(item ?? ''), base ? String(base) : undefined)
    emit('holdings:changed')
    return r
  })
  handle('holdings:clear', async () => {
    await holdings.clearHoldings()
    emit('holdings:changed')
  })

  handle('wealth:snapshot', () => wealth.snapshot())
  handle('wealth:history', () => wealth.history())
  handle('wealth:clearHistory', () => wealth.clearHistory())


  // ---- Game log: zone, level, whispers ----
  const discord = new Discord(gameRunning)
  const applyDiscord = (): void => {
    const s = settings.getSettings()
    discord.set({ on: s.discord, area: s.discordArea })
  }
  const gameLog = new GameLog({
    onState: (s) => {
      discord.onState(s)
      price.setAreaLevel(s.areaLevel)
      emit('game:state', s)
    },
    onArea: (a, live) => {
      session.onArea(a, live).then((changed) => changed && emit('session:changed')).catch(() => {})
    },
    onWhisper: (w, live) => {
      if (!live) return
      emit('game:whisper', w)
      if (w.dir === 'from' && w.buy) whisperCard(w)
    }
  })
  gameLog.start()
  applyDiscord()
  handle('discord:status', () => discord.status())
  handle('game:state', () => gameLog.state)
  handle('game:whispers', () => [...gameLog.whispers].reverse())
  handle('game:clearWhispers', () => gameLog.clearWhispers())
  handle('game:characters', () => gameLog.characters())
  handle('game:setCharacter', (name: string) => {
    gameLog.setCharacter(String(name))
    emit('campaign:changed')
  })
  handle('game:copy', (t: string) => {
    if (typeof t !== 'string' || t.length > 2000) throw new Error('Text too long')
    clipboard.writeText(t)
    // Straight back to the game, ready for Enter, Ctrl+V, Enter.
    giveBackFocus()
  })
  handle('game:dismissWhisper', (id: string) => dismissWhisper(id))

  handle('session:info', () => session.info())
  handle('session:start', () => session.start())
  handle('session:stop', () => session.stop())
  handle('session:snapshot', () => session.takeSnapshot())
  handle('session:clear', () => session.clear())

  handle('hideouts:list', () => hideouts.listHideouts())
  handle('hideouts:waiting', () => hideouts.waitingInDownloads())
  handle('hideouts:importUrl', (url: string) => hideouts.importUrl(String(url)))
  handle('hideouts:importData', (name: string, data: Uint8Array) => hideouts.importHideout(String(name), Buffer.from(data)))
  handle('hideouts:importDownload', (file: string) => hideouts.importDownload(file))
  handle('hideouts:remove', (file: string) => hideouts.removeHideout(file))
  handle('hideouts:openSite', (site: string) => hideouts.openSite(site))

  handle('campaign:progress', (c?: string) => campaign.progress(c ?? gameLog.state.character ?? ''))
  handle('campaign:toggle', (c: string, id: string) => {
    const r = campaign.toggle(String(c ?? ''), id)
    emit('campaign:changed')
    return r
  })

  // ---- Price check: the game copies the hovered item's text on Ctrl+C ----
  // Only Windows' clipboard change counter is polled (it reads no contents). The text is read once,
  // when the counter changed while the game was in front: one read per Ctrl+C, as GGG's overlay
  // rules require. Copies made in other windows are never read.
  // (readText is typed as async in this Electron; await covers both.)
  let lastSeq = clipboardSeq()
  let reading = false
  const clipTimer = setInterval(async () => {
    if (reading) return
    const seq = clipboardSeq()
    if (seq === lastSeq || seq < 0) return
    lastSeq = seq
    const s = settings.getSettings()
    if ((!s.priceCheck && !s.wealthCapture && !quickState()) || !gameInFront()) return
    reading = true
    const t = await copiedText().finally(() => (reading = false))
    if (!price.ITEM_TEXT.test(t)) return
    if (quickState()) {
      // Quick skills / Quick gear is on: the item goes into the build. No price, nothing recorded.
      copiedByPad()
      await addQuick(t)
      emit('quick:changed', quickState())
      return
    }
    await copied(t).catch(() => null)
  }, 250)
  /** Item text copied in game: price it, record the stack when Record stacks is on, show the popup. */
  async function copied(t: string, test = false): Promise<boolean> {
    const item = await price.check(t)
    if (!item) return false
    if (settings.getSettings().wealthCapture && item.stack) {
      const name = item.rarity === 'Unique' && item.name ? item.name : item.base
      const r = await holdings.recordStack(name, item.stack, item.rarity === 'Unique' ? item.base : undefined).catch(() => null)
      if (r) {
        item.recorded = { qty: item.stack, ...r }
        emit('holdings:changed')
      }
    }
    // Recording quietly: Ctrl+C only records, with no price popup (the sample-waystone test still shows it).
    const s = settings.getSettings()
    if (!test && s.wealthCapture && s.wealthQuiet) return true
    showPricePopup()
    return true
  }
  price.warm().catch(() => {})
  handle('price:current', () => price.getCurrent())
  handle('price:lookup', () => price.lookup())
  handle('price:quickTrade', (ids: string[], exact: boolean) => price.quickTrade(Array.isArray(ids) ? ids.map(String) : [], Boolean(exact)))
  handle('price:openTrade', (ids: string[], exact: boolean) => price.openTrade(Array.isArray(ids) ? ids.map(String) : [], Boolean(exact)))
  handle('price:filterAction', async (a: FilterQuickAction) => {
    if (!['hide', 'highlight', 'show', 'undo'].includes(a)) throw new Error('Unknown action')
    const r = await price.filterAction(a)
    emit('filters:changed')
    return r
  })
  handle('price:test', async (t: string) => {
    if (!(await copied(String(t), true))) throw new Error('That is not item text copied from the game (it starts with "Item Class:")')
  })

  // ---- Quick skills / Quick gear: copied items go into a build until Done ----
  handle('quick:start', (kind: QuickKind, file: string) => {
    startQuick(kind, String(file))
    emit('quick:changed', quickState())
    const w = opts.win()
    w?.setOpacity(0)
    afterRelease(() => {
      opts.hide()
      w?.setOpacity(1)
      showQuick()
    })
  })
  handle('quick:state', () => quickState())
  handle('quick:split', () => {
    splitQuick()
    emit('quick:changed', quickState())
  })
  handle('quick:done', async () => {
    const r = await finishQuick()
    // the panel first: with the Quick window gone, Windows would hand focus to the game
    opts.show('Builds', isPadMode())
    hideQuick()
    if (r) emit('quick:done', r)
    if (r?.kind === 'gear') emit('sim:changed', { file: r.file })
  })
  handle('quick:cancel', () => {
    cancelQuick()
    opts.show('Builds', isPadMode())
    hideQuick()
  })

  handle('price:waystoneMods', () => waystoneMods())
  handle('search:mods', () => searchMods())
  handle('guide:open', () => openGuide())
  handle('hud:toggle', () => toggleCampaignHud())
  handle('hud:isOpen', () => campaignHudOpen())
  handle('stash:layout', () => stash.layout())
  handle('stash:prefs', () => stash.prefs())
  handle('stash:setPrefs', (p: StashOverlayPrefs) => {
    const r = stash.setPrefs(p)
    emit('stash:changed')
    return r
  })
  handle('stash:open', () => openStash())

  // Live refresh: tell the UI when files change on disk (edited by the game, an editor, or us).
  const stopBuilds = builds.watchBuilds(() => emit('builds:changed'))
  const stopFilters = filters.watchFilters(() => emit('filters:changed'))
  const stopHideouts = hideouts.watchHideouts(
    () => emit('hideouts:changed'),
    (r) => emit('hideouts:imported', r)
  )
  return () => {
    stopHideouts()
    gameLog.stop()
    discord.stop()
    clearInterval(clipTimer)
    stopDownloads?.()
    stopBuilds()
    stopFilters()
  }
}
