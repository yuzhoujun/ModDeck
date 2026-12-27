import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { OverlayApp } from './OverlayApp'
import { OverlayDetailApp } from './OverlayDetailApp'
import { I18nProvider } from './i18n'
import { GlobalTooltip } from './components/GlobalTooltip'
import { ensureTauriBridge } from './tauri-bridge'
import './styles.css'

ensureTauriBridge()

window.addEventListener('contextmenu', (event) => {
  const target = event.target as HTMLElement | null
  if (target) {
    const tag = target.tagName
    if (tag === 'TEXTAREA' || target.isContentEditable) return
    if (tag === 'INPUT') {
      const type = ((target as HTMLInputElement).type || 'text').toLowerCase()
      if (['text', 'search', 'password', 'url', 'email', 'number', 'tel'].includes(type)) {
        return
      }
    }
  }
  const selection = window.getSelection()
  if (selection && selection.toString().trim().length > 0) return
  event.preventDefault()
})

const mode = new URLSearchParams(window.location.search).get('mode')
if (mode === 'overlay' || mode === 'overlay-detail') {
  document.body.classList.add('overlay-body')
}
ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <I18nProvider>
    {mode === 'overlay' ? (
      <OverlayApp />
    ) : mode === 'overlay-detail' ? (
      <OverlayDetailApp />
    ) : (
      <App />
    )}
    <GlobalTooltip />
  </I18nProvider>
)
