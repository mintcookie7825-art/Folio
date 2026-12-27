import { useEffect, useRef, useState } from 'react'
import { Quote as QuoteIcon, StickyNote, X } from 'lucide-react'
import type { Attachment, Message, ChatQuote, NoteQuote } from './model'
import { watchSelection } from './watchSelection'

export function quoteLabel(role: Message['role']) {
  return role === 'user' ? '내 질문' : 'AI 답변'
}

export function QuoteChip({
  item,
  remove,
  open,
}: {
  item: Attachment
  remove?: () => void
  open: (item: Attachment) => void
}) {
  const label =
    item.kind === 'note'
      ? item.excerpt
        ? '메모 + 원문'
        : '메모'
      : item.kind === 'chat'
        ? quoteLabel(item.role)
        : 'p. ' + item.page
  return (
    <div
      className={
        'quote-chip' + (item.kind === 'note' ? ' note-chip' : item.kind === 'chat' ? ' chat-chip' : '')
      }
    >
      <button
        className="quoted"
        title={
          item.kind === 'chat' || item.kind === 'note'
            ? label + ' 인용문 보기'
            : 'PDF ' + item.page + '페이지에서 보기'
        }
        onClick={() => open(item)}
      >
        {item.kind === 'note' ? <StickyNote size={14} /> : <QuoteIcon size={13} />}
        <b>{label}</b>
        <span>{item.text}</span>
      </button>
      {remove && (
        <button className="icon" aria-label="인용문 빼기" onClick={remove}>
          <X size={16} />
        </button>
      )}
    </div>
  )
}

// Read only the rendered message body. Metadata, chips and action controls stay outside it.
export function ChatSelection({
  messages,
  quote,
}: {
  messages: Message[]
  quote: (m: Message, text: string) => void
}) {
  const [selected, setSelected] = useState<{ message: Message; text: string; x: number; y: number }>()
  useEffect(() => {
    function clear() {
      setSelected(undefined)
    }
    function select() {
      const selection = window.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed) return clear()
      const range = selection.getRangeAt(0)
      const start = range.startContainer
      const body = (start instanceof Element ? start : start.parentElement)?.closest<HTMLElement>(
        '[data-message-id]',
      )
      if (!body || !body.contains(range.endContainer)) return clear()
      const message = messages.find((m) => m.id === body.dataset.messageId)
      const text = selection.toString().trim()
      if (!message || !text) return clear()
      const r = range.getBoundingClientRect()
      const frame = body.closest('.conversation')!.getBoundingClientRect()
      const x = Math.max(frame.left + 85, Math.min(frame.right - 85, r.left + r.width / 2))
      const y = r.top - 50 >= frame.top ? r.top - 50 : Math.min(frame.bottom - 45, r.bottom + 6)
      setSelected({ message, text, x, y })
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        window.getSelection()?.removeAllRanges()
        clear()
      }
    }
    const stop = watchSelection('.conversation', select, clear)
    document.addEventListener('scroll', clear, true)
    document.addEventListener('keydown', key)
    window.addEventListener('resize', clear)
    return () => {
      stop()
      document.removeEventListener('scroll', clear, true)
      document.removeEventListener('keydown', key)
      window.removeEventListener('resize', clear)
    }
  }, [messages])
  if (!selected || !messages.includes(selected.message)) return null
  return (
    <div
      className="selection chat-selection"
      style={{ left: selected.x, top: selected.y }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        onClick={() => {
          quote(selected.message, selected.text)
          setSelected(undefined)
        }}
      >
        <QuoteIcon size={15} />
        채팅에 인용
      </button>
    </div>
  )
}

export function ChatQuotePreview({
  item,
  close,
  jump,
}: {
  item: ChatQuote | NoteQuote
  close: () => void
  jump?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="chat-quote-preview"
      aria-label={item.kind === 'note' ? '메모 인용문' : '대화 인용문'}
      onClose={close}
      onClick={(e) => {
        if (e.target === ref.current) ref.current.close()
      }}
    >
      <div>
        <div className="dialog-title">
          <QuoteIcon size={17} />
          <h2>
            {item.kind === 'note'
              ? '메모 · p. ' + item.page + (item.page === item.endPage ? '' : '–' + item.endPage)
              : quoteLabel(item.role)}
          </h2>
          <button className="icon" title="닫기" onClick={() => ref.current?.close()}>
            <X />
          </button>
        </div>
        <blockquote>{item.text}</blockquote>
        {item.kind === 'note' && item.excerpt && (
          <>
            <small>함께 인용한 원문</small>
            <blockquote>{item.excerpt}</blockquote>
          </>
        )}
        {jump ? (
          <button
            className="secondary"
            onClick={() => {
              ref.current?.close()
              jump()
            }}
          >
            {item.kind === 'note' ? 'PDF에서 보기' : '원문으로 이동'}
          </button>
        ) : (
          <small>원래 답변이 교체되어 저장된 인용문을 표시합니다.</small>
        )}
      </div>
    </dialog>
  )
}
