// Overlay window: a frameless, transparent, always-on-top panel docked to the right edge,
// toggled with a global hotkey. It never touches the game process (no injection, no memory
// reads). The one input it ever sends the game is a single Ctrl+C when the player clicks the
// controller's left stick to price-check an item (padCopy.ts): one keystroke per press, as the
// player would type it, which stays within GGG's third-party tool rules.
import { padBindsOf } from '../shared/binds'
import { app, BrowserWindow, globalShortcut, Menu, nativeImage, screen, Tray } from 'electron'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { existsSync, renameSync } from 'node:fs'
import { registerIpc } from './ipc'
import { getSettings } from './settings'
import { startCrashLog } from './crashLog'
import { closeFloating, initFloating, prepareFloating } from './floating'
import { setPadMode, startGamepad, stopGamepad } from './gamepad'
import { stopPob } from './pob/engine'
import { openSkills, stopSkills } from './skills/window'
import { releaseGameBar, syncGameBar } from './gameBar'
import { giveBackFocus, keepAboveGame, startFocusWatch, stopFocusWatch, takeFocus, takingFocus, weAreInFront } from './gameFocus'
import { bringBack, keepOverGame, onLeave, overGameOptions } from './overGame'
import { setDraft } from './services/dpsSim'
import { APP_NAME } from '../shared/brand'

const PANEL_WIDTH = 640

let win: BrowserWindow | null = null
let tray: Tray | null = null
let registeredHotkey: string | null = null

function webPreferences(): Electron.WebPreferences {
  // autoplay: the game's window-open sound plays when the overlay appears, before any click in it
  return { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: false, autoplayPolicy: 'no-user-gesture-required' }
}

