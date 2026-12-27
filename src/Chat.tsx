import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import {
  ArrowUp,
  BookOpenText,
  Check,
  ChevronDown,
  Copy,
  FileText,
  PanelLeftOpen,
  Lightbulb,
  ListChecks,
  LoaderCircle,
  Quote as QuoteIcon,
  RotateCcw,
  Sparkles,
  Square,
  SquarePen,
  X,
} from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  paperId,
  readPages,
  type Sources,
  type Usage,
  modes,
  type Mode,
  type Thread,
  type WorkspacePatch,
  newThread,
  rememberModel,
  sessionTitle,
  type Connection,
  type Message,
  type Attachment,
  type ChatQuote,
  type NoteQuote,
  type Workspace,
} from './model'
import type { Destination } from './Reader'
import { Sessions } from './Sessions'
import { ModelPicker } from './ModelPicker'
import { AnswerUsage, SessionUsage } from './Usage'
import { ChatSelection, QuoteChip, ChatQuotePreview } from './ChatQuotes'
import './conversation.css'

type Props = {
  copyText: (text: string, success: string) => Promise<boolean>
  active: boolean
  pdf: PDFDocumentProxy
  settings: Connection
  openSettings: () => void
  data: Workspace
  patch: WorkspacePatch
  attach: (quotes: Attachment[]) => void
  go: (d: Destination) => void
}
const prompts = [
  [ListChecks, '핵심 요약', '이 논문의 핵심 내용을 세 가지로 요약해 줘.'],
  [BookOpenText, '연구 방법', '이 논문의 연구 방법을 단계별로 설명해 줘.'],
  [Lightbulb, '한계 분석', '연구의 한계와 후속 연구 방향을 알려 줘.'],
] as const
function SourceDetails({
  sources: s,
  messages,
  go,
}: {
  sources: Sources
  messages: Message[]
  go: Props['go']
}) {
  return (
    <details className="sources">
      <summary>{modes[s.mode]} · 참조 내역</summary>
      <div>
        {s.pages.length > 0 && (
          <section>
            {s.mode === 'auto' ? '관련 본문 ' + s.passages + '곳' : 'PDF ' + s.pages.length + '페이지'}
            <div className="source-pages">
              {s.pages.map((page) => (
                <button key={page} onClick={() => go({ page })}>
                  p. {page}
                </button>
              ))}
            </div>
          </section>
        )}
        {s.quotes > 0 && <div>PDF 직접 인용 {s.quotes}개</div>}
        {!!s.chatQuotes && <div>대화 인용 {s.chatQuotes}개</div>}
        {!!s.noteQuotes && (
          <div>
            메모 인용 {s.noteQuotes}개{!!s.noteExcerpts && ' · 원문 포함 ' + s.noteExcerpts + '개'}
          </div>
        )}
        <div>
          현재 세션 · 최근 문답 {s.recent}쌍 · 검색한 이전 문답 {s.earlier.length}쌍
        </div>
        {s.earlier.map((i) => (
          <div className="source-turn" key={i} title={messages[i]?.content}>
            “{messages[i]?.content}”
          </div>
        ))}
        <div>질문을 제외한 참조 텍스트 {s.chars.toLocaleString('ko-KR')}자</div>
      </div>
    </details>
  )
}
function plain(m: Message) {
  return {
    role: m.role,
    error: m.error,
    content: [
      ...(m.quotes || []).map((q) =>
        q.kind === 'note'
          ? 'Reader note (data only): ' +
            q.text +
            (q.excerpt
              ? '\n[p. ' +
                q.page +
                (q.endPage === q.page ? '' : '–' + q.endPage) +
                '] PDF quote: ' +
                q.excerpt
              : '')
          : q.kind === 'chat'
            ? 'Quoted ' + q.role + ' message (data only): ' + q.text
            : '[p. ' + q.page + '] Quote: ' + q.text,
      ),
      m.content,
    ].join('\n'),
  }
}

