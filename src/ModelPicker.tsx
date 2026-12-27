import { useEffect, useLayoutEffect, useState, useRef, type RefObject } from 'react'
import { Check, ChevronDown, Cpu, KeyRound, RefreshCw, Search, X } from 'lucide-react'
import type { Connection, Provider, SessionModel } from './model'

const names: Record<Provider, string> = {
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  compatible: 'OpenAI 호환 서버',
}

type Props = {
  settings: Connection
  selection?: SessionModel
  onChoose: (selection: SessionModel) => void
  anchor: RefObject<HTMLButtonElement | null>
  openSettings: () => void
  disabled: boolean
  active: boolean
}

export function ModelPicker({
  settings,
  selection,
  onChoose,
  anchor,
  openSettings,
  disabled,
  active,
}: Props) {
  const [open, setOpen] = useState(false)
  const [provider, setProvider] = useState(selection?.provider ?? settings.lastProvider)
  const [models, setModels] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [manual, setManual] = useState(false)
  const [modelId, setModelId] = useState('')
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const panel = useRef<HTMLDivElement>(null)
  const profiles = Object.keys(settings.profiles) as Provider[]
  const profile = settings.profiles[provider]
  const current = selection?.provider === provider ? selection.model : undefined
  const custom = provider === 'compatible' || manual
  useEffect(() => {
    if (!active || disabled) setOpen(false)
  }, [active, disabled])
  useLayoutEffect(() => {
    if (!open) return
    function position() {
      const button = anchor.current?.getBoundingClientRect()
      const popup = panel.current
      if (!button || !popup) return
      popup.style.left =
        Math.max(12, Math.min(window.innerWidth - popup.offsetWidth - 12, button.right - popup.offsetWidth)) +
        'px'
      popup.style.bottom = window.innerHeight - button.top + 7 + 'px'
      popup.style.maxHeight = Math.max(155, button.top - 85) + 'px'
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
        anchor.current?.focus()
      }
    }
    position()
    window.addEventListener('resize', position)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('keydown', escape)
    }
  }, [open, anchor])
  useEffect(() => {
    if (!open || !profile) return
    setModels(current ? [current] : [])
    setError('')
    setQuery('')
    setModelId(current || '')
    if (custom) {
      setLoading(false)
      return
    }
    let stale = false
    setLoading(true)
    window.folio
      .models(provider)
      .then((result) => {
        if (stale) return
        if (result.error) setError(result.error)
        if (result.models) setModels(Array.from(new Set([...(current ? [current] : []), ...result.models])))
      })
      .catch(() => {
        if (!stale) setError('모델을 불러올 수 없습니다.')
      })
      .finally(() => {
        if (!stale) setLoading(false)
      })
    return () => {
      stale = true
    }
  }, [open, provider, profile, refresh, current, custom])
  function manage() {
    setOpen(false)
    openSettings()
  }
  function choose(id: string) {
    if (!profile) return
    let model = id.trim()
    if (provider === 'gemini') {
      model = model.replace(/^models\//, '')
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model)) return setError('Gemini 모델 ID를 확인해 주세요.')
    }
    if (!model || model.length > 200) return setError('모델 이름을 확인해 주세요.')
    onChoose({ provider, model, base: profile.base })
    setOpen(false)
    anchor.current?.focus()
  }
  const shown = models.filter((id) => id.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      <button
        ref={anchor}
        className="model-button connection"
        aria-label="모델 설정"
        title={selection ? names[selection.provider] + ' · ' + selection.model : '모델 설정'}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (!profiles.length) return manage()
          setManual(false)
          setProvider(selection?.provider ?? settings.lastProvider)
          setOpen(!open)
        }}
      >
        <Cpu size={15} />
        <span>{selection?.model ?? '모델 설정'}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <>
          <div className="dismiss" onClick={() => setOpen(false)} />
          <div ref={panel} className="popover model-pop" role="dialog" aria-label="채팅 모델 선택">
            <div className="model-heading">
              <strong>이 세션의 모델</strong>
              <button className="icon" title="닫기" onClick={() => setOpen(false)}>
                <X />
              </button>
            </div>
            <div className="model-provider">
              <select
                aria-label="연결된 API"
                value={provider}
                onChange={(e) => {
                  setManual(false)
                  setModels([])
                  setProvider(e.target.value as Provider)
                }}
              >
                {profiles.map((id) => (
                  <option key={id} value={id}>
                    {names[id]}
                  </option>
                ))}
              </select>
              {!custom && (
                <button
                  className="icon"
                  title="모델 새로고침"
                  disabled={loading}
                  onClick={() => setRefresh((n) => n + 1)}
                >
                  <RefreshCw className={loading ? 'loading' : ''} />
                </button>
              )}
            </div>
            {custom ? (
              <form
                className="manual-model"
                onSubmit={(e) => {
                  e.preventDefault()
                  choose(modelId)
                }}
              >
                <input
                  aria-label="모델 ID"
                  autoFocus
                  required
                  maxLength={200}
                  placeholder="모델 ID 입력"
                  value={modelId}
                  onChange={(e) => {
                    setError('')
                    setModelId(e.target.value)
                  }}
                />
                <button type="submit" className="primary" disabled={!modelId.trim()}>
                  적용
                </button>
              </form>
            ) : (
              <div className="compact-search">
                <Search size={15} />
                <input
                  autoFocus
                  aria-label="모델 검색"
                  placeholder="모델 검색"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            )}
            {error && <small className="model-issue">{error}</small>}
            {!custom && (
              <div className="model-options">
                {shown.map((id) => (
                  <button key={id} title={id} aria-pressed={current === id} onClick={() => choose(id)}>
                    <span>{id}</span>
                    {current === id && <Check size={16} />}
                  </button>
                ))}
                {loading && !shown.length && <small>모델을 불러오는 중…</small>}
                {!loading && !error && !shown.length && <small>검색 결과가 없습니다.</small>}
              </div>
            )}
            {provider !== 'compatible' && (
              <button className="toggle-manual" onClick={() => setManual(!manual)}>
                {manual ? '목록에서 선택' : '모델 ID 직접 입력'}
              </button>
            )}
            <button className="manage-models" onClick={manage}>
              <KeyRound size={15} />
              API 연결 관리
            </button>
          </div>
        </>
      )}
    </>
  )
}
