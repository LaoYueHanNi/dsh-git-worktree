import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Lang } from './config/site'

const STORAGE_KEY = 'dsh-git-worktree-site-lang'

function detectInitialLang(): Lang {
  try {
    const params = new URLSearchParams(window.location.search)
    const fromQuery = params.get('lang')
    if (fromQuery === 'zh' || fromQuery === 'en') return fromQuery
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored === 'zh' || stored === 'en') return stored
  } catch {
    // localStorage 不可用时回退到浏览器语言
  }
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

interface LangContextValue {
  lang: Lang
  setLang: (lang: Lang) => void
  toggleLang: () => void
}

const LangContext = createContext<LangContextValue | null>(null)

export function LangProvider({ children, titles }: { children: ReactNode; titles: Record<Lang, string> }) {
  const [lang, setLangState] = useState<Lang>(detectInitialLang)

  const setLang = useCallback((next: Lang) => {
    setLangState(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // 忽略隐私模式写入失败
    }
  }, [])

  const toggleLang = useCallback(() => setLang(lang === 'zh' ? 'en' : 'zh'), [lang, setLang])

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
    document.title = titles[lang]
  }, [lang, titles])

  const value = useMemo(() => ({ lang, setLang, toggleLang }), [lang, setLang, toggleLang])
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>
}

export function useLang(): LangContextValue {
  const ctx = useContext(LangContext)
  if (!ctx) throw new Error('useLang must be used inside <LangProvider>')
  return ctx
}

/** 双语就地取值：pick({ zh: '...', en: '...' }) */
export function usePick() {
  const { lang } = useLang()
  return useCallback(<T,>(value: Record<Lang, T>): T => value[lang], [lang])
}
