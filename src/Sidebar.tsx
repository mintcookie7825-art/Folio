import { useEffect, useRef, useState } from 'react'

export function useWindowWidth() {
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    function resize() {
      setWidth(window.innerWidth)
    }
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  return width
}

export function useSidebarWidth(
  key: string,
  label: string,
  initial: number,
  min: number,
  max: number,
  right = false,
) {
  const [preferred, setPreferred] = useState(() => Number(localStorage.getItem(key)) || 0)
  const grab = useRef(0)
  const direction = right ? -1 : 1
  const clamp = (value: number) => Math.max(min, Math.min(max, Math.round(value)))
  const width = clamp(preferred || initial)
  useEffect(() => {
    if (preferred) localStorage.setItem(key, String(preferred))
    else localStorage.removeItem(key)
  }, [key, preferred])
  const divider = (
    <div
      className={'sidebar-resize' + (right ? ' from-right' : '')}
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={width + '픽셀'}
      tabIndex={0}
      title="드래그로 너비 조절 · 두 번 클릭하면 기본 너비"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        grab.current = direction * e.clientX - width
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          setPreferred(clamp(direction * e.clientX - grab.current))
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          setPreferred(clamp(direction * e.clientX - grab.current))
      }}
      onDoubleClick={() => setPreferred(0)}
      onKeyDown={(e) => {
        const next: Record<string, number> = {
          ArrowLeft: clamp(width - 16 * direction),
          ArrowRight: clamp(width + 16 * direction),
          Home: min,
          End: max,
          Enter: 0,
        }
        if (!Object.hasOwn(next, e.key)) return
        e.preventDefault()
        e.stopPropagation()
        setPreferred(next[e.key])
      }}
    />
  )
  return { width, divider }
}

function usePanel(key: string, initial: boolean) {
  const [open, setOpen] = useState(() => (localStorage.getItem(key) ?? String(initial)) === 'true')
  function toggle() {
    localStorage.setItem(key, String(!open))
    setOpen(!open)
  }
  return { open, toggle }
}

export function useReaderSidebars() {
  const viewport = useWindowWidth()
  const pages = usePanel('folio-pages-open', true)
  const notes = usePanel('folio-notes-open', viewport >= 1360)
  // Leave space for reading. Resizing one panel should never push the other panel's edge.
  const available = Math.max(346, viewport - 400)
  const pageBudget = Math.round(available * 0.45)
  const left = useSidebarWidth(
    'folio-pages-width',
    '페이지 사이드바 너비',
    viewport <= 1220 ? 168 : 188,
    152,
    Math.min(400, notes.open ? pageBudget : available),
  )
  const right = useSidebarWidth(
    'folio-notes-width',
    '메모 사이드바 너비',
    viewport < 960 ? 216 : 268,
    194,
    Math.max(194, Math.min(520, pages.open ? available - pageBudget : available)),
    true,
  )
  return { left: { ...left, ...pages }, right: { ...right, ...notes } }
}
