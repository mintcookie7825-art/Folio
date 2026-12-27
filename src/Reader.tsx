import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Page } from 'react-pdf'
import { PaperColorButton } from './Appearance'
import { watchSelection } from './watchSelection'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Expand,
  FileText,
  Minus,
  PanelLeft,
  PanelRight,
  Plus,
  Quote as QuoteIcon,
  RotateCw,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react'
import {
  pageText,
  type Quote,
  type PaperNote,
  type Workspace,
  type WorkspacePatch,
  type Attachment,
} from './model'
import { useReaderSidebars } from './Sidebar'
import { NoteSidebar } from './NoteSidebar'
import { NoteEditor, NotePins, type PageNote } from './Notes'

type Selection = { quotes: Quote[]; x: number; y: number }
export type Destination = { page: number; y?: number; quote?: string; note?: string }
type Props = {
  copyText: (text: string, success: string) => Promise<boolean>
  pdf: PDFDocumentProxy
  active: boolean
  data: Workspace
  patch: WorkspacePatch
  jump: Destination | null
  go: (d: Destination) => void
  attach: (q: Attachment[]) => void
  notify: (s: string) => void
}

function readSelection(root: HTMLElement): Selection | null {
  const selection = window.getSelection()
  if (
    !selection?.rangeCount ||
    selection.isCollapsed ||
    !root.contains(selection.anchorNode) ||
    !root.contains(selection.focusNode)
  )
    return null
  const range = selection.getRangeAt(0)
  const quotes: Quote[] = []
  for (const el of root.querySelectorAll<HTMLElement>('.sheet .textLayer')) {
    if (!range.intersectsNode(el)) continue
    const partial = range.cloneRange()
    if (!el.contains(partial.startContainer)) partial.setStart(el, 0)
    if (!el.contains(partial.endContainer)) partial.setEnd(el, el.childNodes.length)
    const fragment = partial.cloneContents()
    fragment.querySelectorAll('br').forEach((br) => br.replaceWith('\n'))
    const text = (fragment.textContent || '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    const page = Number(el.closest<HTMLElement>('.sheet')!.dataset.page)
    const r = el.getBoundingClientRect()
    const boxes = Array.from(partial.getClientRects())
      .filter((b) => b.width > 0.5 && b.height > 1 && b.height < r.height * 0.4)
      .map((b) => ({
        x: (b.left - r.left) / r.width,
        y: (b.top - r.top) / r.height,
        w: b.width / r.width,
        h: b.height / r.height,
      }))
    quotes.push({ id: crypto.randomUUID(), text, page, boxes })
  }
  if (!quotes.length) return null
  const r = range.getBoundingClientRect()
  return {
    quotes,
    x: Math.max(175, Math.min(window.innerWidth - 175, r.left + r.width / 2)),
    y:
      r.top - 52 > root.getBoundingClientRect().top
        ? r.top - 52
        : Math.min(r.bottom + 8, window.innerHeight - 55),
  }
}

function useVisible(defaultVisible: boolean) {
  const el = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(defaultVisible)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: '650px 0px',
    })
    observer.observe(el.current!)
    return () => observer.disconnect()
  }, [])
  return { el, visible }
}
const Thumbnail = memo(function Thumbnail({
  n,
  width,
  selected,
  go,
}: {
  n: number
  width: number
  selected: boolean
  go: (d: Destination) => void
}) {
  const { el, visible } = useVisible(n < 6)
  const [ratio, setRatio] = useState(1.294)
  return (
    <div ref={el} className={'thumb-wrap' + (selected ? ' selected' : '')} data-thumb={n}>
      <button
        className="thumbnail"
        onClick={() => go({ page: n })}
        aria-label={n + '페이지로 이동'}
        aria-current={selected ? 'page' : undefined}
      >
        <div className="mini" style={{ width, height: Math.round(width * ratio) }}>
          {visible && (
            <Page
              width={width}
              pageNumber={n}
              loading={null}
              renderAnnotationLayer={false}
              renderTextLayer={false}
              devicePixelRatio={1.6}
              onLoadSuccess={(p) => setRatio(p.originalHeight / p.originalWidth)}
            />
          )}
        </div>
        <span>{n}</span>
      </button>
    </div>
  )
})

