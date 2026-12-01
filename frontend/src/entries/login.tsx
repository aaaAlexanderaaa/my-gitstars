import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/styles/tokens.css'
import '@/styles/controls.css'
import '@/styles/dialogs.css'
import '@/styles/shell.css'
import { LoginPage } from '@/pages/LoginPage'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LoginPage />
  </StrictMode>,
)
