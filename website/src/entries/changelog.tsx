import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ChangelogPage } from '../changelog/ChangelogPage'
import { PAGE_TITLES } from '../config/copy'
import { LangProvider } from '../i18n'
import '../styles/global.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider titles={PAGE_TITLES.changelog}>
      <ChangelogPage />
    </LangProvider>
  </StrictMode>,
)