const PDFSheet = memo(function PDFSheet({
  n,
  width,
  rotation,
  initialRatio,
  quotes,
  notes,
  editNote,
  term,
  flash,
}: {
  n: number
  width: number
  rotation: number
  initialRatio: number
  quotes: Quote[]
  notes?: PageNote[]
  editNote: (note: PaperNote) => void
  term: string
  flash?: string
}) {
  const { el, visible } = useVisible(n <= 2)
  const [metrics, setMetrics] = useState<{ ratio: number; angle: number }>()
  const ratio = metrics?.ratio ?? initialRatio
  const height = Math.round(width * (rotation % 180 ? 1 / ratio : ratio))
  const [rendered, setRendered] = useState(0)
  const onText = useCallback(() => setRendered((x) => x + 1), [])
  useEffect(() => {
    if (!visible || !term || !el.current) return
    const key = 'result-' + n
    const ranges = new Highlight()
    const spans = el.current.querySelectorAll('.textLayer span')
    for (const span of spans) {
      const node = span.firstChild
      if (node?.nodeType !== Node.TEXT_NODE) continue
      const text = (node.textContent || '').toLowerCase()
      let i = text.indexOf(term)
      while (i !== -1) {
        const range = new Range()
        range.setStart(node, i)
        range.setEnd(node, i + term.length)
        ranges.add(range)
        i = text.indexOf(term, i + term.length)
      }
    }
    CSS.highlights.set(key, ranges)
    const style = document.createElement('style')
    style.textContent = '::highlight(' + key + '){background:#ffd443aa;color:transparent}'
    document.head.append(style)
    return () => {
      CSS.highlights.delete(key)
      style.remove()
    }
  }, [term, n, visible, rendered])
  return (
    <div ref={el} className="sheet" data-page={n} style={{ width, height }}>
      {visible && (
        <Page
          pageNumber={n}
          width={width}
          loading={null}
          error={<div className="center">페이지를 불러오지 못했습니다.</div>}
          renderAnnotationLayer={false}
          rotate={metrics ? (metrics.angle + rotation) % 360 : undefined}
          onLoadSuccess={(p) => {
            const v = p.getViewport({ scale: 1 })
            setMetrics({ ratio: v.height / v.width, angle: p.rotate })
          }}
          devicePixelRatio={Math.min(2, Math.max(1.5, devicePixelRatio), Math.sqrt(14e6 / width / height))}
          onRenderTextLayerSuccess={onText}
        />
      )}
      {visible && notes && (
        <NotePins
          marks={notes}
          sheet={el}
          rendered={rendered}
          height={height}
          flash={flash}
          edit={editNote}
        />
      )}
      {visible &&
        flash &&
        quotes
          .filter((q) => q.page === n && q.id === flash)
          .map((q) =>
            q.boxes.map((b, i) => (
              <div
                key={q.id + i}
                className="highlight-box"
                style={{
                  left: b.x * 100 + '%',
                  top: b.y * 100 + '%',
                  width: b.w * 100 + '%',
                  height: b.h * 100 + '%',
                }}
              />
            )),
          )}
    </div>
  )
})

