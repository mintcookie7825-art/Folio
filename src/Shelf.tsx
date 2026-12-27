import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  Archive,
  ArrowUpDown,
  ChevronDown,
  FileText,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Inbox,
  LibraryBig,
  Pencil,
  Plus,
  Search,
  Star,
  Tags,
  Trash2,
  X,
} from 'lucide-react'
import { ThemeButton, useCatalog } from './Appearance'
import type { Change, Paper } from './model'
import './shelf.css'

type Action = {
  op: 'create' | 'rename' | 'tags' | 'delete-folder' | 'remove'
  id?: string
  name?: string
  value?: string
}
const captions = {
  create: '새 폴더',
  rename: '폴더 이름 변경',
  tags: '태그 편집',
  'delete-folder': '폴더 삭제',
  remove: '보관함에서 제거',
}
const dragKey = 'application/x-folio-paper'

function details(doc: Paper) {
  const size =
    doc.size > 1024 * 1024
      ? (doc.size / 1048576).toFixed(1) + ' MB'
      : Math.max(1, Math.round(doc.size / 1024)) + ' KB'
  if (doc.id === 'sample') return 'Folio 예제 문서'
  return [size, doc.location].filter(Boolean).join('  ·  ')
}
function dateLabel(doc: Paper) {
  const date = doc.opened || doc.added
  if (!date) return '–'
  const d = new Date(date)
  const stamp =
    d.toDateString() === new Date().toDateString()
      ? '오늘'
      : d.toLocaleDateString('ko-KR', { month: 'short', day: 'numeric', year: 'numeric' })
  return stamp + (doc.opened ? ' 열람' : ' 추가')
}

