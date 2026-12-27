import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
  type KeyboardEvent,
} from 'react'
import { GripHorizontal } from 'lucide-react'

type Frame = { left: number; top: number; width: number; height: number }
type Bounds = { width: number; height: number }
const key = 'folio-note-window'
const minWidth = 228,
  minHeight = 136
const edge = 12,
  above = 28,
  below = 68
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(n)))

function savedFrame(): Frame | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (value && [value.left, value.top, value.width, value.height].every(Number.isFinite)) return value
  } catch {}
  return null
}

// Keep both the grip above the paper and the actions below it reachable after a window resize.
function fit(frame: Frame | null, area: Bounds): Frame {
  const width = clamp(frame?.width ?? 360, minWidth, area.width - 2 * edge)
  const height = clamp(frame?.height ?? 360, minHeight, area.height - above - below)
  return {
    width,
    height,
    left: clamp(frame?.left ?? (area.width - width) * 0.84, edge, area.width - width - edge),
    top: clamp(frame?.top ?? (area.height - height) * 0.24, above, area.height - height - below),
  }
}

export function FloatingNote({
  label,
  cancel,
  children,
}: {
  label: string
  cancel: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [area, setArea] = useState<Bounds>({ width: window.innerWidth, height: window.innerHeight })
  const [preferred, setPreferred] = useState(savedFrame)
  const start = useRef({ x: 0, y: 0, frame: fit(preferred, area) })
  const frame = fit(preferred, area)
  useLayoutEffect(() => {
    const dialog = ref.current!
    const parent = dialog.parentElement!
    const measure = () => setArea({ width: parent.clientWidth, height: parent.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(parent)
    dialog.querySelector('textarea')?.focus({ preventScroll: true })
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (preferred) localStorage.setItem(key, JSON.stringify(preferred))
    else localStorage.removeItem(key)
  }, [preferred])
  function handle(resize: boolean) {
    function change(from: Frame, dx: number, dy: number) {
      setPreferred(
        resize
          ? {
              ...from,
              width: clamp(from.width + dx, minWidth, area.width - from.left - edge),
              height: clamp(from.height + dy, minHeight, area.height - from.top - below),
            }
          : fit({ ...from, left: from.left + dx, top: from.top + dy }, area),
      )
    }
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (e.button !== 0 || !e.isPrimary) return
        e.preventDefault()
        start.current = { x: e.clientX, y: e.clientY, frame }
        e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const { x, y, frame: from } = start.current
        change(from, e.clientX - x, e.clientY - y)
      },
      onDoubleClick: () => setPreferred(null),
      onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
        const arrows: Record<string, [number, number]> = {
          ArrowLeft: [-12, 0],
          ArrowRight: [12, 0],
          ArrowUp: [0, -12],
          ArrowDown: [0, 12],
        }
        if (!Object.hasOwn(arrows, e.key)) return
        e.preventDefault()
        e.stopPropagation()
        change(frame, ...arrows[e.key])
      },
    }
  }
  return (
    <dialog
      open
      className="note-editor"
      ref={ref}
      style={frame}
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          cancel()
        }
      }}
    >
      <button
        type="button"
        className="note-move"
        aria-label="메모 이동"
        title="드래그로 메모 이동 · 두 번 클릭하면 위치와 크기 초기화"
        {...handle(false)}
      >
        <GripHorizontal size={19} />
      </button>
      {children}
      <button
        type="button"
        className="note-size"
        aria-label="메모 크기 조절"
        title="드래그로 크기 조절 · 두 번 클릭하면 위치와 크기 초기화"
        {...handle(true)}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        >
          <path d="M3 13 13 3M9 13l4-4" />
        </svg>
      </button>
    </dialog>
  )
}
