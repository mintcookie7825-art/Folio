import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Document, pdfjs } from 'react-pdf'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  BookOpen,
  ChevronDown,
  FileText,
  FolderOpen,
  House,
  LoaderCircle,
  LibraryBig,
  MessageSquare,
  Settings as Gear,
} from 'lucide-react'
import { createStore, get, promisifyRequest } from 'idb-keyval'
import '@fontsource-variable/inter'
import '@fontsource-variable/pretendard/dynamic-subset.css'
import 'react-pdf/dist/Page/TextLayer.css'
import './style.css'
import { Settings } from './Settings'
import { Reader, type Destination } from './Reader'
import { Chat } from './Chat'
import { ThemeButton, useCatalog } from './Appearance'
import { Home, useRecentPapers } from './Home'
import { Shelf } from './Shelf'
import {
  emptyWorkspace,
  clearUnavailableModel,
  restoreWorkspace,
  defaultSettings,
  type Workspace,
  type WorkspacePatch,
  type Connection,
  type Attachment,
  attachmentLength,
} from './model'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()
const asset = (name: string) => new URL('./' + name + '/', document.baseURI).toString()
const options = {
  cMapUrl: asset('cmaps'),
  cMapPacked: true,
  standardFontDataUrl: asset('standard_fonts'),
  wasmUrl: asset('wasm'),
  iccUrl: asset('iccs'),
  isEvalSupported: false,
}
type Source = { name: string; file: string | File; id: string }
// Use the existing idb-keyval database, including workspaces saved by earlier releases.
const workspaces = createStore('keyval-store', 'keyval')
type CommonProps = {
  chat: boolean
  showChat: (chat: boolean) => void
  onQuoteCount: (count: number) => void
  settings: Connection
  openSettings: () => void
  notify: (s: string) => void
}
function PaperWorkspace({
  pdf,
  chat,
  showChat,
  onQuoteCount,
  settings,
  openSettings,
  notify,
}: CommonProps & { pdf: PDFDocumentProxy }) {
  const key = 'paper-v1:' + pdf.fingerprints.join('-') + ':' + pdf.numPages
  const [data, setData] = useState<Workspace>()
  const [jump, goTo] = useState<Destination | null>(null)
  const current = data?.threads[0]
  useEffect(() => {
    onQuoteCount(current?.attached.length ?? 0)
  }, [current?.attached.length, onQuoteCount])
  const patch = useCallback<WorkspacePatch>(
    (changes) => setData((d) => d && { ...d, ...(typeof changes === 'function' ? changes(d) : changes) }),
    [],
  )
  useEffect(() => {
    get<Workspace>(key, workspaces)
      .then((saved) => setData(restoreWorkspace(saved)))
      .catch(() => setData(emptyWorkspace()))
  }, [key])
  useEffect(() => {
    if (!data) return
    workspaces('readwrite', (store) => {
      store.put(data, key)
      // Start committing now so an immediate reload won't abort the last change.
      store.transaction.commit()
      return promisifyRequest(store.transaction)
    }).catch(() => notify('이 PC에 메모와 대화 기록을 저장할 수 없습니다.'))
  }, [key, data, notify])
  const go = useCallback(
    (d: Destination) => {
      if (d.page < 1 || d.page > pdf.numPages) return
      goTo(d)
      showChat(false)
    },
    [pdf, showChat],
  )
  if (!data) return null
  async function copyText(text: string, success: string) {
    const copied = await window.folio.copyText(text)
    notify(copied ? success : '클립보드에 복사하지 못했습니다. 다시 시도해 주세요.')
    return copied
  }
  function attach(qs: Attachment[]) {
    if (!current || !data) return
    const fresh = qs.filter(
      (q) =>
        !current.attached.some(
          (p) =>
            p.id === q.id ||
            (q.kind === 'chat' && p.kind === 'chat' && q.messageId === p.messageId && q.text === p.text),
        ),
    )
    if (!fresh.length) return notify('이미 채팅에 추가한 인용문입니다.')
    if (fresh.reduce((sum, q) => sum + attachmentLength(q), 0) > 18000)
      return notify('한 번에 18,000자까지 인용할 수 있습니다.')
    const noteIds = new Set(fresh.filter((q) => q.kind === 'note').map((q) => q.noteId))
    const attached = [
      ...current.attached.filter((q) => q.kind !== 'note' || !noteIds.has(q.noteId)),
      ...fresh,
    ]
    if (attached.reduce((a, b) => a + attachmentLength(b), 0) > 30000)
      return notify('첨부한 인용문이 너무 깁니다. 30,000자 이내로 줄여 주세요.')
    const pdfQuotes = fresh.filter((q) => q.kind !== 'chat' && q.kind !== 'note')
    patch((d) => ({
      threads: d.threads.map((t) => (t.id === current.id ? { ...t, attached } : t)),
      quotes: [...d.quotes, ...pdfQuotes.filter((q) => !d.quotes.some((p) => p.id === q.id))],
    }))
    if (noteIds.size) notify('현재 대화에 메모를 첨부했습니다.')
  }
  return (
    <>
      <div className={'screen' + (chat ? ' away' : '')} inert={chat}>
        <Reader
          copyText={copyText}
          pdf={pdf}
          active={!chat}
          data={data}
          patch={patch}
          jump={jump}
          go={go}
          attach={attach}
          notify={notify}
        />
      </div>
      <div className={'screen' + (!chat ? ' away' : '')} inert={!chat}>
        <Chat
          copyText={copyText}
          active={chat}
          attach={attach}
          pdf={pdf}
          data={data}
          patch={patch}
          settings={settings}
          openSettings={openSettings}
          go={go}
        />
      </div>
    </>
  )
}

