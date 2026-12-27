import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import type { Catalog } from './model'

export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog>({ current: '', docs: [], folders: [] })
  useEffect(() => {
    const off = window.folio.onCatalog(setCatalog)
    window.folio.catalog().then(setCatalog)
    return off
  }, [])
  return catalog
}

const themeKey = 'folio-theme'
const paperKey = 'folio-original-paper'
function applyTheme() {
  const dark = localStorage.getItem(themeKey) === 'dark'
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.classList.toggle('night-paper', dark && localStorage.getItem(paperKey) !== 'true')
  window.folio.appearance(dark, !!document.querySelector('main.chat-open'))
  return dark
}
applyTheme()
export function ThemeButton() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark')
  useEffect(() => {
    function sync() {
      setDark(applyTheme())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const label = dark ? '밝은 테마로 전환' : '어두운 테마로 전환'
  return (
    <button
      className="icon theme"
      title={label}
      aria-label={label}
      onClick={() => {
        localStorage.setItem(themeKey, dark ? 'light' : 'dark')
        setDark(applyTheme())
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
}

export function PaperColorButton() {
  const [original, setOriginal] = useState(localStorage.getItem(paperKey) === 'true')
  return (
    <button
      className="paper-mode"
      title={original ? 'PDF도 어둡게 보기' : 'PDF 원본 색상으로 보기'}
      aria-pressed={original}
      onClick={() => {
        localStorage.setItem(paperKey, String(!original))
        setOriginal(!original)
        applyTheme()
      }}
    >
      원본 색상
    </button>
  )
}
