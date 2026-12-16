import React from 'react'
import { createRoot } from 'react-dom/client'
import { mountCompanionWindow } from './companionEntry.js'
import './styles.css'
import './app/app.css'
import './app/shell.css'
import './app/workspace.css'

const root = createRoot(document.getElementById('root')!)
if (new URLSearchParams(window.location.search).get('companion') === '1') {
  document.documentElement.classList.add('codic-companion-window')
  void mountCompanionWindow(root)
} else {
  void import('./app/AppRoot').then(({ default: AppRoot }) => {
    root.render(<React.StrictMode><AppRoot /></React.StrictMode>)
  })
}