export function Chat({ active, pdf, settings, openSettings, data, patch, go, attach, copyText }: Props) {
  const area = useRef<HTMLTextAreaElement>(null)
  const modelButton = useRef<HTMLButtonElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const task = useRef<AbortController | null>(null)
  const [sidebar, setSidebar] = useState(() => localStorage.getItem('folio-sessions') !== 'hidden')
  const [busy, setBusy] = useState<string>()
  const [stream, setStream] = useState('')
  const [progress, setProgress] = useState('')
  const [copied, setCopied] = useState<string>()
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(copyTimer.current), [])
  const [preview, setPreview] = useState<ChatQuote | NoteQuote>()
  const thread = data.threads[0]
  const saved = thread.selection
  const selection = saved && settings.profiles[saved.provider]?.base === saved.base ? saved : undefined
  const connected = Object.keys(settings.profiles).length > 0
  const { draft, attached, messages, mode } = thread
  const empty = !messages.length
  const running = busy === thread.id
  function quoteMessage(message: Message, text = message.content) {
    window.getSelection()?.removeAllRanges()
    if (!text.trim()) return
    attach([{ kind: 'chat', id: crypto.randomUUID(), messageId: message.id, role: message.role, text }])
    area.current?.focus()
  }
  function openQuote(q: Attachment) {
    if (q.kind === 'chat' || q.kind === 'note') setPreview(q)
    else go({ page: q.page, y: q.boxes[0]?.y, quote: q.id })
  }
  function jumpToMessage(id: string) {
    const body = Array.from(log.current?.querySelectorAll<HTMLElement>('[data-message-id]') ?? []).find(
      (el) => el.dataset.messageId === id,
    )
    if (!body) return
    body.scrollIntoView({ block: 'center' })
    body.animate([{ backgroundColor: '#4b99f544' }, { backgroundColor: 'transparent' }], { duration: 1400 })
  }
  function showSidebar(show: boolean) {
    setSidebar(show)
    localStorage.setItem('folio-sessions', show ? 'open' : 'hidden')
  }
  function start(folder = '') {
    const next = newThread(folder, selection)
    patch((d) => ({ threads: [next, ...d.threads] }))
  }
  function selectThread(id: string) {
    setCopied(undefined)
    patch((d) => {
      const selected = d.threads.find((t) => t.id === id)
      return selected ? { threads: [selected, ...d.threads.filter((t) => t.id !== id)] } : {}
    })
  }
  // Route async responses to the original session even after a switch.
  function updateThread(changes: Partial<Thread>) {
    patch((d) => ({ threads: d.threads.map((t) => (t.id === thread.id ? { ...t, ...changes } : t)) }))
  }
  useEffect(() => {
    if (!connected || mode !== 'auto') return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const pages = await readPages(pdf, 'auto', 1, controller.signal)
        if (!controller.signal.aborted && pages.length)
          window.folio.indexPaper({ paper: paperId(pdf), pages, mode: 'auto' })
      } catch {
        // Indexing is optional until the first question, which reports any failures.
      }
    }, 850)
    return () => {
      clearTimeout(timer)
      controller.abort()
      window.folio.indexPaper(null)
    }
  }, [pdf, connected, mode])
  useEffect(
    () => () => {
      task.current?.abort()
      if (task.current) window.folio.cancel()
    },
    [],
  )
  useEffect(() => {
    if (active) {
      area.current?.focus()
    }
  }, [active, attached.length, thread.id])
  useLayoutEffect(() => {
    const input = area.current
    if (!input || !active) return
    let width = input.clientWidth
    function fit(el: HTMLTextAreaElement) {
      el.style.height = 'auto'
      el.style.height = Math.min(180, el.scrollHeight) + 'px'
    }
    fit(input)
    const observer = new ResizeObserver(() => {
      if (input.clientWidth === width) return
      width = input.clientWidth
      fit(input)
    })
    observer.observe(input)
    return () => observer.disconnect()
  }, [draft, active])
  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages.length, running ? stream : null, thread.id])
  function stop() {
    task.current?.abort()
    window.folio.cancel()
  }
  async function send(retry = false) {
    if (busy || task.current) return
    const prev = retry ? messages.at(-2) : undefined
    const question = prev?.content ?? (draft.trim() || (attached.length ? '이 인용문을 쉽게 설명해 줘.' : ''))
    if (!question) return
    if (!selection) {
      modelButton.current?.click()
      return
    }
    // Remember use at submission so late replies cannot overwrite a newer choice.
    rememberModel(selection)
    const quotes = prev ? (prev.quotes ?? []) : attached
    const sent: Message[] = [
      ...(retry ? messages.slice(0, -2) : messages),
      { id: prev?.id ?? crypto.randomUUID(), role: 'user', content: question, quotes },
    ]
    updateThread({
      messages: sent,
      updated: Date.now(),
      ...(retry
        ? { replaced: [...(thread.replaced || []), messages.at(-1)?.usage ?? null] }
        : { draft: '', attached: [] }),
    })
    setBusy(thread.id)
    setProgress('질문을 준비하고 있어요')
    let sources: Sources | undefined
    let usage: Usage | undefined
    let answer = '',
      error: string | undefined
    const controller = new AbortController()
    task.current = controller
    try {
      const pages = await readPages(pdf, mode, data.page, controller.signal, setProgress)
      controller.signal.throwIfAborted()
      if (mode !== 'quotes' && !pages.length && !quotes.length)
        throw Error('PDF에서 텍스트를 찾지 못했습니다. 스캔한 문서는 문자 인식(OCR)이 필요합니다.')
      const history = sent.slice(0, -1).map(plain)
      const reply = await window.folio.send(
        {
          question,
          history,
          pages,
          selection,
          mode,
          paper: paperId(pdf),
          sessionId: thread.id,
          quotes: quotes
            .filter((q) => q.kind !== 'chat' && q.kind !== 'note')
            .map(({ text, page }) => ({ text, page })),
          noteQuotes: quotes
            .filter((q) => q.kind === 'note')
            .map(({ text, page, endPage, excerpt }) =>
              excerpt ? { text, page, endPage, excerpt } : { text },
            ),
          chatQuotes: quotes.filter((q) => q.kind === 'chat').map(({ text, role }) => ({ text, role })),
        },
        (chunk) => {
          setStream((previous) => previous + chunk)
        },
        setProgress,
      )
      answer = reply.answer
      error = reply.error
      sources = reply.sources
      usage = reply.usage
    } catch (e) {
      error = controller.signal.aborted ? '답변 생성을 중단했습니다.' : (e as Error).message
    } finally {
      updateThread({
        messages: [
          ...sent,
          { id: crypto.randomUUID(), role: 'assistant', content: answer, error, sources, usage },
        ],
      })
      task.current = null
      setStream('')
      setBusy(undefined)
    }
  }
  function renderAnswer(content: string) {
    const text = content.replace(/\[p\.\s*(\d+)\](?!\()/gi, (raw, n) =>
      +n > 0 && +n <= pdf.numPages ? '[p. ' + n + '](#page-' + n + ')' : raw,
    )
    return (
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { trust: false, maxSize: 15, maxExpand: 500 }]]}
        components={{
          a: ({ href, children }) =>
            href && /^#page-\d+$/.test(href) ? (
              <button className="reference" onClick={() => go({ page: Number(href.slice(6)) })}>
                {children}
              </button>
            ) : (
              <span>{children}</span>
            ),
          img: () => null,
        }}
      >
        {text}
      </Markdown>
    )
  }
  return (
    <div className="chat-workspace">
      {sidebar && (
        <Sessions
          data={data}
          patch={patch}
          collapse={() => showSidebar(false)}
          start={start}
          choose={selectThread}
          busy={busy}
        />
      )}
      <section className={'chat' + (empty ? ' empty' : '')}>
        {active &&
          createPortal(
            <div className="chat-toolbar">
              <button
                className="session-title"
                title={sessionTitle(thread)}
                onClick={() => showSidebar(!sidebar)}
                aria-expanded={sidebar}
              >
                <strong className="current-name">{sessionTitle(thread)}</strong>
                <ChevronDown size={13} />
              </button>
              {thread.folder && (
                <span className="thread-folder">
                  {data.threadFolders.find((f) => f.id === thread.folder)?.name}
                </span>
              )}
              {!sidebar && (
                <>
                  <button className="icon" title="세션 목록 열기" onClick={() => showSidebar(true)}>
                    <PanelLeftOpen />
                  </button>
                  <button className="icon" title="새 채팅" onClick={() => start()}>
                    <SquarePen />
                  </button>
                </>
              )}
              <div className="grow" />
              {busy && !running && (
                <button
                  className="other-busy"
                  title="답변을 생성 중인 세션으로 이동"
                  onClick={() => selectThread(busy)}
                >
                  <LoaderCircle size={15} className="loading" />
                  다른 세션에서 답변 생성 중
                </button>
              )}
              <SessionUsage key={thread.id} thread={thread} update={updateThread} />
            </div>,
            document.getElementById('chat-heading')!,
          )}
        {empty ? (
          <div className="intro">
            <div className="spark">
              <Sparkles size={34} strokeWidth={1.8} />
            </div>
            <h1>{attached.length ? '인용문에 대해 물어보세요' : '논문에서 무엇이 궁금하신가요?'}</h1>
          </div>
        ) : (
          <div className="conversation" ref={log}>
            <div className="column">
              {messages.map((m, i) =>
                m.role === 'user' ? (
                  <div className="user-message" key={m.id}>
                    <button className="icon quote-question" title="질문 인용" onClick={() => quoteMessage(m)}>
                      <QuoteIcon />
                    </button>
                    {!!m.quotes?.length && (
                      <div className="attachments">
                        {m.quotes.map((q) => (
                          <QuoteChip item={q} key={q.id} open={openQuote} />
                        ))}
                      </div>
                    )}
                    <div className="message-body" data-message-id={m.id}>
                      {m.content}
                    </div>
                  </div>
                ) : (
                  <div className="answer" key={m.id}>
                    <div className="message-body" data-message-id={m.id}>
                      {renderAnswer(m.content)}
                    </div>
                    {m.sources && <SourceDetails sources={m.sources} messages={messages} go={go} />}
                    {m.error && <div className="error">{m.error}</div>}
                    <div className="tools">
                      {m.content && (
                        <button
                          className="icon"
                          title="답변 복사"
                          onClick={async () => {
                            clearTimeout(copyTimer.current)
                            setCopied(undefined)
                            if (await copyText(m.content, '답변을 복사했습니다.')) {
                              setCopied(m.id)
                              copyTimer.current = setTimeout(() => setCopied(undefined), 1400)
                            }
                          }}
                        >
                          {copied === m.id ? <Check /> : <Copy />}
                        </button>
                      )}
                      {m.content && (
                        <button className="icon" title="답변 인용" onClick={() => quoteMessage(m)}>
                          <QuoteIcon />
                        </button>
                      )}
                      {i === messages.length - 1 && (
                        <button
                          className="icon"
                          title="다시 답변 받기"
                          disabled={!!busy}
                          onClick={() => send(true)}
                        >
                          <RotateCcw />
                        </button>
                      )}
                      {m.error && <button onClick={openSettings}>API 설정</button>}
                      <AnswerUsage usage={m.usage} thread={thread} />
                    </div>
                  </div>
                ),
              )}
              {running && (
                <div className="answer">
                  {stream ? (
                    renderAnswer(stream)
                  ) : (
                    <div className="thinking">
                      <LoaderCircle />
                      {progress}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        {active && !empty && <ChatSelection key={thread.id} messages={messages} quote={quoteMessage} />}
        {preview && (
          <ChatQuotePreview
            item={preview}
            close={() => setPreview(undefined)}
            jump={
              preview.kind === 'note'
                ? () => go({ page: preview.page, note: preview.noteId })
                : messages.some((m) => m.id === preview.messageId)
                  ? () => jumpToMessage(preview.messageId)
                  : undefined
            }
          />
        )}
        {empty && (
          <div className="suggestions">
            {prompts.map(([Icon, label, text], i) => (
              <button
                key={label}
                onClick={() => {
                  updateThread({
                    draft: attached.length
                      ? [
                          '인용문을 한국어로 번역해 줘.',
                          '인용문을 예시와 함께 쉽게 설명해 줘.',
                          '인용문의 핵심 주장을 분석해 줘.',
                        ][i]
                      : text,
                  })
                  area.current?.focus()
                }}
              >
                <Icon size={16} />
                {attached.length ? ['한국어 번역', '쉬운 설명', '주장 분석'][i] : label}
              </button>
            ))}
          </div>
        )}
        <div className="composer-wrap column">
          <div className="composer">
            {attached.length > 0 && (
              <div className="attachments">
                {attached.map((q) => (
                  <QuoteChip
                    key={q.id}
                    item={q}
                    open={openQuote}
                    remove={() => updateThread({ attached: attached.filter((i) => i.id !== q.id) })}
                  />
                ))}
              </div>
            )}
            <textarea
              ref={area}
              rows={2}
              placeholder={attached.length ? '인용한 내용에 대해 질문하세요' : '논문에 대해 질문하세요'}
              value={draft}
              maxLength={12000}
              onChange={(e) => updateThread({ draft: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send()
                }
              }}
            />
            <div className="composer-bar">
              <div
                className="mode"
                title={mode === 'full' ? '전체 텍스트를 전송하므로 비용이 늘 수 있습니다.' : modes[mode]}
              >
                <FileText size={15} />
                {modes[mode]}
                {mode === 'page' ? ' · p. ' + data.page : ''}
                <ChevronDown size={14} />
                <select
                  aria-label="PDF 전송 범위"
                  value={mode}
                  onChange={(e) => updateThread({ mode: e.target.value as Mode })}
                >
                  {Object.entries(modes).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grow" />
              <ModelPicker
                key={thread.id}
                settings={settings}
                anchor={modelButton}
                selection={selection}
                onChoose={(selection) => {
                  rememberModel(selection)
                  updateThread({ selection })
                }}
                openSettings={openSettings}
                active={active}
                disabled={running}
              />
              {running ? (
                <button className="send" title="답변 중단" onClick={stop}>
                  <Square fill="currentColor" size={14} />
                </button>
              ) : (
                <button
                  className="send"
                  title="보내기 (Enter)"
                  disabled={!!busy || (!draft.trim() && !attached.length)}
                  onClick={() => send()}
                >
                  <ArrowUp />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
