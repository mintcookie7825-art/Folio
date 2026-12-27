import type { PDFDocumentProxy } from 'pdfjs-dist'
import providers from '../desktop/providers.json'

export type Provider = keyof typeof providers
export type SessionModel = { provider: Provider; model: string; base: string }
export type Usage = {
  provider: Provider
  model: string
  input?: number
  output?: number
  cached?: number
  written?: number
  longWrites?: number
  thinking?: number
  usd?: number
  reported?: boolean
}
export type Rates = { input: number; output: number; cached: number }
export type Connection = {
  lastProvider: Provider
  profiles: Partial<Record<Provider, { base: string; hasKey: boolean }>>
  error?: string
}
export type Box = { x: number; y: number; w: number; h: number }
export type PaperNote = {
  id: string
  text: string
  excerpt?: string
  folder?: string
  star?: boolean
  anchors: { page: number; boxes: Box[] }[]
}
export type Quote = {
  kind?: 'pdf'
  id: string
  page: number
  text: string
  boxes: Box[]
}
export type ChatQuote = {
  kind: 'chat'
  id: string
  role: 'user' | 'assistant'
  messageId: string
  text: string
}
export type NoteQuote = {
  kind: 'note'
  id: string
  noteId: string
  page: number
  endPage: number
  text: string
  excerpt?: string
}
export type Attachment = Quote | ChatQuote | NoteQuote
export function attachmentLength(q: Attachment) {
  return q.text.length + (q.kind === 'note' ? (q.excerpt?.length ?? 0) : 0)
}
export type Message = {
  id: string
  role: 'assistant' | 'user'
  content: string
  quotes?: Attachment[]
  error?: string
  sources?: Sources
  usage?: Usage
}
export type Thread = {
  id: string
  messages: Message[]
  title: string
  folder: string
  star: boolean
  tags: string[]
  updated: number
  draft: string
  attached: Attachment[]
  mode: Mode
  selection?: SessionModel
  replaced?: (Usage | null)[]
  rates?: Record<string, Rates>
}
const recentModelKey = 'folio-recent-model'
function recentModel(): SessionModel | undefined {
  try {
    const item = JSON.parse(localStorage.getItem(recentModelKey) ?? 'null')
    if (
      item &&
      Object.hasOwn(providers, item.provider) &&
      typeof item.base === 'string' &&
      typeof item.model === 'string' &&
      item.model.trim()
    ) {
      return { provider: item.provider, base: item.base, model: item.model }
    }
  } catch {
    // A missing or damaged preference must not interfere with opening a paper.
  }
}
export function rememberModel({ provider, model, base }: SessionModel) {
  localStorage.setItem(recentModelKey, JSON.stringify({ provider, model, base }))
}
export function clearUnavailableModel(settings: Connection) {
  const last = recentModel()
  if (last && settings.profiles[last.provider]?.base !== last.base) localStorage.removeItem(recentModelKey)
}
const blankThread = (folder = ''): Thread => ({
  id: crypto.randomUUID(),
  messages: [],
  title: '',
  folder,
  star: false,
  tags: [],
  updated: Date.now(),
  draft: '',
  attached: [],
  mode: 'auto',
})
// Existing sessions, including ones without a selection, never consult the new-chat preference.
export function newThread(folder = '', previous?: SessionModel): Thread {
  const selection = recentModel() ?? previous
  return { ...blankThread(folder), selection: selection && { ...selection } }
}
export function sessionTitle(thread: Thread) {
  return (
    thread.title ||
    (thread.messages[0]?.content || thread.draft).trim().replace(/\s+/g, ' ').slice(0, 90) ||
    '새 대화'
  )
}
export type Workspace = {
  page: number
  bookmarks: number[]
  quotes: Quote[]
  notes: PaperNote[]
  noteFolders: { id: string; name: string }[]
  threads: Thread[]
  threadFolders: { id: string; name: string }[]
}
export type WorkspacePatch = (changes: Partial<Workspace> | ((data: Workspace) => Partial<Workspace>)) => void
export const emptyWorkspace = (): Workspace => ({
  page: 1,
  bookmarks: [],
  quotes: [],
  notes: [],
  noteFolders: [],
  threads: [newThread()],
  threadFolders: [],
})
// Up to 1.2, the first thread was active and its draft lived on the paper.
type SavedWorkspace = Partial<Omit<Workspace, 'threads'>> & {
  draft?: string
  attached?: Quote[]
  threads?: Array<Pick<Thread, 'id' | 'messages'> & Partial<Thread>>
}
export function restoreWorkspace(saved?: SavedWorkspace): Workspace {
  if (!saved) return emptyWorkspace()
  const { draft, attached, threads, ...paper } = saved
  const restored = { ...emptyWorkspace(), ...paper }
  if (threads?.length)
    restored.threads = threads.map((thread, index) => ({
      ...blankThread(),
      updated: -index,
      ...thread,
      messages: thread.messages.map((m) => (m.id ? m : { ...m, id: crypto.randomUUID() })),
    }))
  if (draft !== undefined) restored.threads[0].draft = draft
  if (attached) restored.threads[0].attached = attached
  return restored
}
export const defaultSettings: Connection = {
  lastProvider: 'openai',
  profiles: {},
}
export const modes = { auto: '자동 RAG', full: '논문 전체 참조', page: '현재 페이지', quotes: '인용문만' }
export type Mode = keyof typeof modes
type PageSource = { page: number; text: string }
type PaperIndex = { paper: string; pages: PageSource[]; mode: Mode }
export type Sources = {
  mode: Mode
  pages: number[]
  passages: number
  quotes: number
  chatQuotes?: number
  noteQuotes?: number
  noteExcerpts?: number
  recent: number
  earlier: number[]
  chars: number
}
export type Prompt = PaperIndex & {
  question: string
  history: Pick<Message, 'role' | 'content' | 'error'>[]
  selection: SessionModel
  sessionId: string
  quotes: PageSource[]
  chatQuotes: Pick<ChatQuote, 'role' | 'text'>[]
  noteQuotes: { text: string; excerpt?: string; page?: number; endPage?: number }[]
}
export type PaperSource = { id: string; name: string; file: string }
export type Paper = {
  id: string
  name: string
  location: string
  size: number
  star: boolean
  folder: string
  tags: string[]
  added: number
  opened: number
}
export type Catalog = { docs: Paper[]; folders: { id: string; name: string }[]; current: string }
export type Change = {
  op: 'star' | 'tags' | 'move' | 'create' | 'rename' | 'remove' | 'remove-recent' | 'delete-folder'
  id?: string
  value?: string
}
type Result = { error?: string; count?: number }
declare global {
  interface Window {
    folio: {
      copyText(text: string): Promise<boolean>
      showShelf(): void
      appearance(dark: boolean, chat: boolean): void
      catalog(): Promise<Catalog>
      recentPapers(): Promise<Paper[]>
      resumePaper(): Promise<PaperSource | null>
      paperLoaded(id: string): Promise<Result>
      leavePaper(failedId?: string): Promise<Result>
      addFiles(files: File[], folder: string, open: boolean): Promise<Result>
      openPaper(id: string): Promise<Result>
      editShelf(change: Change): Promise<Result>
      onPaper(callback: (doc: PaperSource | null) => void): () => void
      onCatalog(callback: (catalog: Catalog) => void): () => void
      settings(): Promise<Connection>
      models(provider: Provider): Promise<{ models?: string[]; error?: string }>
      save(data: { provider: Provider; base: string; key: string }): Promise<Connection>
      clear(provider: Provider): Promise<Connection>
      indexPaper(input: PaperIndex | null): void
      forgetChat(id: string): Promise<void>
      send(
        payload: Prompt,
        onDelta: (chunk: string) => void,
        onProgress: (text: string) => void,
      ): Promise<{ answer: string; error?: string; sources?: Sources; usage?: Usage }>
      cancel(): void
    }
  }
}

