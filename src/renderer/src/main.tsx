import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/poe.css'
import './styles/book.css'
import './styles/craft.css'
import App from './App'
import { useGameCursor } from './cursor'
import { useUiSounds } from './uiSound'
import { useWindowDrag } from './windowDrag'
import { startPad } from './pad'
import { startBinds } from './binds'
import { APP_NAME } from '../../shared/brand'

// Errors in this window go to the crash log (a file on this PC; see main/crashLog.ts).
const report = (e: unknown) => void window.poe.crashLog.report(e instanceof Error ? (e.stack ?? e.message) : String(e))
window.addEventListener('error', (e) => report(e.error ?? e.message))
window.addEventListener('unhandledrejection', (e) => report(e.reason))

// Game look-and-feel extras; a failure here must never stop the window from rendering.
try {
  useGameCursor()
  useWindowDrag()
  startBinds()
  startPad()
  // Editor windows sound like a panel opening when they appear; the overlay does on overlay:shown.
  const view = new URLSearchParams(location.search).get('view')
  useUiSounds({ openSound: view === 'tree' || view === 'filter' || view === 'skills', book: view === 'filter', gems: view === 'skills' })
} catch (e) {
  console.error(e)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

document.title = APP_NAME
