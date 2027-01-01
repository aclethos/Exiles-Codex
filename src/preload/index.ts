import { contextBridge, ipcRenderer } from 'electron'
import type { PoeApi, PoeEvent } from '../shared/types'

const call =
  (channel: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(channel, ...args)

const EVENTS: PoeEvent[] = [
  'skills:videoEnded',
  'update:status',
  'builds:changed',
  'tree:saved',
  'tree:draft',
  'sim:changed',
  'timeless:changed',
  'filters:changed',
  'filters:closed',
  'skills:closed',
  'overlay:shown',
  'holdings:changed',
  'builds:imported',
  'hideouts:changed',
  'hideouts:imported',
  'game:state',
  'game:whisper',
  'session:changed',
  'settings:changed',
  'campaign:changed',
  'price:item',
  'stash:changed',
  'quick:changed',
  'quick:done',
  'pad:state',
  'pad:status',
  'pad:captured'
]

const api: PoeApi = {
  update: { status: call('update:status'), check: call('update:check'), install: call('update:install') } as PoeApi['update'],
  discord: { status: call('discord:status') } as PoeApi['discord'],
  crashLog: { status: call('crashLog:status'), open: call('crashLog:open'), report: call('crashLog:report') } as PoeApi['crashLog'],
  hide: call('overlay:hide') as PoeApi['hide'],
  settings: {
    get: call('settings:get'),
    update: call('settings:update'),
    captureHotkey: call('settings:captureHotkey')
  } as PoeApi['settings'],
  builds: {
    dir: call('builds:dir'),
    list: call('builds:list'),
    read: call('builds:read'),
    write: call('builds:write'),
    create: call('builds:create'),
    remove: call('builds:remove'),
    categories: call('builds:categories'),
    setCategories: call('builds:setCategories'),
    importUrl: call('builds:importUrl'),
    importText: call('builds:importText'),
    openFolder: call('builds:openFolder')
  } as PoeApi['builds'],
  sim: {
    read: call('sim:read'),
    write: call('sim:write'),
    run: call('sim:run'),
    importPob: call('sim:importPob'),
    uniques: call('sim:uniques'),
    classes: call('sim:classes'),
    clipboard: call('sim:clipboard'),
    bases: call('sim:bases'),
    mods: call('sim:mods'),
    checkItem: call('sim:checkItem'),
    affinities: call('sim:affinities'),
    spirit: call('sim:spirit')
  } as PoeApi['sim'],
  filters: {
    list: call('filters:list'),
    read: call('filters:read'),
    write: call('filters:write'),
    reload: call('filters:reload'),
    create: call('filters:create'),
    remove: call('filters:remove'),
    online: call('filters:online'),
    readOnline: call('filters:readOnline'),
    ladder: call('filters:ladder'),
    getNeverSink: call('filters:getNeverSink'),
    neverSinkVersion: call('filters:neverSinkVersion'),
    open: call('filters:open'),
    openFolder: call('filters:openFolder'),
    openUrl: call('filters:openUrl'),
    bases: call('filters:bases'),
    sounds: call('filters:sounds'),
    sound: call('filters:sound'),
    folders: call('filters:folders'),
    setFolders: call('filters:setFolders')
  } as PoeApi['filters'],
  castles: { get: call('castles:get') } as PoeApi['castles'],
  ninja: { leagues: call('ninja:leagues'), categories: call('ninja:categories'), category: call('ninja:category') } as PoeApi['ninja'],
  tree: { layout: call('tree:layout'), open: call('tree:open'), attributes: call('tree:attributes'), save: call('tree:save'), draft: call('tree:draft'), jewels: call('tree:jewels'), jewelInfo: call('tree:jewelInfo'), fixes: call('tree:fixes'), fix: call('tree:fix'), setJewel: call('tree:setJewel'), tryJewel: call('tree:tryJewel'), bestJewels: call('tree:bestJewels'), tradeTimeless: call('tree:tradeTimeless') } as PoeApi['tree'],
  gems: { data: call('gems:data') } as PoeApi['gems'],
  skills: { open: call('skills:open'), book: call('skills:book'), connect: call('skills:connect') } as PoeApi['skills'],
  holdings: {
    list: call('holdings:list'),
    remove: call('holdings:remove'),
    clear: call('holdings:clear')
  } as PoeApi['holdings'],
  wealth: {
    snapshot: call('wealth:snapshot'),
    history: call('wealth:history'),
    clearHistory: call('wealth:clearHistory')
  } as PoeApi['wealth'],
  game: {
    state: call('game:state'),
    whispers: call('game:whispers'),
    clearWhispers: call('game:clearWhispers'),
    characters: call('game:characters'),
    setCharacter: call('game:setCharacter'),
    copy: call('game:copy'),
    dismissWhisper: call('game:dismissWhisper')
  } as PoeApi['game'],
  session: {
    info: call('session:info'),
    start: call('session:start'),
    stop: call('session:stop'),
    snapshot: call('session:snapshot'),
    clear: call('session:clear')
  } as PoeApi['session'],
  hideouts: {
    list: call('hideouts:list'),
    waiting: call('hideouts:waiting'),
    importUrl: call('hideouts:importUrl'),
    importData: call('hideouts:importData'),
    importDownload: call('hideouts:importDownload'),
    remove: call('hideouts:remove'),
    openSite: call('hideouts:openSite')
  } as PoeApi['hideouts'],
  campaign: { progress: call('campaign:progress'), toggle: call('campaign:toggle') } as PoeApi['campaign'],
  price: {
    current: call('price:current'),
    lookup: call('price:lookup'),
    openTrade: call('price:openTrade'),
    quickTrade: call('price:quickTrade'),
    filterAction: call('price:filterAction'),
    test: call('price:test'),
    waystoneMods: call('price:waystoneMods')
  } as PoeApi['price'],
  search: { mods: call('search:mods') } as PoeApi['search'],
  quick: { start: call('quick:start'), state: call('quick:state'), done: call('quick:done'), cancel: call('quick:cancel'), split: call('quick:split') } as PoeApi['quick'],
  guide: { open: call('guide:open') } as PoeApi['guide'],
  hud: { toggle: call('hud:toggle'), isOpen: call('hud:isOpen') } as PoeApi['hud'],
  ui: { cursor: call('ui:cursor'), fit: call('ui:fit'), size: call('ui:size'), close: call('ui:close'), clickThrough: call('ui:clickThrough'), release: call('ui:release'), window: call('ui:window'), drag: call('ui:drag') } as PoeApi['ui'],
  pad: { input: call('pad:input'), back: call('pad:back'), capture: call('pad:capture'), closeWindow: call('pad:closeWindow'), status: call('pad:status') } as PoeApi['pad'],
  stash: {
    layout: call('stash:layout'),
    prefs: call('stash:prefs'),
    setPrefs: call('stash:setPrefs'),
    open: call('stash:open')
  } as PoeApi['stash'],
  on(event, cb) {
    if (!EVENTS.includes(event)) throw new Error(`Unknown event ${event}`)
    const listener = (_e: unknown, payload?: unknown) => cb(payload)
    ipcRenderer.on(event, listener)
    return () => ipcRenderer.removeListener(event, listener)
  }
}

// a port can't cross contextBridge: it is handed to the page as a window message
ipcRenderer.on('skills:video', (e) => (globalThis as unknown as { postMessage: (m: string, to: string, ports: unknown[]) => void }).postMessage('skills-video', '*', e.ports))

contextBridge.exposeInMainWorld('poe', api)
