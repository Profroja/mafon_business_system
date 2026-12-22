import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './i18n'
import './index.css'
import App from './App'
import { useSession } from './store/session'
import { reloadForNewVersion } from './lib/reload'

void useSession.getState().init()

// A new version was deployed while this page was open: load it instead of failing
window.addEventListener('vite:preloadError', (e) => {
  if (reloadForNewVersion()) e.preventDefault()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
