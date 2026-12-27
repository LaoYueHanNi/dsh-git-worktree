import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PAGE_TITLES } from '../config/copy'
import { LangProvider } from '../i18n'
import { ShowcasePage } from '../showcase/ShowcasePage'
import '../styles/global.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider titles={PAGE_TITLES.showcase}>
      <ShowcasePage />
    </LangProvider>
  </StrictMode>,
)
