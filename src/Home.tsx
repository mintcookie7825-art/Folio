import { useEffect, useState, useCallback } from 'react'
import { FilePlus2, FileText, LibraryBig, RefreshCw, Star, X } from 'lucide-react'
import type { Paper } from './model'
import './home.css'

// Check the paths on entry and after switching back from another window or File Explorer.
export function useRecentPapers(active: boolean, docs: Paper[]) {
  const [recent, setRecent] = useState<Paper[]>()
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((n) => n + 1), [])
  useEffect(() => {
    if (!active) {
      setRecent(undefined)
      return
    }
    let disposed = false
    window.folio
      .recentPapers()
      .then((rows) => {
        if (!disposed) setRecent(Array.isArray(rows) ? rows : [])
      })
      .catch(() => {
        if (!disposed) setRecent([])
      })
    window.addEventListener('focus', refresh)
    return () => {
      disposed = true
      window.removeEventListener('focus', refresh)
    }
  }, [active, docs, revision, refresh])
  return { recent, refresh }
}

const formatDate = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' })
const formatTime = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' })
function lastOpened(time: number) {
  const date = new Date(time)
  return date.toDateString() === new Date().toDateString()
    ? '오늘 ' + formatTime.format(date)
    : formatDate.format(date)
}

export function Home({
  recent,
  refresh,
  openRecent,
  pick,
  notify,
}: {
  recent?: Paper[]
  refresh: () => void
  openRecent: (id: string) => void
  pick: () => void
  notify: (message: string) => void
}) {
  async function removeRecent(id: string) {
    const result = await window.folio.editShelf({ op: 'remove-recent', id })
    notify(result.error ?? '최근 목록에서만 제거했습니다. 보관함에서 다시 열 수 있습니다.')
  }
  return (
    <div className="home">
      <section>
        <button className="home-pick" onClick={pick}>
          <span className="home-open-icon">
            <FilePlus2 size={26} />
          </span>
          <span>
            <strong>PDF 열기</strong>
            <small>파일을 여기로 끌어 놓거나 클릭해서 선택하세요.</small>
          </span>
          <kbd>Ctrl + O</kbd>
        </button>
        <div className="home-heading">
          <h1>최근 열어본 PDF</h1>
          <button className="icon" onClick={refresh} title="최근 문서 새로고침">
            <RefreshCw size={16} />
          </button>
        </div>
        {recent?.length ? (
          <div className="home-list">
            {recent.map((doc) => (
              <div className="home-row" key={doc.id}>
                <button className="home-paper" onClick={() => openRecent(doc.id)} title={doc.name}>
                  <FileText size={23} />
                  <span>
                    <strong>{doc.name}</strong>
                    <small>{doc.id === 'sample' ? 'Folio 예제 문서' : doc.location}</small>
                  </span>
                  {doc.star && <Star className="home-star" size={15} fill="currentColor" />}
                  <time
                    dateTime={new Date(doc.opened).toISOString()}
                    title={new Date(doc.opened).toLocaleString('ko-KR')}
                  >
                    {lastOpened(doc.opened)}
                  </time>
                </button>
                <button
                  className="icon home-remove"
                  title="최근 목록에서만 제거"
                  aria-label={doc.name + ' 최근 목록에서만 제거'}
                  onClick={() => removeRecent(doc.id)}
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="home-empty">
            <p>{recent ? '최근에 열어본 PDF가 없습니다.' : '최근 문서를 확인하고 있습니다.'}</p>
            {recent && (
              <button onClick={() => window.folio.showShelf()}>
                <LibraryBig size={16} />
                보관함 열기
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
