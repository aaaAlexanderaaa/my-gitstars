import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/styles/tokens.css'
import '@/styles/controls.css'
import '@/styles/facets.css'
import '@/styles/cards.css'
import '@/styles/dialogs.css'
import '@/styles/shell.css'
import { DashboardPage } from '@/pages/DashboardPage'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DashboardPage />
  </StrictMode>,
)
