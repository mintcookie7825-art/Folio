import { FloatingNote } from './FloatingNote'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Check, ChevronLeft, ChevronRight, FileText, Quote, StickyNote, Trash2, X } from 'lucide-react'
import type { Box, PaperNote } from './model'
import './notes.css'

export type PageNote = { note: PaperNote; boxes: Box[] }

type Interval = { top: number; bottom: number }

// Find the nearest clear strip on this edge without displacing adjacent pins.
function clearPosition(y: number, min: number, max: number, blocked: Interval[]) {
  let best = Math.max(min, Math.min(max, y))
  let distance = Infinity
  function consider(end: number) {
    if (end < min) return
    const position = Math.max(min, Math.min(end, y))
    if (Math.abs(position - y) < distance) {
      best = position
      distance = Math.abs(position - y)
    }
  }
  for (const row of blocked) {
    if (row.top >= max) break
    consider(row.top)
    min = Math.max(min, row.bottom)
  }
  consider(max)
  return best
}

// Only the buttons move. The text highlight and point marker retain their original anchors.
export function NotePins({
  marks,
  sheet,
  rendered,
  height,
  flash,
  edit,
}: {
  marks: PageNote[]
  sheet: RefObject<HTMLDivElement | null>
  rendered: number
  height: number
  flash?: string
  edit: (note: PaperNote) => void
}) {
  const [edges, setEdges] = useState<{ left: Interval[]; right: Interval[] }>({ left: [], right: [] })
  useLayoutEffect(() => {
    const page = sheet.current
    const button = page?.querySelector<HTMLElement>('.note-pin')
    if (!page || !button) return
    const bounds = page.getBoundingClientRect()
    const box = button.getBoundingClientRect()
    const depth = Math.min(box.right - bounds.left, bounds.right - box.left) + 2
    const padding = box.height / 2 + 2
    const left: Interval[] = [],
      right: Interval[] = []
    for (const span of page.querySelectorAll('.textLayer span')) {
      if (span.firstChild?.nodeType !== Node.TEXT_NODE || !span.textContent?.trim()) continue
      const r = span.getBoundingClientRect()
      if (r.left >= bounds.left + depth && r.right <= bounds.right - depth) continue
      const row = { top: r.top - bounds.top - padding, bottom: r.bottom - bounds.top + padding }
      if (r.left < bounds.left + depth) left.push(row)
      if (r.right > bounds.right - depth) right.push(row)
    }
    const byTop = (a: Interval, b: Interval) => a.top - b.top
    setEdges({ left: left.sort(byTop), right: right.sort(byTop) })
  }, [sheet, rendered, height])
  const pins = marks.map(({ note, boxes }) => {
    const first = boxes[0]
    return { note, boxes, right: first.x + first.w / 2 > 0.5, y: (first.y + first.h / 2) * height }
  })
  for (const side of [false, true]) {
    const rows = pins.filter((pin) => pin.right === side).sort((a, b) => a.y - b.y)
    const inset = Math.min(16, height / 2)
    const gap = Math.min(24, (height - 2 * inset) / Math.max(1, rows.length - 1))
    let prev = inset - gap
    rows.forEach((pin, index) => {
      const last = height - inset - (rows.length - index - 1) * gap
      pin.y = clearPosition(pin.y, prev + gap, last, side ? edges.right : edges.left)
      prev = pin.y
    })
  }
  return pins.map(({ note, boxes, right, y }) => (
    <div key={note.id} className={'note-mark' + (flash === note.id ? ' focused' : '')}>
      <button
        type="button"
        className={'note-pin ' + (right ? 'right' : 'left')}
        aria-label={'메모 열기 · ' + note.text.slice(0, 65)}
        title={note.text}
        style={{ top: y }}
        onClick={() => edit(note)}
      >
        <StickyNote size={14} />
      </button>
      {boxes.map((b, i) => (
        <span
          key={i}
          className={note.excerpt ? 'note-range' : 'note-range note-point'}
          style={{
            left: b.x * 100 + '%',
            top: b.y * 100 + '%',
            width: b.w * 100 + '%',
            height: b.h * 100 + '%',
          }}
        />
      ))}
    </div>
  ))
}

