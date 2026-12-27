import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, KeyRound, LockKeyhole, Trash2, X } from 'lucide-react'
import type { Connection, Provider } from './model'
import providers from '../desktop/providers.json'

export function Settings({
  settings,
  update,
  close,
}: {
  settings: Connection
  update: (s: Connection, deleted?: boolean) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [provider, setProvider] = useState(settings.lastProvider)
  const [base, setBase] = useState(settings.profiles[provider]?.base ?? providers[provider].base)
  const [key, setKey] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState(settings.error)
  const [deleting, setDeleting] = useState(false)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const saved = settings.profiles[provider]
  const existing = saved?.hasKey && saved.base === base.trim()
  return (
    <dialog
      ref={dialog}
      className="settings"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const result = await window.folio.save({ provider, base, key })
          if (result.error) return setError(result.error)
          update(result)
        }}
      >
        <div className="dialog-title">
          <KeyRound size={21} />
          <h2>AI 연결 설정</h2>
          <button type="button" className="icon" aria-label="닫기" onClick={close}>
            <X />
          </button>
        </div>
        <p className="muted">
          API 키는 제공업체별로 저장됩니다. 모델은 각 세션의 입력창 오른쪽 아래에서 선택하세요.
        </p>
        <label>
          API 제공업체
          <select
            aria-label="API 제공업체"
            value={provider}
            onChange={(e) => {
              const which = e.target.value as Provider
              setProvider(which)
              const next = settings.profiles[which] ?? providers[which]
              setBase(next.base)
              setKey('')
              setShow(false)
              setDeleting(false)
              setError('')
            }}
          >
            <option value="openai">OpenAI</option>
            <option value="gemini">Google Gemini</option>
            <option value="compatible">OpenAI 호환 서버</option>
          </select>
        </label>
        {provider === 'compatible' && (
          <label>
            API 기본 주소
            <input
              required
              type="url"
              placeholder="https://example.com/v1"
              value={base}
              onChange={(e) => setBase(e.target.value)}
            />
            <small>Chat Completions 방식 · 로컬 서버에서는 API 키 생략 가능</small>
          </label>
        )}
        <label>
          {provider === 'gemini' ? 'Gemini API 키' : 'API 키'}
          <div className="secret">
            <input
              autoComplete="off"
              type={show ? 'text' : 'password'}
              placeholder={
                existing
                  ? '저장된 키 사용 중 ••••••••'
                  : provider === 'gemini'
                    ? 'Google AI Studio에서 발급한 키 입력'
                    : 'API 키 입력'
              }
              value={key}
              onChange={(e) => {
                setKey(e.target.value)
                setError('')
              }}
            />
            <button
              type="button"
              className="icon"
              aria-label={show ? '키 숨기기' : '입력한 키 보기'}
              onClick={() => setShow(!show)}
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          </div>
        </label>
        <small className="privacy">
          <LockKeyhole size={14} /> API 키는 이 PC에 암호화해 저장됩니다.
        </small>
        {error && <div className="error">{error}</div>}
        <div className="dialog-buttons">
          {saved && (
            <button
              type="button"
              className="danger"
              onClick={async () => {
                if (!deleting) return setDeleting(true)
                const result = await window.folio.clear(provider)
                if (result.error) return setError(result.error)
                update(result, true)
              }}
            >
              <Trash2 size={15} />
              {deleting ? '삭제 확인' : '연결 삭제'}
            </button>
          )}
          <span className="grow" />
          <button type="button" className="secondary" onClick={close}>
            취소
          </button>
          <button type="submit" className="primary">
            저장
          </button>
        </div>
      </form>
    </dialog>
  )
}