function loadView(w: BrowserWindow, query: Record<string, string>): void {
  if (process.env['ELECTRON_RENDERER_URL']) w.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${new URLSearchParams(query)}`)
  else w.loadFile(join(__dirname, '../renderer/index.html'), { query })
}

function createWindow(): void {
  const { workArea } = screen.getPrimaryDisplay()
  win = new BrowserWindow({
    x: workArea.x + workArea.width - PANEL_WIDTH,
    y: workArea.y,
    width: PANEL_WIDTH,
    height: workArea.height,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: webPreferences()
  })
  // 'screen-saver' keeps it above borderless-fullscreen games.
  win.setAlwaysOnTop(true, 'screen-saver')

  win.on('show', () => win && keepAboveGame(win))
  win.on('blur', () => {
    if (getSettings().hideOnBlur && win && !pair() && !takingFocus(win)) win.hide()
  })

  // POE_COMPANION_TAB opens a given tab (used by the screenshot self-test).
  loadView(win, { tab: process.env['POE_COMPANION_TAB'] ?? '' })
}

/** viaPad: opened with the controller's Guide button (controller mode); otherwise mouse mode. */
function show(tab?: string, viaPad = false): void {
  if (!win) return
  setPadMode(viaPad)
  panelClosed = false
  bringBack()
  if (pair()?.isMinimized() === false && pair()!.isVisible()) pair()!.moveTop() // both come back in front of the game
  takeFocus(win)
  win.webContents.send('overlay:shown', tab ? { tab } : undefined)
}

function hide(): void {
  // Closed with the button or hotkey: the game gets keyboard focus back, no click needed.
  giveBackFocus()
  panelClosed = true
  win?.hide()
}

function toggle(): void {
  if (win?.isVisible()) hide()
  else show()
}

// ---- Passive tree editor: its own resizable window, one per build file ----
const treeWins = new Map<string, BrowserWindow>()

/** The tree window opened from the build editor's Passive Tree button: it sits beside the panel,
 *  which stays open while either of the two (or any other window of ours) is in front. */
let beside: BrowserWindow | null = null
let panelClosed = false // the player closed the panel, so going back to the tree doesn't reopen it
const pair = (): BrowserWindow | null => (beside && !beside.isDestroyed() ? beside : null)

/** The other window of the pair, if both are showing. */
function partner(w: BrowserWindow): BrowserWindow | null {
  const tree = pair()
  if (!win || !tree || !win.isVisible() || !tree.isVisible() || tree.isMinimized()) return null
  return w === win ? tree : w === tree ? win : null
}

/** Focus left a window: if it went to another program (the game), the panel hides as it always does. */
function onAnyBlur(): void {
  onLeave()
  setTimeout(() => {
    const tree = pair()
    if (!tree || !win?.isVisible() || !getSettings().hideOnBlur) return
    if (!weAreInFront() && !takingFocus(win) && !takingFocus(tree)) win.hide()
  }, 150)
}

/** Fill the screen left of the panel. */
function putBeside(w: BrowserWindow): void {
  const { workArea: a } = screen.getPrimaryDisplay()
  beside = w
  if (w.isMaximized()) w.unmaximize()
  w.setMinimumSize(Math.min(900, Math.max(600, a.width - PANEL_WIDTH)), 600)
  w.setBounds({ x: a.x, y: a.y, width: Math.max(600, a.width - PANEL_WIDTH), height: a.height })
}

function openTree(file: string, side = false): void {
  const open = treeWins.get(file)
  if (open && !open.isDestroyed()) {
    if (side && pair() !== open) putBeside(open)
    if (open.isMinimized()) open.restore()
    open.show()
    open.focus()
    return
  }
  const { workArea } = screen.getPrimaryDisplay()
  const w = new BrowserWindow({
    width: Math.min(1500, workArea.width - 80),
    height: Math.min(950, workArea.height - 60),
    minWidth: 900,
    minHeight: 600,
    title: 'Passive Tree',
    backgroundColor: '#0e0d0c',
    frame: false, // the page draws the game's own title bar and buttons
    autoHideMenuBar: true,
    ...overGameOptions(),
    webPreferences: webPreferences()
  })
  treeWins.set(file, w)
  keepOverGame(w)
  w.on('focus', () => {
    if (pair() === w && win && !win.isVisible() && !panelClosed) win.showInactive()
  })
  w.on('closed', () => {
    treeWins.delete(file)
    // its unsaved changes go with it: the simulator counts the saved tree again
    if (setDraft(file, null)) win?.webContents.send('tree:draft', { file })
    if (beside !== w) return
    beside = null
    if (win?.isVisible()) win.focus()
  })
  if (side) putBeside(w)
  loadView(w, { view: 'tree', file })
}

// ---- Filter editor: its own window, one per filter ----
const filterWins = new Map<string, BrowserWindow>()

function openFilter(file: string, online: boolean): void {
  const key = (online ? 'online:' : '') + file
  const open = filterWins.get(key)
  if (open && !open.isDestroyed()) {
    open.show()
    open.focus()
    return
  }
  const { workArea } = screen.getPrimaryDisplay()
  const w = new BrowserWindow({
    width: Math.min(1600, workArea.width - 60),
    height: Math.min(980, workArea.height - 40),
    minWidth: 1000,
    minHeight: 640,
    title: 'Filter Editor',
    transparent: true, // only the book shows, floating like the game's own
    hasShadow: false,
    frame: false,
    autoHideMenuBar: true,
    ...overGameOptions(),
    webPreferences: webPreferences()
  })
  filterWins.set(key, w)
  keepOverGame(w)
  w.on('closed', () => {
    filterWins.delete(key)
    // the overlay plays the closing sound: this window is gone before it could
    if (win && !win.isDestroyed()) win.webContents.send('filters:closed')
  })
  loadView(w, { view: 'filter', file, ...(online ? { online: '1' } : {}) })
}

/** The overlay plays the closing sound: the skill browser is gone before it could. */
const skillsClosed = (): void => {
  if (win && !win.isDestroyed()) win.webContents.send('skills:closed')
}

/** Game Bar's controller button stays off while the Guide button opens the companion. */
const wantGameBarOff = (): boolean => {
  const s = getSettings()
  const guide = Object.entries(padBindsOf(s)).some(([a, c]) => c === 'guide' && (a !== 'open' || s.gamepadGuide !== false))
  return s.gamepad !== false && guide && s.gamepadGameBar !== false
}

function applyHotkeys(): void {
  syncGameBar(wantGameBarOff())
  const key = getSettings().hotkey
  if (!useHotkey(key)) console.warn(`Could not register hotkey ${key}; another app may own it.`)
}

/** Switches the overlay's hotkey (null: none for now). False, with the old one kept, when it can't be used. */
function useHotkey(key: string | null): boolean {
  if (registeredHotkey === key) return true
  const old = registeredHotkey
  const register = (k: string): boolean => {
    // Electron skips words it doesn't know: "Banana+Q" would take plain Q
    if (!/^((Ctrl|Control|CommandOrControl|CmdOrCtrl|Alt|AltGr|Option|Shift|Super|Meta)\+)*[^+]+$/i.test(k)) return false
    try {
      return globalShortcut.register(k, toggle)
    } catch {
      return false // not a key combination
    }
  }
  if (old) globalShortcut.unregister(old)
  registeredHotkey = null
  if (!key) return true
  if (register(key)) {
    registeredHotkey = key
    tray?.setContextMenu(trayMenu(key))
    return true
  }
  if (old && register(old)) registeredHotkey = old
  return false
}

/** 16x16 gold diamond, drawn in code so there's no binary asset to ship. */
function trayIcon(): Electron.NativeImage {
  const s = 16
  const buf = Buffer.alloc(s * s * 4)
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      if (Math.abs(x - 7.5) + Math.abs(y - 7.5) > 7.5) continue
      const i = (y * s + x) * 4
      buf[i] = 0x5a // B
      buf[i + 1] = 0xa0 // G
      buf[i + 2] = 0xc8 // R
      buf[i + 3] = 0xff
    }
  return nativeImage.createFromBitmap(buf, { width: s, height: s })
}

const trayMenu = (hotkey: string): Menu =>
  Menu.buildFromTemplate([
    { label: `Show / hide (${hotkey})`, click: toggle },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ])

function createTray(): void {
  tray = new Tray(trayIcon())
  tray.setToolTip(APP_NAME)
  tray.setContextMenu(trayMenu(getSettings().hotkey))
  tray.on('click', toggle)
}

// Dev only: run against a throwaway data folder (self-tests must never touch real holdings).
// Settings and data live in %APPDATA%\exiles-codex. Folders from earlier versions are moved there
// on first start: the pre-rename name (the one place that name must stay) and 0.1.0/0.1.1's.
// If the move fails (the folder is in use), the old folder is used as it is, so nothing is lost.
// POE_COMPANION_APPDATA: self-test of that move in a scratch folder.
if (process.env['POE_COMPANION_APPDATA']) app.setPath('appData', process.env['POE_COMPANION_APPDATA'])
if (process.env['POE_COMPANION_USERDATA']) app.setPath('userData', process.env['POE_COMPANION_USERDATA'])
else app.setPath('userData', dataFolder())

function dataFolder(): string {
  const appData = app.getPath('appData')
  const target = join(appData, 'exiles-codex')
  if (existsSync(target)) return target
  for (const name of ['poe2-companion', 'Exiles Codex']) {
    const old = join(appData, name)
    if (!existsSync(old)) continue
    try {
      renameSync(old, target)
      return target
    } catch {
      return old
    }
  }
  return target
}

// Dev self-test of build import: POE_COMPANION_IMPORTTEST=<url> (use with POE_COMPANION_USERDATA
// whose settings point gameDocsDir at a scratch folder). Writes import-result.json and quits.
const importTest = process.env['POE_COMPANION_IMPORTTEST']
// Started from another AppImage program (a launcher, a terminal), its APPIMAGE and APPDIR come along. Only
// ours count: they say which file to start again and which one an update replaces.
if (process.env['APPIMAGE'] && !(process.env['APPDIR'] && process.execPath.startsWith(process.env['APPDIR'] + '/'))) {
  delete process.env['APPIMAGE']
  delete process.env['APPDIR']
}
// Linux: run as an X11 program, like the game under Proton. A Wayland one can't place its windows,
// stay above the game or have a hotkey. The switch only works from the command line, so start again with it.
if (process.platform === 'linux' && app.commandLine.getSwitchValue('ozone-platform') !== 'x11') {
  spawn(process.env['APPIMAGE'] ?? process.execPath, ['--ozone-platform=x11', ...process.argv.slice(1)], { detached: true, stdio: 'inherit' }).unref()
  app.exit(0)
} else if (importTest) {
  app.whenReady().then(async () => {
    const { importFromUrl } = await import('./services/buildImport')
    const out = join(app.getPath('userData'), 'import-result.json')
    const result = await importFromUrl(importTest).then(
      (r) => ({ ok: true, ...r }),
      (e: Error) => ({ ok: false, error: e.message })
    )
    require('node:fs').writeFileSync(out, JSON.stringify(result, null, 2))
    app.exit(0)
  })
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  startCrashLog()
  app.on('second-instance', () => show())

  app.on('browser-window-blur', onAnyBlur)
  app.whenReady().then(() => {
    initFloating({ webPreferences, loadView })
    startFocusWatch()
    createWindow()
    const stopWatchers = registerIpc({ win: () => win, hide, show, onSettings: applyHotkeys, useHotkey, openTree, openFilter, openSkills: () => openSkills(webPreferences(), loadView, skillsClosed) })
    // Dev self-test: POE_COMPANION_TREE=<build file> opens the tree editor at launch.
    if (process.env['POE_COMPANION_TREE']) openTree(process.env['POE_COMPANION_TREE'])
// Dev self-test: POE_COMPANION_FILTER=<file> (or online:<id>) opens the filter editor at launch.
const devFilter = process.env['POE_COMPANION_FILTER']
if (devFilter) openFilter(devFilter.replace(/^online:/, ''), devFilter.startsWith('online:'))
    // Dev self-test: POE_COMPANION_SKILLS=1 opens the skill browser at launch.
    if (process.env['POE_COMPANION_SKILLS']) openSkills(webPreferences(), loadView, skillsClosed)
    applyHotkeys()
    // Guide opens the panel, or brings it forward if it's open behind something; closes it if in front.
    startGamepad({ main: () => win, showMain: () => show(undefined, true), toggleMain: () => (win?.isVisible() && win.isFocused() ? hide() : show(undefined, true)), hideMain: hide, closeFloating, partner })
    createTray()
    if (!process.env['POE_COMPANION_SNAPSHOT']) prepareFloating()
    app.on('will-quit', () => {
      stopFocusWatch()
      stopGamepad()
      stopPob()
      stopSkills()
      releaseGameBar()
      stopWatchers()
      globalShortcut.unregisterAll()
    })
    // Show once on launch so it's obvious the app started.
    win?.once('ready-to-show', () => show())

    // Dev self-test: POE_COMPANION_SNAPSHOT=<file.png> renders, saves a screenshot, and quits.
    const snapPath = process.env['POE_COMPANION_SNAPSHOT']
    if (snapPath) {
      // With POE_COMPANION_TREE, shoot the tree window instead (it waits for the tree data).
      const target = process.env['POE_COMPANION_TREE'] ? [...treeWins.values()][0] : devFilter ? [...filterWins.values()][0] : win
      const delay = Number(process.env['POE_COMPANION_SNAPSHOT_DELAY'] ?? 2500)
      // Pass the page's console errors through, so a crashed render shows up in the log.
      target?.webContents.on('console-message', (e) => {
        if (e.level === 'error') console.error('RENDERER ' + e.message)
      })
      target?.webContents.once('did-finish-load', () =>
        setTimeout(async () => {
          // POE_COMPANION_SNAPSHOT_JS: script to run in the page first (e.g. zoom, click).
          const js = process.env['POE_COMPANION_SNAPSHOT_JS']
          // It may return { clicks: [{x, y}], after: "<js>" }: real mouse clicks are sent at those
          // points (through Chromium's input path, like a user), then `after` runs.
          const res = js ? await target.webContents.executeJavaScript(js).catch((e) => console.error('snapshot js', e)) : null
          for (const c of (res?.clicks ?? []) as { x: number; y: number }[]) {
            const at = { x: Math.round(c.x), y: Math.round(c.y) }
            target.webContents.sendInputEvent({ type: 'mouseMove', ...at })
            await new Promise((r) => setTimeout(r, 120))
            target.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...at })
            await new Promise((r) => setTimeout(r, 60))
            target.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...at })
            await new Promise((r) => setTimeout(r, 300))
          }
          if (res?.after) console.log('SNAPSHOT_AFTER ' + JSON.stringify(await target.webContents.executeJavaScript(res.after).catch((e) => String(e))))
          const img = await target.webContents.capturePage()
          require('node:fs').writeFileSync(snapPath, img.toPNG())
          app.quit()
        }, delay)
      )
    }
  })

  // Keep running in the tray when the window is hidden/closed.
  app.on('window-all-closed', () => {})
}