export function NoteCite({
  note,
  cite,
  compact = false,
  changed = false,
}: {
  note: PaperNote
  cite: (withText: boolean) => void
  compact?: boolean
  changed?: boolean
}) {
  const [show, setShow] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const back = show && !compact
  const label = back ? '인용 옵션 닫기' : changed ? '저장 후 인용' : '채팅에 인용'
  useEffect(() => {
    if (show && compact) menu.current?.scrollIntoView({ block: 'nearest' })
  }, [show, compact])
  function choose(withText: boolean) {
    setShow(false)
    cite(withText)
  }
  return (
    <div
      className="note-cite"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setShow(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && show) {
          e.preventDefault()
          e.stopPropagation()
          setShow(false)
          trigger.current?.focus()
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="cite-toggle"
        aria-expanded={show}
        title={compact ? '메모 인용' : label}
        aria-label={compact ? '메모 인용' : label}
        disabled={!note.text.trim()}
        onClick={() => setShow(!show)}
      >
        {back ? <ChevronLeft size={17} /> : <Quote size={14} />}
        {!compact && !show && (
          <>
            {label}
            <ChevronRight size={13} />
          </>
        )}
      </button>
      {show && (
        <div className="cite-options" ref={menu}>
          <button type="button" onClick={() => choose(false)}>
            <StickyNote size={14} />
            메모만 인용
          </button>
          {note.excerpt ? (
            <button type="button" onClick={() => choose(true)}>
              <FileText size={14} />
              원문과 함께 인용
            </button>
          ) : (
            <small>위치 메모에는 원문이 없습니다.</small>
          )}
        </div>
      )}
    </div>
  )
}

export function notePages(note: PaperNote) {
  const first = note.anchors[0].page
  const last = note.anchors.at(-1)!.page
  return (first === last ? first : first + '–' + last) + '페이지'
}

export function NoteEditor({
  note,
  save,
  remove,
  close,
}: {
  note: PaperNote
  save: (note: PaperNote, withText?: boolean) => void
  remove: () => void
  close: () => void
}) {
  const [text, setText] = useState(note.text)
  const [deleting, setDeleting] = useState(false)
  const existing = !!note.text
  const draft = { ...note, text: text.trim() }
  return (
    <FloatingNote
      label={(existing ? '메모 편집' : '새 메모') + ' · ' + notePages(note)}
      cancel={() => (deleting ? setDeleting(false) : close())}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (deleting) remove()
          else if (draft.text) save(draft)
        }}
      >
        <textarea
          aria-label="메모 내용"
          readOnly={deleting}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (!deleting && e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="note-actions">
          {deleting ? (
            <span role="alert">이 메모를 삭제할까요?</span>
          ) : (
            <NoteCite
              note={draft}
              changed={draft.text !== note.text}
              cite={(withText) => save(draft, withText)}
            />
          )}
          <div className="note-buttons">
            {existing && !deleting && (
              <button
                type="button"
                className="delete-note"
                title="메모 삭제"
                onClick={() => setDeleting(true)}
              >
                <Trash2 size={15} />
              </button>
            )}
            <button
              type="button"
              title={deleting ? '삭제 취소' : '닫기'}
              onClick={() => (deleting ? setDeleting(false) : close())}
            >
              {deleting ? '취소' : <X size={17} />}
            </button>
            <button
              type="submit"
              className={'save-note' + (deleting ? ' delete-confirm' : '')}
              title={deleting ? '메모 삭제 확인' : 'Ctrl + Enter'}
              disabled={!deleting && !text.trim()}
            >
              {!deleting && <Check size={14} />}
              {deleting ? '삭제' : '저장'}
            </button>
          </div>
        </div>
      </form>
    </FloatingNote>
  )
}
