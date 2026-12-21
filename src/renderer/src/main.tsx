import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/poe.css'
import App from './App'
import { useGameCursor } from './cursor'
import { useUiSounds } from './uiSound'
import { startPad } from './pad'
import { APP_NAME } from '../../shared/brand'

// Game look-and-feel extras; a failure here must never stop the window from rendering.
try {
  useGameCursor()
  startPad()
  // Editor windows sound like a panel opening when they appear; the overlay does on overlay:shown.
  const view = new URLSearchParams(location.search).get('view')
  useUiSounds({ openSound: view === 'tree' || view === 'filter' })
} catch (e) {
  console.error(e)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

document.title = APP_NAME