const textCache = new WeakMap<PDFDocumentProxy, Map<number, Promise<string>>>()
export function pageText(pdf: PDFDocumentProxy, page: number) {
  let cache = textCache.get(pdf)
  if (!cache) {
    cache = new Map()
    textCache.set(pdf, cache)
  }
  if (!cache.has(page)) {
    cache.set(
      page,
      pdf
        .getPage(page)
        .then((p) => p.getTextContent())
        .then((result) =>
          result.items
            .map((t) => ('str' in t ? t.str + (t.hasEOL ? '\n' : '') : ''))
            .join(' ')
            .replace(/-\n\s*(?=[a-z])/g, '')
            .replace(/[ \t]+/g, ' ')
            .trim(),
        )
        .catch(() => ''),
    )
  }
  return cache.get(page)!
}

export function paperId(pdf: PDFDocumentProxy) {
  return pdf.fingerprints.join('-') + ':' + pdf.numPages
}

export async function readPages(
  pdf: PDFDocumentProxy,
  mode: Mode,
  current: number,
  signal: AbortSignal,
  status?: (text: string) => void,
) {
  const pages: PageSource[] = []
  if (mode === 'quotes') return pages
  const first = mode === 'page' ? current : 1,
    last = mode === 'page' ? current : pdf.numPages
  for (let page = first; page <= last; page++) {
    signal.throwIfAborted()
    if (page === first || page % 10 === 0) status?.('PDF 본문을 읽는 중 · ' + page + ' / ' + last)
    const text = await pageText(pdf, page)
    if (text) pages.push({ page, text })
  }
  signal.throwIfAborted()
  return pages
}