function EditDialog({ action, close, done }: { action: Action; close: () => void; done: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState(action.value ?? '')
  const [error, setError] = useState('')
  const remove = action.op === 'delete-folder' || action.op === 'remove'
  const tags = action.op === 'tags'
  useEffect(() => {
    dialog.current?.showModal()
    dialog.current?.querySelector('input')?.select()
  }, [])
  return (
    <dialog
      className="settings organizer"
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const result = await window.folio.editShelf({ op: action.op, id: action.id, value })
          if (result.error) return setError(result.error)
          done()
        }}
      >
        <div className="dialog-title">
          {tags ? <Tags /> : remove ? <Trash2 /> : <Folder />}
          <h2>{captions[action.op]}</h2>
          <button type="button" className="icon" aria-label="닫기" onClick={close}>
            <X />
          </button>
        </div>
        {action.name && <p className="muted">{action.name}</p>}
        {remove ? (
          <p>
            {action.op === 'remove'
              ? '목록에서만 제거합니다. 원본 PDF와 대화 기록은 유지됩니다.'
              : '이 폴더의 PDF는 미분류로 이동합니다. 원본 파일은 유지됩니다.'}
          </p>
        ) : (
          <label>
            {tags ? '태그' : '폴더 이름'}
            <input
              value={value}
              maxLength={tags ? 500 : 60}
              required={!tags}
              placeholder={tags ? '예) 머신러닝, 읽을 논문' : '폴더 이름 입력'}
              onChange={(e) => setValue(e.target.value)}
            />
            {tags && <small>여러 태그를 쉼표로 구분하세요. 모두 지우려면 빈칸으로 저장하세요.</small>}
          </label>
        )}
        {error && <div className="error">{error}</div>}
        <div className="dialog-buttons">
          <button type="button" className="secondary" onClick={close}>
            취소
          </button>
          <button type="submit" className={'primary' + (remove ? ' remove' : '')}>
            {remove ? '확인' : action.op === 'create' ? '만들기' : '저장'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export function Shelf() {
  const { docs, folders, current } = useCatalog()
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('recent')
  const [action, setAction] = useState<Action>()
  const [hover, setHover] = useState('')
  const [message, setMessage] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const timer = useRef<number>(undefined)
  const folder = folders.find((f) => f.id === filter)
  const tags = Array.from(new Set(docs.flatMap((d) => d.tags))).sort((a, b) => a.localeCompare(b, 'ko'))
  const tag = filter.startsWith('tag:') ? filter.slice(4) : ''
  const title =
    folder?.name ??
    (tag ? '# ' + tag : filter === 'star' ? '즐겨찾기' : filter === 'unfiled' ? '미분류' : '전체 문서')
  const filtered = docs
    .filter((d) => {
      if (
        (folder && d.folder !== folder.id) ||
        (filter === 'star' && !d.star) ||
        (filter === 'unfiled' && d.folder) ||
        (tag && !d.tags.includes(tag))
      )
        return false
      return [d.name, d.location, ...d.tags, folders.find((f) => f.id === d.folder)?.name]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    })
    .sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, 'ko', { numeric: true })
      if (sort === 'size') return b.size - a.size
      if (sort === 'added') return b.added - a.added
      return b.opened - a.opened || b.added - a.added
    })
  useEffect(() => {
    if (tag && !tags.includes(tag)) setFilter('all')
    if (!tag && !['star', 'all', 'unfiled'].includes(filter) && !folder) setFilter('all')
  }, [docs, folders, filter])
  useEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [filter, sort, query])
  function notice(text: string) {
    clearTimeout(timer.current)
    setMessage(text)
    timer.current = window.setTimeout(() => setMessage(''), 2800)
  }
  async function edit(change: Change) {
    const result = await window.folio.editShelf(change)
    if (result.error) notice(result.error)
  }
  async function load(files: FileList | null, folderId = folder?.id || '') {
    if (!files?.length) return
    const result = await window.folio.addFiles(Array.from(files), folderId, false)
    if (result.error) return notice(result.error)
    setQuery('')
    setFilter(folderId || 'all')
    notice('보관함에 PDF ' + result.count + '개를 등록했습니다.')
  }
  async function open(id: string) {
    const result = await window.folio.openPaper(id)
    if (result.error) notice(result.error)
  }
  function drop(event: DragEvent, destination: string) {
    event.preventDefault()
    event.stopPropagation()
    setHover('')
    const id = event.dataTransfer.getData(dragKey)
    if (id) void edit({ op: 'move', id, value: destination })
    else void load(event.dataTransfer.files, destination)
  }
  function link(id: string, icon: ReactNode, name: string, count: number, dropTarget = false) {
    return (
      <button
        className={'shelf-link' + (filter === id ? ' picked' : '') + (hover === id ? ' over' : '')}
        key={id}
        onClick={() => {
          setQuery('')
          setFilter(id)
        }}
        title={name}
        onDragOver={(e) => {
          if (dropTarget) {
            e.preventDefault()
            e.stopPropagation()
            setHover(id)
          }
        }}
        onDragLeave={() => setHover('')}
        onDrop={(e) => {
          if (dropTarget) drop(e, id === 'unfiled' ? '' : id)
        }}
      >
        {icon}
        <span>{name}</span>
        <small>{count}</small>
      </button>
    )
  }
  return (
    <main
      className="shelf"
      onDragOver={(e) => {
        e.preventDefault()
        if (e.dataTransfer.types.includes('Files')) setHover('files')
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setHover('')
      }}
      onDrop={(e) => {
        e.preventDefault()
        setHover('')
        if (!action && e.dataTransfer.files.length) void load(e.dataTransfer.files)
      }}
      onDragEnd={() => setHover('')}
    >
      <header>
        <div className="brand">
          <img src="./folio.svg" alt="" />
          Folio
        </div>
        <span className="divider" />
        <strong>PDF 보관함</strong>
        <div className="top-actions">
          <ThemeButton />
          <button className="primary" onClick={() => picker.current?.click()}>
            <Plus size={17} />
            PDF 추가
          </button>
        </div>
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept=".pdf,application/pdf"
          onChange={(e) => {
            void load(e.target.files)
            e.target.value = ''
          }}
        />
      </header>
      <div className="shelf-body">
        <aside className="shelf-nav">
          {link('all', <LibraryBig />, '전체 문서', docs.length)}
          {link('star', <Star />, '즐겨찾기', docs.filter((d) => d.star).length)}
          {link('unfiled', <Inbox />, '미분류', docs.filter((d) => !d.folder).length, true)}
          <div className="shelf-subhead">
            폴더
            <button title="새 폴더 만들기" className="icon" onClick={() => setAction({ op: 'create' })}>
              <FolderPlus />
            </button>
          </div>
          {folders.map((f) =>
            link(
              f.id,
              filter === f.id ? <FolderOpen /> : <Folder />,
              f.name,
              docs.filter((d) => d.folder === f.id).length,
              true,
            ),
          )}
          {!folders.length && (
            <button className="add-folder" onClick={() => setAction({ op: 'create' })}>
              <Plus size={15} />새 폴더
            </button>
          )}
          <div className="shelf-subhead">태그</div>
          <div className="shelf-tags">
            {tags.map((t) => (
              <button
                key={t}
                className={tag === t ? 'picked' : ''}
                onClick={() => {
                  setFilter(tag === t ? 'all' : 'tag:' + t)
                  setQuery('')
                }}
              >
                #{t}
              </button>
            ))}
          </div>
          {!tags.length && <p>문서 옆 태그 아이콘을 눌러 주제별로 정리하세요.</p>}
        </aside>
        <section className="shelf-main">
          <div className="shelf-title">
            <h1>{title}</h1>
            <span>{filtered.length}</span>
            {folder && (
              <>
                <button
                  className="icon"
                  title="폴더 이름 변경"
                  onClick={() => setAction({ op: 'rename', id: folder.id, value: folder.name })}
                >
                  <Pencil />
                </button>
                <button
                  className="icon"
                  title="폴더 삭제"
                  onClick={() => setAction({ op: 'delete-folder', id: folder.id, name: folder.name })}
                >
                  <Trash2 />
                </button>
              </>
            )}
          </div>
          <div className="shelf-tools">
            <div className="shelf-search">
              <Search size={17} />
              <input
                aria-label="보관함 검색"
                placeholder="파일명, 폴더 또는 태그 검색"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button className="icon" onClick={() => setQuery('')} title="검색 지우기">
                  <X />
                </button>
              )}
            </div>
            <div className="order">
              <ArrowUpDown size={16} />
              <select aria-label="문서 정렬" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="recent">최근 열람순</option>
                <option value="added">추가한 순</option>
                <option value="name">이름순</option>
                <option value="size">파일 크기순</option>
              </select>
            </div>
          </div>
          <div className="shelf-columns">
            <span>문서 이름</span>
            <span>폴더</span>
            <span>최근 활동</span>
            <span />
          </div>
          <div className="shelf-list" ref={list}>
            {filtered.map((d) => (
              <article
                className="paper-row"
                key={d.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(dragKey, d.id)
                  e.dataTransfer.effectAllowed = 'move'
                }}
              >
                <div className="document-meta">
                  <button
                    className={'icon star' + (d.star ? ' marked' : '')}
                    title={d.star ? '즐겨찾기 해제' : '즐겨찾기 추가'}
                    onClick={() => edit({ op: 'star', id: d.id })}
                  >
                    <Star fill={d.star ? 'currentColor' : 'none'} />
                  </button>
                  <button className="open-doc" onClick={() => open(d.id)} title={d.name}>
                    <div className="page-symbol">
                      <FileText size={20} />
                    </div>
                    <div className="paper-info">
                      <div>
                        <b>{d.name}</b>
                        {current === d.id && <em>읽는 중</em>}
                      </div>
                      <small>{details(d)}</small>
                      {d.tags.length > 0 && (
                        <small className="row-tags">{d.tags.map((t) => '#' + t).join('   ')}</small>
                      )}
                    </div>
                  </button>
                </div>
                <div className="move-picker">
                  <Folder size={15} />
                  <span>{folders.find((f) => f.id === d.folder)?.name ?? '미분류'}</span>
                  <ChevronDown size={13} />
                  <select
                    aria-label={d.name + ' 폴더 이동'}
                    value={d.folder}
                    onChange={(e) => edit({ op: 'move', value: e.target.value, id: d.id })}
                  >
                    <option value="">미분류</option>
                    {folders.map((f) => (
                      <option value={f.id} key={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <small className="doc-date">{dateLabel(d)}</small>
                <div className="row-actions">
                  <button
                    title="태그 편집"
                    className="icon"
                    onClick={() =>
                      setAction({ op: 'tags', id: d.id, name: d.name, value: d.tags.join(', ') })
                    }
                  >
                    <Tags />
                  </button>
                  <button
                    title="보관함에서 제거"
                    className="icon"
                    onClick={() => setAction({ op: 'remove', id: d.id, name: d.name })}
                  >
                    <Trash2 />
                  </button>
                </div>
              </article>
            ))}
            {!filtered.length && (
              <div className="shelf-empty">
                <Archive size={28} />
                {query
                  ? '검색 결과가 없습니다.'
                  : filter === 'star'
                    ? '문서 옆 별표를 눌러 즐겨찾기에 추가하세요.'
                    : '이곳에 문서가 없습니다.'}
              </div>
            )}
            {!query && !tag && filter !== 'star' && (
              <button className="shelf-drop" onClick={() => picker.current?.click()}>
                <FilePlus2 size={18} />
                PDF를 끌어 놓거나 클릭해서 추가하세요
              </button>
            )}
          </div>
        </section>
      </div>
      {action && (
        <EditDialog
          action={action}
          close={() => setAction(undefined)}
          done={() => {
            setAction(undefined)
            if (action.op === 'delete-folder') setFilter('all')
          }}
        />
      )}
      {hover === 'files' && (
        <div className="drop">
          <FolderOpen size={34} />
          {folder?.name ?? '보관함'}에 PDF 추가
        </div>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </main>
  )
}