type Side = 'pages' | 'bookmarks' | 'quotes'
const tabs = [
  ['pages', '페이지', FileText],
  ['bookmarks', '북마크', Bookmark],
  ['quotes', '인용', QuoteIcon],
] as const
export function Reader({ pdf, active, data, patch, go, jump, attach, notify, copyText }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const { left, right } = useReaderSidebars()
  const thumbnailWidth = Math.round(left.width * 0.63)
  const [side, setSide] = useState<Side>('pages')
  const [scale, setScale] = useState<number | 'auto' | 'fit' | 'page'>('auto')
  const [rotation, setRotation] = useState(0)
  const [size, setSize] = useState({ w: 1000, h: 800 })
  const [ratio, setRatio] = useState(1.294)
  const [entry, setEntry] = useState('')
  const [editing, setEditing] = useState(false)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [placing, setPlacing] = useState(false)
  const [editingNote, setEditingNote] = useState<PaperNote>()
  const [noteFilter, setNoteFilter] = useState('all')
  const newNoteFolder = right.open ? data.noteFolders.find((f) => f.id === noteFilter)?.id : undefined
  const editNote = useCallback(
    (note: PaperNote) => {
      if (editingNote) {
        if (editingNote.id !== note.id) notify('작성 중인 메모를 먼저 저장하거나 닫아 주세요.')
        else document.querySelector<HTMLTextAreaElement>('.note-editor textarea')?.focus()
        return
      }
      setPlacing(false)
      setEditingNote(!note.text && newNoteFolder ? { ...note, folder: newNoteFolder } : note)
    },
    [editingNote, notify, newNoteFolder],
  )
  const [search, setSearch] = useState(false)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<number[]>([])
  const [finding, setFinding] = useState(false)
  const [flash, setFlash] = useState<string>()
  const page = data.page
  const [pageNumbers] = useState(() => Array.from({ length: pdf.numPages }, (_, i) => i + 1))
  const currentMarks = data.bookmarks.includes(page)
  const pageNotes = useMemo(() => {
    const byPage = new Map<number, PageNote[]>()
    for (const note of data.notes) {
      for (const { page, boxes } of note.anchors) {
        if (!byPage.has(page)) byPage.set(page, [])
        byPage.get(page)!.push({ note, boxes: boxes.map((b) => turnBox(b, rotation)) })
      }
    }
    return byPage
  }, [data.notes, rotation])
  const visibleQuotes = useMemo(
    () =>
      rotation
        ? data.quotes.map((q) => ({ ...q, boxes: q.boxes.map((b) => turnBox(b, rotation)) }))
        : data.quotes,
    [data.quotes, rotation],
  )
  const fit = Math.max(320, size.w - 70)
  const width = Math.round(
    scale === 'auto'
      ? Math.min(816, fit)
      : scale === 'fit'
        ? fit
        : scale === 'page'
          ? Math.min(fit, (size.h - 46) / (rotation % 180 ? 1 / ratio : ratio))
          : (816 * scale) / 100,
  )
  const percent = Math.round(width / 8.16)
  const term = query.trim().toLowerCase()
  const anchor = useRef({ page, y: 0 })
  const scrollTo = (d: Destination) => {
    const box = scroller.current!
    const el = box.querySelector<HTMLElement>('[data-page="' + d.page + '"]')
    if (!el) return
    const target = d.note
      ? pageNotes.get(d.page)?.find((mark) => mark.note.id === d.note)?.boxes[0]
      : d.quote && visibleQuotes.find((q) => q.id === d.quote)?.boxes[0]
    const y = target ? target.y : (d.y ?? 0)
    box.scrollTop = el.offsetTop + y * el.offsetHeight - (d.quote || d.note ? box.clientHeight * 0.32 : 24)
    if (target && el.offsetWidth > box.clientWidth) {
      const center = el.offsetLeft + (target.x + target.w / 2) * el.offsetWidth
      box.scrollLeft = Math.max(0, center - box.clientWidth / 2)
    }
  }

  useLayoutEffect(() => {
    const el = scroller.current!
    const resize = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    pdf.getPage(1).then((p) => {
      const v = p.getViewport({ scale: 1 })
      setRatio(v.height / v.width)
    })
    return () => observer.disconnect()
  }, [pdf])
  useLayoutEffect(() => {
    scrollTo(anchor.current)
    setSelection(null)
  }, [width, rotation, ratio])
  useLayoutEffect(() => {
    if (!jump) return
    scrollTo(jump)
    setFlash(jump.note ?? jump.quote)
    const timer = setTimeout(() => setFlash(undefined), 1300)
    return () => clearTimeout(timer)
  }, [jump])
  useEffect(() => {
    const list = rail.current
    if (!list || side !== 'pages') return
    const item = list.querySelector<HTMLElement>('[data-thumb="' + page + '"]')
    if (
      item &&
      (item.offsetTop < list.scrollTop ||
        item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight)
    )
      list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2
  }, [page, left.open, side, thumbnailWidth])
  useEffect(() => {
    if (!active) {
      setSelection(null)
      setPlacing(false)
      setFlash(undefined)
      return
    }
    function key(e: KeyboardEvent) {
      if (document.querySelector('dialog:modal')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setSearch(true)
        requestAnimationFrame(() => searchBox.current?.select())
      }
      if (e.key === 'Escape') {
        setPlacing(false)
        setSearch(false)
        setFlash(undefined)
        window.getSelection()?.removeAllRanges()
        setSelection(null)
        setQuery('')
      }
      if ((e.target as HTMLElement)?.matches('input, textarea, select, dialog *')) return
      if (e.ctrlKey && ['+', '=', '-', '0'].includes(e.key)) {
        e.preventDefault()
        setScale(e.key === '0' ? 100 : Math.max(40, Math.min(300, percent + (e.key === '-' ? -10 : 10))))
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        go({ page: Math.max(1, Math.min(pdf.numPages, page + (e.key === 'ArrowLeft' ? -1 : 1))) })
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [active, percent, page, go, pdf])
  useEffect(() => {
    if (!active || placing || editingNote) return
    return watchSelection(
      '.pages',
      () => setSelection(readSelection(scroller.current!)),
      () => setSelection(null),
    )
  }, [active, placing, editingNote])
  useEffect(() => {
    let stopped = false
    setFound([])
    setFinding(!!term)
    if (!term) return
    const timer = setTimeout(async () => {
      const results: number[] = []
      for (let n = 1; n <= pdf.numPages; n++) {
        if (stopped) return
        if ((await pageText(pdf, n)).toLowerCase().includes(term)) results.push(n)
      }
      if (!stopped) {
        setFound(results)
        setFinding(false)
        if (results.length) go({ page: results[0] })
      }
    }, 260)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [term, pdf, go])
  function findNext(step: number) {
    if (!found.length) return
    const next =
      step === 1
        ? (found.find((n) => n > page) ?? found[0])
        : (found.findLast((n) => n < page) ?? found.at(-1)!)
    go({ page: next })
  }
  function onScroll() {
    const box = scroller.current!
    const top = box.scrollTop + 24
    let lo = 0,
      hi = box.children.length - 1
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if ((box.children[mid] as HTMLElement).offsetTop <= top + box.clientHeight * 0.25) lo = mid
      else hi = mid - 1
    }
    const el = box.children[lo] as HTMLElement
    if (!el) return
    anchor.current = { page: lo + 1, y: (top - el.offsetTop) / el.offsetHeight }
    if (page !== lo + 1) patch({ page: lo + 1 })
    setSelection(null)
  }
  function bookmark(p: number) {
    patch({
      bookmarks: data.bookmarks.includes(p)
        ? data.bookmarks.filter((n) => n !== p)
        : [...data.bookmarks, p].sort((a, b) => a - b),
    })
  }
  function clearSelection() {
    setFlash(undefined)
    window.getSelection()?.removeAllRanges()
    setSelection(null)
  }
  // Store every anchor in the PDF's original orientation, independent of zoom and rotation.
  function originalBoxes(qs: Quote[]) {
    return qs.map((q) => ({ ...q, boxes: q.boxes.map((b) => turnBox(b, (360 - rotation) % 360)) }))
  }
  function togglePlace() {
    if (editingNote) return notify('작성 중인 메모를 먼저 저장하거나 닫아 주세요.')
    clearSelection()
    setPlacing(!placing)
  }
  function annotateSelection(qs: Quote[]) {
    clearSelection()
    const anchors = originalBoxes(qs)
      .filter((q) => q.boxes.length)
      .map(({ page, boxes }) => ({ page, boxes }))
    if (!anchors.length) return notify('메모할 위치를 직접 선택해 주세요.')
    editNote({ id: crypto.randomUUID(), text: '', anchors, excerpt: qs.map((q) => q.text).join('\n') })
  }
  function placeAt(e: React.MouseEvent<HTMLDivElement>) {
    if (!placing) return
    const sheet = (e.target as HTMLElement).closest<HTMLElement>('.sheet')
    if (!sheet) return
    e.preventDefault()
    e.stopPropagation()
    const r = sheet.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return
    const point = turnBox(
      { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, w: 0, h: 0 },
      (360 - rotation) % 360,
    )
    setPlacing(false)
    editNote({
      id: crypto.randomUUID(),
      text: '',
      anchors: [{ page: Number(sheet.dataset.page), boxes: [point] }],
    })
  }
  function citeNote(note: PaperNote, withText: boolean) {
    attach([
      {
        kind: 'note',
        id: crypto.randomUUID(),
        noteId: note.id,
        text: note.text,
        page: note.anchors[0].page,
        endPage: note.anchors.at(-1)!.page,
        ...(withText && note.excerpt ? { excerpt: note.excerpt } : {}),
      },
    ])
  }
  function saveNote(note: PaperNote, withText?: boolean) {
    // A floating editor can stay open while the sidebar moves or stars this note.
    patch((d) => ({
      notes: d.notes.some((n) => n.id === note.id)
        ? d.notes.map((n) => (n.id === note.id ? { ...n, text: note.text } : n))
        : [...d.notes, { ...note, folder: d.noteFolders.find((f) => f.id === note.folder)?.id }],
    }))
    setEditingNote(undefined)
    if (withText === undefined) notify('메모를 저장했습니다.')
    else citeNote(note, withText)
  }
  return (
    <div className="reader">
      <div className="toolbar">
        <div className="tools start">
          <button
            className={'icon' + (left.open ? ' active' : '')}
            title="사이드바"
            aria-label="페이지 사이드바"
            aria-expanded={left.open}
            onClick={left.toggle}
          >
            <PanelLeft />
          </button>
          <span className="divider" />
          <button
            className="icon"
            title="이전 페이지"
            disabled={page === 1}
            onClick={() => go({ page: page - 1 })}
          >
            <ChevronLeft />
          </button>
          <form
            className="pager"
            onSubmit={(e) => {
              e.preventDefault()
              ;(e.currentTarget.elements[0] as HTMLInputElement).blur()
            }}
          >
            <input
              aria-label="페이지 번호"
              value={editing ? entry : page}
              inputMode="numeric"
              onFocus={(e) => {
                setEntry(String(page))
                setEditing(true)
                e.target.select()
              }}
              onChange={(e) => setEntry(e.target.value.replace(/\D/g, ''))}
              onBlur={() => {
                setEditing(false)
                if (+entry > 0) go({ page: Math.min(pdf.numPages, +entry) })
              }}
            />
            <span>/</span>
            {pdf.numPages}
          </form>
          <button
            className="icon"
            title="다음 페이지"
            disabled={page === pdf.numPages}
            onClick={() => go({ page: page + 1 })}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="tools zoom">
          <button
            className="icon"
            title="축소"
            disabled={percent <= 40}
            onClick={() => setScale(Math.max(40, percent - 10))}
          >
            <Minus />
          </button>
          <div className="zoom-value">
            {percent}%<ChevronDown size={14} />
            <select aria-label="배율" value="" onChange={(e) => setScale(Number(e.target.value))}>
              <option value="" disabled>
                배율 선택
              </option>
              {[50, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300].map((n) => (
                <option key={n} value={n}>
                  {n}%
                </option>
              ))}
            </select>
          </div>
          <button
            className="icon"
            title="확대"
            disabled={percent >= 300}
            onClick={() => setScale(Math.min(300, percent + 10))}
          >
            <Plus />
          </button>
          <span className="divider" />
          <button
            className={'icon' + (scale === 'fit' ? ' active' : '')}
            title="너비에 맞추기"
            onClick={() => setScale(scale === 'fit' ? 100 : 'fit')}
          >
            <svg
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M2 4v16M22 4v16M5 12h14M9 8l-4 4 4 4m6-8 4 4-4 4" />
            </svg>
          </button>
          <button
            className={'icon' + (scale === 'page' ? ' active' : '')}
            title="한 페이지 보기"
            onClick={() => setScale(scale === 'page' ? 100 : 'page')}
          >
            <Expand />
          </button>
          <button
            className="icon"
            title="시계 방향으로 회전"
            onClick={() => setRotation((rotation + 90) % 360)}
          >
            <RotateCw />
          </button>
        </div>
        <div className="tools end">
          <PaperColorButton />
          <button
            className={'icon' + (placing ? ' active' : '')}
            title="위치 메모 추가"
            aria-pressed={placing}
            onClick={togglePlace}
          >
            <StickyNote />
          </button>
          <button
            className={'icon' + (search ? ' active' : '')}
            title="문서 검색 (Ctrl + F)"
            onClick={() => {
              setSearch(!search)
              setQuery('')
              requestAnimationFrame(() => searchBox.current?.focus())
            }}
          >
            <Search />
          </button>
          <button
            className={'icon' + (currentMarks ? ' active' : '')}
            title={currentMarks ? '북마크 해제' : '북마크 추가'}
            onClick={() => bookmark(page)}
          >
            <Bookmark fill={currentMarks ? 'currentColor' : 'none'} />
          </button>
          <button
            className={'icon notes-toggle' + (right.open ? ' active' : '')}
            title="메모"
            aria-label="메모 사이드바"
            aria-expanded={right.open}
            onClick={right.toggle}
          >
            <PanelRight />
            <span>메모</span>
          </button>
        </div>
      </div>
      {search && (
        <div className="search-box">
          <Search size={17} />
          <input
            ref={searchBox}
            aria-label="검색어"
            placeholder="문서에서 찾기"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') findNext(e.shiftKey ? -1 : 1)
            }}
          />
          <span>
            {finding
              ? '검색 중'
              : term
                ? found.length
                  ? found.indexOf(page) + 1 + ' / ' + found.length + '쪽'
                  : '결과 없음'
                : ''}
          </span>
          <button
            className="icon"
            title="이전 검색 페이지"
            disabled={!found.length}
            onClick={() => findNext(-1)}
          >
            <ChevronUp />
          </button>
          <button
            className="icon"
            title="다음 검색 페이지"
            disabled={!found.length}
            onClick={() => findNext(1)}
          >
            <ChevronDown />
          </button>
          <button
            className="icon"
            title="검색 닫기"
            onClick={() => {
              setSearch(false)
              setQuery('')
            }}
          >
            <X />
          </button>
        </div>
      )}
      <div className="workarea">
        {left.open && (
          <aside className="rail" aria-label="페이지 탐색" style={{ width: left.width }}>
            {left.divider}
            <div className="rail-tabs">
              {tabs.map(([id, label, Icon]) => (
                <button
                  key={id}
                  className={side === id ? 'chosen' : ''}
                  title={label}
                  aria-label={label}
                  aria-pressed={side === id}
                  onClick={() => setSide(id)}
                >
                  <Icon size={17} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <div ref={rail} className="rail-list" key={side}>
              {side === 'pages' &&
                pageNumbers.map((n) => (
                  <Thumbnail key={n} n={n} width={thumbnailWidth} selected={n === page} go={go} />
                ))}
              {side === 'bookmarks' &&
                (data.bookmarks.length ? (
                  data.bookmarks.map((n) => (
                    <div className="bookmark-row" key={n}>
                      <button onClick={() => go({ page: n })}>
                        <Bookmark size={15} fill="currentColor" />
                        {n}페이지
                      </button>
                      <button title="북마크 해제" className="icon" onClick={() => bookmark(n)}>
                        <X />
                      </button>
                    </div>
                  ))
                ) : (
                  <div className="rail-empty">
                    <Bookmark />
                    북마크한 페이지가
                    <br />
                    여기에 표시됩니다.
                  </div>
                ))}
              {side === 'quotes' &&
                (data.quotes.length ? (
                  [...data.quotes].reverse().map((q) => (
                    <div className="saved-quote" key={q.id}>
                      <button
                        onClick={() => go({ page: q.page, y: turnBox(q.boxes[0], rotation)?.y, quote: q.id })}
                      >
                        <b>p. {q.page}</b>
                        <span>{q.text}</span>
                      </button>
                      <div>
                        <button onClick={() => attach([q])}>
                          <QuoteIcon size={13} />
                          다시 인용
                        </button>
                        <button
                          title="보관함에서 삭제"
                          onClick={() => patch({ quotes: data.quotes.filter((i) => i.id !== q.id) })}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="rail-empty">
                    <QuoteIcon />
                    본문을 드래그해
                    <br />
                    인용문을 추가하세요.
                  </div>
                ))}
            </div>
          </aside>
        )}
        <div
          className={'pages' + (placing ? ' placing' : '')}
          tabIndex={0}
          ref={scroller}
          onScroll={onScroll}
          onClickCapture={placeAt}
        >
          {pageNumbers.map((n) => (
            <PDFSheet
              key={n}
              n={n}
              initialRatio={ratio}
              width={width}
              rotation={rotation}
              quotes={visibleQuotes}
              notes={pageNotes.get(n)}
              editNote={editNote}
              term={term}
              flash={flash}
            />
          ))}
        </div>
        {right.open && (
          <aside className="note-rail" aria-label="메모 목록" style={{ width: right.width }}>
            {right.divider}
            <NoteSidebar
              notes={data.notes}
              folders={data.noteFolders}
              filter={noteFilter}
              setFilter={setNoteFilter}
              patch={patch}
              placing={placing}
              togglePlace={togglePlace}
              cite={citeNote}
              jump={(note) => go({ page: note.anchors[0].page, note: note.id })}
              edit={editNote}
            />
          </aside>
        )}
        {editingNote && (
          <NoteEditor
            note={editingNote}
            save={saveNote}
            remove={() => {
              patch({ notes: data.notes.filter((n) => n.id !== editingNote.id) })
              setEditingNote(undefined)
              notify('메모를 삭제했습니다.')
            }}
            close={() => setEditingNote(undefined)}
          />
        )}
      </div>
      {placing && (
        <div className="note-guidance">
          <StickyNote size={16} />
          PDF에서 메모할 위치를 클릭하세요
          <button className="icon" title="위치 선택 취소 (Esc)" onClick={() => setPlacing(false)}>
            <X />
          </button>
        </div>
      )}
      {selection && !placing && !editingNote && (
        <div
          className="selection"
          style={{ left: selection.x, top: selection.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            onClick={() => {
              clearSelection()
              attach(originalBoxes(selection.quotes))
            }}
          >
            <QuoteIcon size={16} fill="currentColor" />
            AI 채팅에 인용
          </button>
          <span />
          <button onClick={() => annotateSelection(selection.quotes)}>
            <StickyNote size={15} />
            메모 추가
          </button>
          <span />
          <button
            onClick={async () => {
              const text = selection.quotes.map((q) => q.text).join('\n')
              if (await copyText(text, '선택한 내용을 복사했습니다.')) clearSelection()
            }}
          >
            <Copy size={15} />
            복사
          </button>
        </div>
      )}
    </div>
  )
}

function turnBox(b: Quote['boxes'][number], angle: number) {
  if (!b) return b
  const { x, y, w, h } = b
  if (angle === 90) return { x: 1 - y - h, y: x, w: h, h: w }
  if (angle === 180) return { x: 1 - x - w, y: 1 - y - h, w, h }
  if (angle === 270) return { x: y, y: 1 - x - w, w: h, h: w }
  return b
}
