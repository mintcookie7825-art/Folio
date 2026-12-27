import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  Ellipsis,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import type { PaperNote, Workspace, WorkspacePatch } from './model'
import { NoteCite, notePages } from './Notes'

type NoteFolder = Workspace['noteFolders'][number]
type Action = { kind: 'folder'; folder?: NoteFolder } | { kind: 'move'; note: PaperNote }
type Props = {
  notes: PaperNote[]
  folders: NoteFolder[]
  filter: string
  setFilter: (id: string) => void
  patch: WorkspacePatch
  placing: boolean
  togglePlace: () => void
  jump: (note: PaperNote) => void
  edit: (note: PaperNote) => void
  cite: (note: PaperNote, withText: boolean) => void
}
const dragType = 'application/x-folio-note'

function NoteFolderDialog({
  action,
  folders,
  patch,
  close,
}: Pick<Props, 'folders' | 'patch'> & {
  action: Action
  close: (removed?: string) => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const folder = action.kind === 'folder' ? action.folder : undefined
  const note = action.kind === 'move' ? action.note : undefined
  const [name, setName] = useState(folder?.name ?? '')
  const [move, setMove] = useState(note?.folder || (folders.length ? '' : 'new'))
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const naming = !note || move === 'new'
  const heading = deleting
    ? '메모 폴더 삭제'
    : note
      ? '메모 폴더 이동'
      : folder
        ? '메모 폴더 편집'
        : '새 메모 폴더'
  useEffect(() => {
    modal.current?.showModal()
  }, [])
  useEffect(() => {
    if (naming) modal.current?.querySelector('input')?.select()
  }, [naming])
  function save() {
    if (deleting && folder) {
      patch((d) => ({
        noteFolders: d.noteFolders.filter((f) => f.id !== folder.id),
        notes: d.notes.map((n) => (n.folder === folder.id ? { ...n, folder: '' } : n)),
      }))
      close(folder.id)
      return
    }
    const title = name.trim()
    if (naming) {
      if (!title) return setError('폴더 이름을 입력하세요.')
      if (folders.some((f) => f.id !== folder?.id && f.name.toLowerCase() === title.toLowerCase()))
        return setError('이미 사용 중인 폴더 이름입니다.')
    }
    const id = naming ? (folder?.id ?? crypto.randomUUID()) : move
    const next = { id, name: title }
    patch((d) => ({
      noteFolders: !naming
        ? d.noteFolders
        : folder
          ? d.noteFolders.map((f) => (f.id === id ? next : f))
          : [...d.noteFolders, next],
      notes: note ? d.notes.map((n) => (n.id === note.id ? { ...n, folder: id } : n)) : d.notes,
    }))
    close()
  }
  return (
    <dialog
      ref={modal}
      aria-label={heading}
      className="settings organizer note-folder-dialog"
      onCancel={() => close()}
      onClick={(e) => {
        if (e.target === modal.current) close()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <div className="dialog-title">
          <Folder size={20} />
          <h2>{heading}</h2>
          <button className="icon" type="button" aria-label="닫기" onClick={() => close()}>
            <X />
          </button>
        </div>
        {deleting ? (
          <p className="muted">
            ‘{folder?.name}’ 폴더를 삭제할까요? 안에 있는 메모는 미분류로 이동하고 즐겨찾기는 유지됩니다.
          </p>
        ) : (
          <>
            {note && (
              <label>
                이동할 폴더
                <select
                  value={move}
                  onChange={(e) => {
                    setMove(e.target.value)
                    setError('')
                  }}
                >
                  <option value="">미분류</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                  <option value="new">+ 새 폴더 만들기</option>
                </select>
              </label>
            )}
            {naming && (
              <label>
                폴더 이름
                <input
                  required
                  placeholder="폴더 이름 입력"
                  maxLength={60}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    setError('')
                  }}
                />
              </label>
            )}
          </>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-buttons">
          {folder && !deleting && (
            <button
              className="danger"
              type="button"
              onClick={() => {
                setDeleting(true)
                setError('')
              }}
            >
              <Trash2 size={15} />
              폴더 삭제
            </button>
          )}
          <span className="grow" />
          <button type="button" className="secondary" onClick={() => close()}>
            취소
          </button>
          <button type="submit" className={'primary' + (deleting ? ' remove' : '')}>
            {deleting ? '삭제 확인' : note ? '이동' : folder ? '저장' : '만들기'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

// Bring a match deep in a long note into the clamped preview.
function preview(value: string, needle: string) {
  if (!needle) return value
  const text = value.replace(/\s+/g, ' ')
  const at = text.toLowerCase().indexOf(needle)
  if (at < 0) return value
  const start = Math.max(0, at - 12)
  return (
    <>
      {start > 0 ? '…' : ''}
      {text.slice(start, at)}
      <mark>{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  )
}

export function NoteSidebar({
  notes,
  folders,
  filter,
  setFilter,
  patch,
  placing,
  togglePlace,
  jump,
  edit,
  cite,
}: Props) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(true)
  const [action, setAction] = useState<Action>()
  const [hover, setHover] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const needle = query.trim().replace(/\s+/g, ' ').toLowerCase()
  const current = folders.find((f) => f.id === filter)
  const folderNames = new Map(folders.map((f) => [f.id, f.name]))
  const counts = new Map<string, number>()
  for (const n of notes) if (n.folder) counts.set(n.folder, (counts.get(n.folder) ?? 0) + 1)
  const shown = notes
    .filter((n) => {
      if (
        (filter === 'star' && !n.star) ||
        (filter === 'none' && n.folder) ||
        (current && n.folder !== current.id)
      )
        return false
      return (
        !needle ||
        [n.text, n.excerpt].some((value) => value?.replace(/\s+/g, ' ').toLowerCase().includes(needle))
      )
    })
    .sort(
      (a, b) => a.anchors[0].page - b.anchors[0].page || a.anchors[0].boxes[0].y - b.anchors[0].boxes[0].y,
    )
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [filter, needle])
  function update(id: string, changes: Pick<PaperNote, 'star' | 'folder'>) {
    patch((d) => ({ notes: d.notes.map((n) => (n.id === id ? { ...n, ...changes } : n)) }))
  }
  function drop(id: string) {
    return {
      onDragOver(e: React.DragEvent) {
        if (!e.dataTransfer.types.includes(dragType)) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'move'
        setHover(id)
      },
      onDragLeave() {
        setHover('')
      },
      onDrop(e: React.DragEvent) {
        const target = e.dataTransfer.getData(dragType)
        if (!target) return
        e.preventDefault()
        e.stopPropagation()
        setHover('')
        update(target, id === 'star' ? { star: true } : { folder: id === 'none' ? '' : id })
      },
    }
  }
  return (
    <>
      <div className="notes-head">
        <h2>
          메모{' '}
          <span aria-live="polite">
            {shown.length === notes.length ? notes.length : shown.length + ' / ' + notes.length}
          </span>
        </h2>
        <button className="place-note" aria-pressed={placing} onClick={togglePlace}>
          <Plus size={15} />
          위치 메모
        </button>
      </div>
      <div className="compact-search">
        <Search size={15} />
        <input
          aria-label="메모 검색"
          placeholder="메모와 원문 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
              e.stopPropagation()
              setQuery('')
            }
          }}
        />
        {query && (
          <button className="icon" title="메모 검색 지우기" onClick={() => setQuery('')}>
            <X />
          </button>
        )}
      </div>
      <div className="note-filters">
        {(
          [
            ['all', '전체'],
            ['star', '즐겨찾기'],
            ['none', '미분류'],
          ] as const
        ).map(([id, title]) => (
          <button
            key={id}
            aria-pressed={filter === id}
            title={title}
            data-drop={hover === id}
            onClick={() => setFilter(id)}
            {...(id === 'all' ? {} : drop(id))}
          >
            {id === 'star' && <Star size={13} fill={filter === id ? 'currentColor' : 'none'} />}
            {title}
          </button>
        ))}
      </div>
      <div className="note-folders-head">
        <button
          className="folder-label"
          aria-expanded={expanded}
          disabled={!folders.length}
          onClick={() => setExpanded(!expanded)}
        >
          폴더 {folders.length > 0 && <ChevronDown size={14} />}
        </button>
        {!expanded && current && <span title={current.name}>{current.name}</span>}
        <button
          className="icon"
          title="메모 폴더 만들기"
          onClick={() => {
            setExpanded(true)
            setAction({ kind: 'folder' })
          }}
        >
          <FolderPlus />
        </button>
      </div>
      {expanded && folders.length > 0 && (
        <div className="note-folders">
          {folders.map((f) => (
            <div key={f.id} className="note-folder" data-drop={hover === f.id} {...drop(f.id)}>
              <button
                className="note-filter"
                title={f.name}
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
              >
                {filter === f.id ? <FolderOpen size={15} /> : <Folder size={15} />}
                <span>{f.name}</span>
                <small>{counts.get(f.id) ?? 0}</small>
              </button>
              <button
                className="icon"
                title={f.name + ' 메모 폴더 편집'}
                onClick={() => setAction({ kind: 'folder', folder: f })}
              >
                <Ellipsis />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="rail-list" ref={list}>
        <div className="notes-list">
          {!shown.length && (
            <p>
              {needle
                ? '검색 결과가 없습니다.'
                : filter === 'star'
                  ? '메모 옆 별표를 눌러 즐겨찾기에 추가하세요.'
                  : current
                    ? '전체 목록에서 메모를 이 폴더로 끌어오거나 새 메모를 작성하세요.'
                    : filter === 'none'
                      ? '미분류 메모가 없습니다.'
                      : '문장을 드래그하거나 PDF에서 위치를 선택해 메모를 남겨 보세요.'}
            </p>
          )}
          {shown.map((note) => (
            <div
              key={note.id}
              className="note-entry"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(dragType, note.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => setHover('')}
            >
              <button className="note-jump" onClick={() => jump(note)} title={note.text}>
                <b>{notePages(note)}</b>
                {note.excerpt && <small>{preview(note.excerpt, needle)}</small>}
                <span>{preview(note.text, needle)}</span>
                {note.folder && !current && (
                  <em>
                    <Folder size={12} />
                    {folderNames.get(note.folder)}
                  </em>
                )}
              </button>
              <button
                className="icon note-star"
                title={note.star ? '즐겨찾기 해제' : '즐겨찾기 추가'}
                aria-pressed={!!note.star}
                onClick={() => update(note.id, { star: !note.star })}
              >
                <Star fill={note.star ? 'currentColor' : 'none'} />
              </button>
              <button
                className="icon note-move-folder"
                title="메모 폴더 이동"
                onClick={() => setAction({ kind: 'move', note })}
              >
                <FolderInput />
              </button>
              <button
                className="icon"
                title="메모 편집"
                onClick={() => {
                  jump(note)
                  edit(note)
                }}
              >
                <Pencil size={13} />
              </button>
              <NoteCite compact note={note} cite={(withText) => cite(note, withText)} />
            </div>
          ))}
        </div>
      </div>
      {action && (
        <NoteFolderDialog
          action={action}
          folders={folders}
          patch={patch}
          close={(removed) => {
            if (removed === filter) setFilter('none')
            setAction(undefined)
          }}
        />
      )}
    </>
  )
}