function App() {
  const input = useRef<HTMLInputElement>(null)
  // undefined during startup, null when no document is open.
  const [source, setSource] = useState<Source | null>()
  const navigation = useRef(0)
  const catalog = useCatalog()
  const [menu, setMenu] = useState(false)
  const { recent, refresh } = useRecentPapers(source === null || menu, catalog.docs)
  const [chat, showChat] = useState(false)
  useEffect(() => {
    window.folio.appearance(document.documentElement.dataset.theme === 'dark', chat)
  }, [chat])
  const [quoteCount, setQuoteCount] = useState(0)
  const [settings, setSettings] = useState<Connection>(defaultSettings)
  const [dialog, setDialog] = useState(false)
  const [drag, setDrag] = useState(false)
  const [toast, setToast] = useState('')
  const [password, setPassword] = useState<{ enter: (s: string | null) => void; wrong: boolean }>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const notify = useCallback((s: string) => {
    clearTimeout(timer.current)
    setToast(s)
    timer.current = setTimeout(() => setToast(''), 2700)
  }, [])
  useEffect(() => {
    window.folio.settings().then((s) => {
      clearUnavailableModel(s)
      setSettings(s)
    })
    const off = window.folio.onPaper(choose)
    const initial = navigation.current
    window.folio
      .resumePaper()
      .then((doc) => {
        if (navigation.current === initial) choose(doc)
      })
      .catch(() => {
        if (navigation.current === initial) choose(null)
      })
    return off
  }, [])
  useEffect(() => {
    setQuoteCount(0)
  }, [source?.id])
  useEffect(() => {
    function switchToOther() {
      if (source && !dialog && !password) {
        setMenu(false)
        showChat((v) => !v)
        window.getSelection()?.removeAllRanges()
      }
    }
    function key(e: KeyboardEvent) {
      if (dialog || password || document.querySelector('dialog:modal')) return
      const combo =
        e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === 'Shift' || e.key === 'Alt')
      if (combo) {
        e.preventDefault()
        if (!e.repeat) switchToOther()
        return
      }
      if (e.key === 'Escape') setMenu(false)
      if (e.ctrlKey && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        window.folio.showShelf()
      }
      if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault()
        switchToOther()
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        input.current?.click()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [dialog, password, source])
  function choose(next: Source | null) {
    navigation.current++
    setMenu(false)
    showChat(false)
    setPassword(undefined)
    setSource(next)
    document.title = next ? next.name + ' — Folio' : 'Folio'
  }
  function home(failedId?: string) {
    void window.folio.leavePaper(failedId)
    choose(null)
  }
  function failed() {
    if (!source) return
    home(source.id)
    notify('PDF를 열 수 없습니다. 파일 위치와 형식을 확인해 주세요.')
  }
  async function openRecent(id: string) {
    setMenu(false)
    const result = await window.folio.openPaper(id)
    if (result.error) {
      notify(result.error)
      refresh()
    }
  }
  async function open(files: FileList | null) {
    if (!files?.length) return
    const pdfs = Array.from(files).filter((file) => /\.pdf$/i.test(file.name))
    if (!pdfs.length) return notify('PDF 파일을 선택해 주세요.')
    const result = await window.folio.addFiles(pdfs, '', true)
    if (result.error) {
      const file = pdfs[0]
      choose({ name: file.name, file, id: crypto.randomUUID() })
      notify('파일은 열었지만 보관함에 등록하지 못했습니다.')
    }
  }
  const openSettings = () => {
    setDialog(true)
    setMenu(false)
  }
  return (
    <main
      className={chat ? 'viewer chat-open' : 'viewer'}
      onDragOver={(e) => {
        e.preventDefault()
        if (e.dataTransfer.types.includes('Files')) setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        if (!dialog) open(e.dataTransfer.files)
      }}
    >
      <header>
        <div id="chat-heading" />
        <button className="brand" title="홈으로 이동" disabled={!source} onClick={() => home()}>
          <img src="./folio.svg" alt="" />
          Folio
        </button>
        {source && (
          <>
            <span className="divider" />
            <button className="file" onClick={() => setMenu(!menu)} title={source.name}>
              <FileText size={18} />
              <span>{source.name}</span>
              <ChevronDown size={14} />
            </button>
            <div className="switcher">
              <nav aria-label="화면 전환">
                <button title="PDF 뷰어 (Alt + Shift)" aria-pressed={!chat} onClick={() => showChat(false)}>
                  <BookOpen />
                  PDF 뷰어
                </button>
                <button aria-pressed={chat} onClick={() => showChat(true)}>
                  <MessageSquare />
                  AI 채팅
                  {!chat && quoteCount > 0 && (
                    <span className="quote-count" aria-label={`첨부한 인용문 ${quoteCount}개`}>
                      {quoteCount}
                    </span>
                  )}
                </button>
              </nav>
              <span className="shortcut" title="화면 전환 (Ctrl + Tab도 가능)">
                <kbd>Alt</kbd> + <kbd>Shift</kbd>
              </span>
            </div>
          </>
        )}
        <div className="top-actions">
          <button
            className="icon shelf-button"
            aria-label="PDF 보관함"
            title="PDF 보관함 (Ctrl + L)"
            onClick={() => window.folio.showShelf()}
          >
            <LibraryBig />
            <span>보관함</span>
          </button>
          <button className="primary open" title="PDF 열기 (Ctrl + O)" onClick={() => input.current?.click()}>
            <FolderOpen size={17} />
            PDF 열기
          </button>
          <ThemeButton />
          <button className="icon gear" title="AI 연결 설정" onClick={openSettings}>
            <Gear />
          </button>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept=".pdf,application/pdf"
          onChange={(e) => {
            open(e.target.files)
            e.target.value = ''
          }}
        />
      </header>
      {menu && source && (
        <>
          <div className="dismiss" onClick={() => setMenu(false)} />
          <div className="popover recent">
            <button onClick={() => home()}>
              <House size={16} />
              홈으로 이동
            </button>
            <hr />
            <h3>최근 문서</h3>
            {recent?.slice(0, 5).map((s) => (
              <button
                key={s.id}
                onClick={() => openRecent(s.id)}
                className={s.id === source.id ? 'active' : ''}
              >
                <FileText size={16} />
                <span>{s.name}</span>
                {s.id === 'sample' && <small>예제</small>}
              </button>
            ))}
            <hr />
            <button
              onClick={() => {
                setMenu(false)
                window.folio.showShelf()
              }}
            >
              <LibraryBig size={16} />
              PDF 보관함 열기
            </button>
            <button
              onClick={() => {
                setMenu(false)
                input.current?.click()
              }}
            >
              <FolderOpen size={16} />
              다른 PDF 열기
            </button>
          </div>
        </>
      )}
      {source === undefined ? (
        <div className="center">
          <LoaderCircle className="loading" />
        </div>
      ) : !source ? (
        <Home
          recent={recent}
          refresh={refresh}
          openRecent={openRecent}
          pick={() => input.current?.click()}
          notify={notify}
        />
      ) : (
        <Document
          key={source.id}
          file={source.file}
          options={options}
          suspense={false}
          loading={
            <div className="center">
              <LoaderCircle className="loading" />
              PDF를 여는 중입니다
            </div>
          }
          error={null}
          onSourceError={failed}
          onLoadError={failed}
          onLoadSuccess={() => {
            if (typeof source.file === 'string')
              void window.folio.paperLoaded(source.id).then((r) => {
                if (r.error) notify(r.error)
              })
          }}
          onPassword={(enter, reason) => setPassword({ enter, wrong: reason === 2 })}
        >
          {({ pdf }) => (
            <PaperWorkspace
              pdf={pdf}
              chat={chat}
              showChat={showChat}
              onQuoteCount={setQuoteCount}
              settings={settings}
              openSettings={openSettings}
              notify={notify}
            />
          )}
        </Document>
      )}
      {password && (
        <div className="backdrop">
          <form
            className="password"
            onSubmit={(e) => {
              e.preventDefault()
              password.enter(String(new FormData(e.currentTarget).get('password')))
              setPassword(undefined)
            }}
          >
            <h2>PDF 비밀번호</h2>
            {password.wrong && <div className="error">비밀번호가 올바르지 않습니다.</div>}
            <input autoFocus required type="password" name="password" aria-label="PDF 비밀번호" />
            <div className="dialog-buttons">
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  password.enter(null)
                  home()
                }}
              >
                취소
              </button>
              <button className="primary">열기</button>
            </div>
          </form>
        </div>
      )}
      {dialog && (
        <Settings
          settings={settings}
          close={() => setDialog(false)}
          update={(s, deleted) => {
            clearUnavailableModel(s)
            setSettings(s)
            setDialog(false)
            notify(deleted ? '선택한 연결을 삭제했습니다.' : 'API 연결을 저장했습니다.')
          }}
        />
      )}
      {drag && (
        <div className="drop">
          <FolderOpen size={40} />
          PDF 파일을 여기에 놓으세요
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </main>
  )
}

const showShelf = location.hash === '#shelf'
if (showShelf) document.title = 'PDF 보관함 — Folio'
createRoot(document.getElementById('root')!).render(showShelf ? <Shelf /> : <App />)
