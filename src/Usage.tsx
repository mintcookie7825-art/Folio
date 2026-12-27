import { useEffect, useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChartNoAxesColumn, X, ChevronDown } from 'lucide-react'
import type { Rates, Thread, Usage } from './model'

const format = (value?: number) => (value === undefined ? '—' : value.toLocaleString('ko-KR'))
function usd(n?: number) {
  if (n === undefined) return '확인 불가'
  if (n > 0 && n < 0.000001) return '< $0.000001'
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
}
const keyFor = (u: Usage) => u.provider + '/' + u.model
function cost(u: Usage, thread: Thread) {
  const rates = thread.rates?.[keyFor(u)]
  if (!rates || u.reported || u.input === undefined || u.output === undefined) return u.usd
  const cached = Math.min(u.cached ?? 0, u.input)
  return ((u.input - cached) * rates.input + cached * rates.cached + u.output * rates.output) / 1e6
}

export function AnswerUsage({ usage: u, thread }: { usage?: Usage; thread: Thread }) {
  if (!u || (u.input === undefined && u.output === undefined && u.usd === undefined))
    return <span className="answer-usage">사용량 정보 없음</span>
  const amount = cost(u, thread)
  const more = [
    u.model,
    u.cached ? '입력 중 캐시 ' + format(u.cached) : '',
    u.written ? '캐시 쓰기 ' + format(u.written) : '',
    u.longWrites ? '그중 12시간 캐시 ' + format(u.longWrites) : '',
    u.thinking ? '출력 중 추론 ' + format(u.thinking) : '',
    u.reported
      ? 'API 보고 금액'
      : amount === undefined
        ? u.input === undefined || u.output === undefined
          ? 'API 토큰 정보 부족'
          : '세션 사용량에서 단가 설정 가능'
        : thread.rates?.[keyFor(u)]
          ? '직접 설정한 단가 기준'
          : '표준 유료 단가 기준',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <span title={more} className="answer-usage">
      <span>입력 {format(u.input)} 토큰</span>
      <span>출력 {format(u.output)} 토큰</span>
      <span>
        {u.reported || amount === undefined ? '비용' : '예상 비용'} {usd(amount)}
      </span>
    </span>
  )
}

type Item = Usage | null
function totals(rows: Item[], thread: Thread) {
  let input = 0,
    output = 0,
    dollars = 0,
    unknownInput = 0,
    unknownOutput = 0,
    missingCost = 0,
    estimated = 0
  for (const u of rows) {
    if (u?.input === undefined) unknownInput++
    else input += u.input
    if (u?.output === undefined) unknownOutput++
    else output += u.output
    const amount = u ? cost(u, thread) : undefined
    if (amount === undefined) missingCost++
    else {
      dollars += amount
      if (!u?.reported) estimated++
    }
  }
  return {
    input: unknownInput && unknownInput === rows.length ? undefined : input,
    output: unknownOutput && unknownOutput === rows.length ? undefined : output,
    amount: missingCost && missingCost === rows.length ? undefined : dollars,
    unknown: rows.filter((u) => u?.input === undefined || u?.output === undefined).length,
    missingCost,
    estimated,
  }
}

function EditRates({ rates, save }: { rates?: Rates; save: (value?: Rates) => void }) {
  return (
    <details className="edit-rates">
      <summary>
        {rates ? '직접 설정한 단가' : '단가 설정'} <ChevronDown size={12} />
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const fields = new FormData(e.currentTarget)
          const input = Number(fields.get('input'))
          save({
            input,
            output: Number(fields.get('output')),
            cached: fields.get('cached') === '' ? input : Number(fields.get('cached')),
          })
          e.currentTarget.closest('details')?.removeAttribute('open')
        }}
      >
        <p>
          100만 토큰당 USD · 이 세션에서 같은 모델로 받은 답변에 적용됩니다. 캐시 쓰기에는 일반 입력 단가를
          적용하고 API가 보고한 금액은 유지합니다.
        </p>
        <div className="rate-fields">
          <label>
            입력
            <input
              type="number"
              min="0"
              max="1000000"
              step="any"
              name="input"
              defaultValue={rates?.input}
              required
            />
          </label>
          <label>
            캐시 입력
            <input
              type="number"
              min="0"
              max="1000000"
              step="any"
              name="cached"
              defaultValue={rates?.cached}
              placeholder="입력과 동일"
            />
          </label>
          <label>
            출력
            <input
              type="number"
              min="0"
              max="1000000"
              step="any"
              name="output"
              defaultValue={rates?.output}
              required
            />
          </label>
        </div>
        <div className="rate-actions">
          {rates && (
            <button type="button" className="secondary" onClick={() => save()}>
              기본값 복원
            </button>
          )}
          <button type="submit" className="primary">
            단가 적용
          </button>
        </div>
      </form>
    </details>
  )
}

