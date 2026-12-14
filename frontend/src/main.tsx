import '@fontsource-variable/manrope'
import '@fontsource/jetbrains-mono/400.css'
import './index.css'
import './components.css'
import './money/money.css'
import './tasks/tasks.css'
import './notes/notes.css'
import './search/search.css'
import './lock/lock.css'
import './spaces/spaces.css'
import './onboarding/onboarding.css'
import './pwa'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'

import { App } from './App'
import { captureInvite } from './spaces/actions'
import { applyTheme } from './theme'

applyTheme()
// Открыли ссылку-приглашение: запомнить до входа и убрать секрет из адреса — до роутера.
captureInvite()

// Chrome на Android по долгому нажатию на плитку-ссылку открывает меню браузера («Открыть в новой
// вкладке»), а плитка в это время теряет скругления. В приложении это лишнее; ссылки в тексте заметки
// и правый клик мышью (на компьютере) работают как обычно.
document.addEventListener('contextmenu', (e) => {
  const t = e.target instanceof Element ? e.target : null
  if ((e as PointerEvent).pointerType === 'touch' && t?.closest('a') && !t.closest('.md')) e.preventDefault()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
