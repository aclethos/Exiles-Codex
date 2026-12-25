import { useEffect, useRef, useState } from 'react'
import { Divider, TitlePlaque } from './components/Ornaments'
import BuildsView from './views/BuildsView'
import FiltersView from './views/FiltersView'
import EconomyView from './views/EconomyView'
import WealthView from './views/WealthView'
import CraftView from './views/CraftView'
import WarMapView from './views/WarMapView'
import SettingsView from './views/SettingsView'
import TreeEditor from './views/TreeEditor'
import FilterEditor from './views/FilterEditor'
import SkillBrowser from './views/SkillBrowser'
import PlayView from './views/PlayView'
import PricePopup from './float/PricePopup'
import GuideOverlay from './float/GuideOverlay'
import StashOverlay from './float/StashOverlay'
import WhisperCards from './float/WhisperCards'
import QuickCopyWindow from './float/QuickCopyWindow'
import CampaignHud from './float/CampaignHud'
import UpdatePrompt from './components/UpdatePrompt'
import { usePadConnected } from './pad'
import PadIcon from './components/PadIcon'

const TABS = {
  Play: PlayView,
  Builds: BuildsView,
  Crafting: CraftView,
  Filters: FiltersView,
  Economy: EconomyView,
  Wealth: WealthView,
  War: WarMapView
} as const

// Settings opens from the gear beside the close button, not from the tab rail.
const VIEWS = { ...TABS, Settings: SettingsView } as const

type Tab = keyof typeof VIEWS

export default function App() {
  // The passive tree editor runs in its own window.
  const view = new URLSearchParams(location.search).get('view')
  if (view === 'tree') return <TreeEditor />
  if (view === 'filter') return <FilterEditor />
  if (view === 'skills') return <SkillBrowser />
  if (view === 'price') return <PricePopup />
  if (view === 'guide') return <GuideOverlay />
  if (view === 'stash') return <StashOverlay />
  if (view === 'whisper') return <WhisperCards />
  if (view === 'quick') return <QuickCopyWindow />
  if (view === 'hud') return <CampaignHud />
  return <Overlay />
}

function Overlay() {
  const [tab, setTab] = useState<Tab>(() => {
    const t = new URLSearchParams(location.search).get('tab')
    return t && t in VIEWS ? (t as Tab) : 'Builds'
  })
  const View = VIEWS[tab]

  // Main process may ask for a tab when it shows the overlay.
  useEffect(
    () =>
      window.poe.on('overlay:shown', (p) => {
        const t = (p as { tab?: string } | undefined)?.tab
        if (t && t in VIEWS) setTab(t as Tab)
      }),
    []
  )

  return (
    <div className="overlay">
      <div className="panel">
        <header className="panel-head">
          <TitlePlaque title={tab} />
          <button
            data-pad-menu
            className={`gear-btn${tab === 'Settings' ? ' active' : ''}`}
            title="Settings"
            onClick={() => setTab(tab === 'Settings' ? 'Builds' : 'Settings')}
          />
          <button className="close-x" title="Hide" onClick={() => window.poe.hide()}>
            ×
          </button>
        </header>

        <TabRail tab={tab} setTab={setTab} />

        <Divider className="under-tabs" />
        <main className="panel-body">
          <View />
        </main>
      </div>
      <UpdatePrompt />
    </div>
  )
}

/** The stone tabs; carets appear at the ends and pan the strip when the tabs don't all fit. */
function TabRail({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const pad = usePadConnected()
  const strip = useRef<HTMLDivElement>(null)
  const [can, setCan] = useState({ left: false, right: false })

  const measure = (): void => {
    const el = strip.current
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setCan((c) => (c.left === left && c.right === right ? c : { left, right }))
  }

  useEffect(() => {
    const el = strip.current
    if (!el) return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    for (const c of Array.from(el.children)) ro.observe(c)
    measure()
    return () => ro.disconnect()
  }, [])

  // keep the open tab in view
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [tab])

  const pan = (dir: number): void => {
    const el = strip.current
    if (el) el.scrollBy({ left: dir * Math.max(80, el.clientWidth * 0.6), behavior: 'smooth' })
  }

  const show = can.left || can.right
  return (
    <nav className={`tabs${show ? ' panning' : ''}${pad ? ' with-pad' : ''}`}>
      {pad && <PadIcon className="pad-hint lb" action="tabPrev" />}
      {show && <button className="tab-caret left" disabled={!can.left} title="Scroll tabs left" onClick={() => pan(-1)} />}
      <div className="tab-strip" ref={strip} onScroll={measure} data-pad-tabs=".tab">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <button key={t} data-tab={t} className={`tab ${t === tab ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {show && <button className="tab-caret right" disabled={!can.right} title="Scroll tabs right" onClick={() => pan(1)} />}
      {pad && <PadIcon className="pad-hint rb" action="tabNext" />}
    </nav>
  )
}