export function SessionUsage({
  thread,
  update,
}: {
  thread: Thread
  update: (patch: Partial<Thread>) => void
}) {
  const [show, setShow] = useState(false)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (show) ref.current?.showModal()
  }, [show])
  const rows = [
    ...(thread.replaced || []),
    ...thread.messages.filter((m) => m.role === 'assistant').map((m) => m.usage ?? null),
  ]
  const sum = totals(rows, thread)
  const groups = new Map<string, Usage[]>()
  if (show)
    for (const u of rows)
      if (u) {
        const key = keyFor(u)
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key)!.push(u)
      }
  const label = sum.estimated ? '예상 비용' : '비용'
  return (
    <>
      <button
        type="button"
        className="usage-button"
        aria-label="세션 사용량"
        title="세션 누적 사용량과 비용"
        onClick={() => setShow(true)}
      >
        <ChartNoAxesColumn size={15} />
        <span>세션 사용량</span>
        {rows.length > 0 && sum.amount !== undefined && (
          <b>
            {sum.estimated ? '≈ ' : ''}
            {usd(sum.amount)}
            {sum.missingCost ? '*' : ''}
          </b>
        )}
      </button>
      {show &&
        createPortal(
          <dialog
            ref={ref}
            aria-label="세션 누적 사용량"
            className="usage-dialog"
            onClose={() => setShow(false)}
            onClick={(e) => {
              if (e.target === ref.current) ref.current.close()
            }}
          >
            <div>
              <div className="dialog-title">
                <ChartNoAxesColumn size={20} />
                <h2>세션 사용량</h2>
                <button className="icon" title="닫기" onClick={() => ref.current?.close()}>
                  <X />
                </button>
              </div>
              <p>
                답변 {format(rows.length)}건
                {!sum.unknown &&
                  sum.input !== undefined &&
                  sum.output !== undefined &&
                  ' · 총 ' + format(sum.input + sum.output) + ' 토큰'}
                {!!thread.replaced?.length &&
                  ' · 재생성 전 답변 ' + format(thread.replaced.length) + '건 포함'}
              </p>
              <div className="usage-totals">
                <div>
                  입력 토큰<strong>{format(sum.input)}</strong>
                </div>
                <div>
                  출력 토큰<strong>{format(sum.output)}</strong>
                </div>
                <div>
                  {label}
                  {sum.missingCost && sum.amount !== undefined ? ' (일부)' : ''}
                  <strong>{usd(sum.amount)}</strong>
                </div>
              </div>
              {!!(sum.unknown || sum.missingCost) && (
                <p className="missing-usage">
                  토큰 정보가 불완전한 답변 {sum.unknown}건 · 비용 미집계 {sum.missingCost}건<br />
                  확인된 수치만 합산합니다.
                </p>
              )}
              {[...groups].map(([key, items]) => {
                const detail = totals(items, thread)
                const rates = thread.rates?.[key]
                return (
                  <section key={key} className="usage-group">
                    <div>
                      <strong>{items[0].model}</strong>
                      <b>
                        {detail.estimated ? '≈ ' : ''}
                        {usd(detail.amount)}
                        {detail.missingCost && detail.amount !== undefined ? '*' : ''}
                      </b>
                    </div>
                    <div>
                      <small>
                        {items[0].provider === 'gemini'
                          ? 'Gemini'
                          : items[0].provider === 'openai'
                            ? 'OpenAI'
                            : '호환 서버'}{' '}
                        · {items.length}건 · 입력 {format(detail.input)} · 출력 {format(detail.output)}
                      </small>
                    </div>
                    {items.some((u) => !u.reported && u.input !== undefined && u.output !== undefined) && (
                      <EditRates
                        key={JSON.stringify(rates)}
                        rates={rates}
                        save={(value) => {
                          const next = { ...thread.rates }
                          if (value) next[key] = value
                          else delete next[key]
                          update({ rates: next })
                        }}
                      />
                    )}
                  </section>
                )
              })}
              <p className="usage-note">
                입력에는 캐시 토큰이, 출력에는 추론 토큰이 포함됩니다. ≈ 표시는 표준 유료 단가 또는 직접
                설정한 단가로 계산한 예상 금액입니다. 무료 사용량, 할인 및 세금에 따라 청구액은 달라질 수
                있습니다.
              </p>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  )
}
