import { useSidebarWidth, useWindowWidth } from './Sidebar'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpDown,
  ChevronDown,
  Ellipsis,
  Folder,
  FolderOpen,
  FolderPlus,
  Inbox,
  MessageSquare,
  MessagesSquare,
  PanelLeftClose,
  Search,
  SquarePen,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { newThread, sessionTitle, type Thread, type Workspace, type WorkspacePatch } from './model'
import './sessions.css'

type Editor =
  { kind: 'thread'; thread: Thread } | { kind: 'folder'; folder?: Workspace['threadFolders'][number] }
type Props = {
  data: Workspace
  patch: WorkspacePatch
  busy?: string
  collapse: () => void
  start: (folder?: string) => void
  choose: (id: string) => void
}
const dragType = 'application/x-folio-thread'
function useSidebarSize() {
  const viewport = useWindowWidth()
  const auto = viewport <= 1050 ? 232 : Math.round(Math.min(298, Math.max(250, viewport * 0.21)))
  return useSidebarWidth(
    'folio-session-width',
    '세션 목록 너비',
    auto,
    200,
    Math.max(200, Math.min(560, viewport - 510)),
  )
}

function SessionEditor({
  editor,
  data,
  patch,
  close,
  busy,
}: Pick<Props, 'data' | 'patch' | 'busy'> & { editor: Editor; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const thread = editor.kind === 'thread' ? editor.thread : undefined
  const folder = editor.kind === 'folder' ? editor.folder : undefined
  const [name, setName] = useState(
    thread ? thread.title || thread.messages[0]?.content.slice(0, 90) || '' : folder?.name || '',
  )
  const [move, setMove] = useState(thread?.folder || '')
  const [tags, setTags] = useState(thread?.tags.join(', ') || '')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    dialog.current?.showModal()
    dialog.current?.querySelector('input')?.select()
  }, [])
  function save() {
    const title = name.trim()
    if (thread) {
      if (deleting) {
        if (busy === thread.id) return
        void window.folio.forgetChat(thread.id).catch(() => {})
        patch((d) => {
          const remaining = d.threads.filter((t) => t.id !== thread.id)
          return { threads: remaining.length ? remaining : [newThread()] }
        })
      } else {
        const list = Array.from(
          new Set(
            tags
              .split(/[,#]/)
              .map((tag) => tag.trim())
              .filter(Boolean),
          ),
        )
        patch((d) => ({
          threads: d.threads.map((t) => (t.id === thread.id ? { ...t, title, folder: move, tags: list } : t)),
        }))
      }
    } else if (deleting && folder) {
      patch((d) => ({
        threadFolders: d.threadFolders.filter((f) => f.id !== folder.id),
        threads: d.threads.map((t) => (t.folder === folder.id ? { ...t, folder: '' } : t)),
      }))
    } else {
      if (!title) return setError('폴더 이름을 입력하세요.')
      if (data.threadFolders.some((f) => f.id !== folder?.id && f.name.toLowerCase() === title.toLowerCase()))
        return setError('이미 사용 중인 폴더 이름입니다.')
      const next = { id: folder?.id || crypto.randomUUID(), name: title }
      patch((d) => ({
        threadFolders: folder
          ? d.threadFolders.map((f) => (f.id === folder.id ? next : f))
          : [...d.threadFolders, next],
      }))
    }
    close()
  }
  const heading = thread ? '세션 설정' : folder ? '폴더 편집' : '새 폴더'
  return (
    <dialog
      className="settings organizer session-form"
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <div className="dialog-title">
          {thread ? <MessageSquare size={20} /> : <Folder size={20} />}
          <h2>{deleting ? (thread ? '세션 삭제' : '폴더 삭제') : heading}</h2>
          <button type="button" className="icon" aria-label="닫기" onClick={close}>
            <X />
          </button>
        </div>
        {deleting ? (
          <p className="muted">
            {thread
              ? '이 세션의 대화와 초안을 삭제할까요? 삭제 후에는 복구할 수 없습니다.'
              : '폴더를 삭제할까요? 폴더 안의 세션은 미분류로 이동합니다.'}
          </p>
        ) : (
          <>
            <label>
              {thread ? '세션 이름' : '폴더 이름'}
              <input
                maxLength={thread ? 100 : 60}
                value={name}
                required={!thread}
                placeholder={thread ? '비워 두면 첫 질문을 제목으로 사용합니다' : '폴더 이름 입력'}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {thread && (
              <>
                <label>
                  폴더 이동
                  <select value={move} onChange={(e) => setMove(e.target.value)}>
                    <option value="">미분류</option>
                    {data.threadFolders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  태그
                  <input
                    value={tags}
                    maxLength={450}
                    placeholder="예) 방법론, 추가 검토"
                    onChange={(e) => setTags(e.target.value)}
                  />
                  <small>여러 태그는 쉼표로 구분하세요.</small>
                </label>
              </>
            )}
          </>
        )}
        {error && <div className="error">{error}</div>}
        <div className="dialog-buttons">
          {!deleting && (thread || folder) && (
            <button
              type="button"
              className="danger"
              disabled={!!thread && busy === thread.id}
              onClick={() => {
                setDeleting(true)
                setError('')
              }}
            >
              <Trash2 size={15} />
              {thread ? '세션 삭제' : '폴더 삭제'}
            </button>
          )}
          <span className="grow" />
          <button type="button" className="secondary" onClick={close}>
            취소
          </button>
          <button type="submit" className={'primary' + (deleting ? ' remove' : '')}>
            {deleting ? '삭제 확인' : thread || folder ? '저장' : '만들기'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export function Sessions({ data, patch, busy, collapse, start, choose }: Props) {
  const { width, divider } = useSidebarSize()
  const { threads, threadFolders: folders } = data
  const current = threads[0]
  const [editor, setEditor] = useState<Editor>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [hover, setHover] = useState('')
  const [sort, setSort] = useState('recent')
  const [expanded, setExpanded] = useState(true)
  const [tag, setTag] = useState('')
  const folder = folders.find((f) => f.id === filter)
  const tags = Array.from(new Set(threads.flatMap((t) => t.tags))).sort((a, b) => a.localeCompare(b, 'ko'))
  const needle = query.trim().toLowerCase()
  const shown = threads
    .filter((t) => {
      if (
        (filter === 'star' && !t.star) ||
        (filter === 'none' && t.folder) ||
        (folder && t.folder !== folder.id) ||
        (tag && !t.tags.includes(tag))
      )
        return false
      return (
        !needle ||
        [sessionTitle(t), t.draft, ...t.tags].some((v) => v.toLowerCase().includes(needle)) ||
        t.messages.some((m) => m.content.toLowerCase().includes(needle))
      )
    })
    .sort((a, b) =>
      sort === 'name'
        ? sessionTitle(a).localeCompare(sessionTitle(b), 'ko', { numeric: true })
        : b.updated - a.updated,
    )
  useEffect(() => {
    if (!folder && !['all', 'star', 'none'].includes(filter)) setFilter('all')
    if (tag && !tags.includes(tag)) setTag('')
  }, [filter, folder, tag, threads])
  function editThread(id: string, changes: Partial<Thread>) {
    patch((d) => ({ threads: d.threads.map((t) => (t.id === id ? { ...t, ...changes } : t)) }))
  }
  function category(id: string, icon: ReactNode, title: string, count: number) {
    const isFolder = !['all', 'star', 'none'].includes(id)
    const canDrop = id !== 'all'
    return (
      <div
        key={id}
        className={
          'session-category' + (filter === id ? ' selected' : '') + (hover === id ? ' drop-ready' : '')
        }
        onDragOver={(e) => {
          if (canDrop && e.dataTransfer.types.includes(dragType)) {
            e.preventDefault()
            e.stopPropagation()
            setHover(id)
          }
        }}
        onDragLeave={() => setHover('')}
        onDrop={(e) => {
          const target = e.dataTransfer.getData(dragType)
          if (!target || !canDrop) return
          e.preventDefault()
          e.stopPropagation()
          setHover('')
          editThread(target, id === 'star' ? { star: true } : { folder: id === 'none' ? '' : id })
        }}
      >
        <button
          className="session-filter"
          title={title}
          aria-pressed={filter === id}
          onClick={() => {
            setFilter(id)
            setQuery('')
            setTag('')
          }}
        >
          {icon}
          <span>{title}</span>
          <small>{count}</small>
        </button>
        {isFolder && (
          <button
            className="icon"
            title={title + ' 폴더 편집'}
            onClick={() => setEditor({ kind: 'folder', folder: folders.find((f) => f.id === id) })}
          >
            <Ellipsis />
          </button>
        )}
      </div>
    )
  }
  return (
    <aside className="sessions" aria-label="이 논문의 대화 세션" style={{ width }}>
      {divider}
      <div className="sessions-head">
        <strong>대화 세션</strong>
        <button className="icon" title="세션 목록 닫기" onClick={collapse}>
          <PanelLeftClose />
        </button>
      </div>
      <div className="session-controls">
        <button
          className="session-create secondary"
          onClick={() => {
            start(folder?.id)
            setTag('')
            setQuery('')
            if (!folder) setFilter('all')
          }}
        >
          <SquarePen size={16} />새 채팅
        </button>
        <div className="compact-search">
          <Search size={15} />
          <input
            aria-label="세션 검색"
            placeholder="대화 내용과 태그 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="icon" title="검색 지우기" onClick={() => setQuery('')}>
              <X />
            </button>
          )}
        </div>
      </div>
      <div className="session-scroll">
        {category('all', <MessagesSquare />, '전체 대화', threads.length)}
        {category('star', <Star />, '즐겨찾기', threads.filter((t) => t.star).length)}
        {category('none', <Inbox />, '미분류', threads.filter((t) => !t.folder).length)}
        <div className="session-label">
          <button className="folder-label" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            폴더
            <ChevronDown size={14} />
          </button>
          <button
            className="icon"
            title="세션 폴더 만들기"
            onClick={() => {
              setEditor({ kind: 'folder' })
              setExpanded(true)
            }}
          >
            <FolderPlus />
          </button>
        </div>
        {expanded &&
          (folders.length ? (
            folders.map((f) =>
              category(
                f.id,
                filter === f.id ? <FolderOpen /> : <Folder />,
                f.name,
                threads.filter((t) => t.folder === f.id).length,
              ),
            )
          ) : (
            <button className="start-folder" onClick={() => setEditor({ kind: 'folder' })}>
              + 새 폴더
            </button>
          ))}
        {!!tags.length && (
          <div className="session-tags">
            {tags.map((t) => (
              <button key={t} aria-pressed={tag === t} onClick={() => setTag(tag === t ? '' : t)}>
                #{t}
              </button>
            ))}
          </div>
        )}
        <div className="session-label list-label">
          <span>
            {needle
              ? '검색 결과'
              : folder?.name ||
                (filter === 'star'
                  ? '즐겨찾는 대화'
                  : filter === 'none'
                    ? '미분류'
                    : sort === 'recent'
                      ? '최근 대화'
                      : '대화 목록')}
          </span>
          <label>
            <ArrowUpDown size={13} />
            {sort === 'recent' ? '최신순' : '이름순'}
            <select value={sort} aria-label="세션 정렬" onChange={(e) => setSort(e.target.value)}>
              <option value="recent">최신순</option>
              <option value="name">이름순</option>
            </select>
          </label>
        </div>
        {shown.map((t) => (
          <div
            className={'session-row' + (current.id === t.id ? ' current' : '')}
            key={t.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(dragType, t.id)
              e.dataTransfer.effectAllowed = 'move'
            }}
            onDragEnd={() => setHover('')}
          >
            <button
              className="session-select"
              title={sessionTitle(t)}
              aria-current={current.id === t.id ? 'true' : undefined}
              onClick={() => choose(t.id)}
            >
              <span>{sessionTitle(t)}</span>
            </button>
            <button
              className={'icon session-star' + (t.star ? ' marked' : '')}
              title={t.star ? '즐겨찾기 해제' : '즐겨찾기 추가'}
              aria-pressed={t.star}
              onClick={() => editThread(t.id, { star: !t.star })}
            >
              <Star fill={t.star ? 'currentColor' : 'none'} />
            </button>
            <button
              className="icon"
              title="세션 설정"
              onClick={() => setEditor({ kind: 'thread', thread: t })}
            >
              <Ellipsis />
            </button>
          </div>
        ))}
        {!shown.length && (
          <p className="no-sessions">
            {needle
              ? '검색 결과가 없습니다.'
              : filter === 'star'
                ? '대화 옆 별표를 눌러 추가하세요.'
                : '표시할 대화가 없습니다.'}
          </p>
        )}
      </div>
      {editor && (
        <SessionEditor
          editor={editor}
          data={data}
          patch={patch}
          busy={busy}
          close={() => setEditor(undefined)}
        />
      )}
    </aside>
  )
}
