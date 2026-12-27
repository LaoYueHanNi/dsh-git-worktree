import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PAGE_TITLES } from '../config/copy'
import { HomePage } from '../home/HomePage'
import { LangProvider } from '../i18n'
import '../styles/global.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider titles={PAGE_TITLES.home}>
      <HomePage />
    </LangProvider>
  </StrictMode>,
)
