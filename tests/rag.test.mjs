import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createEngine, rank, splitText, turns } from '../rag/engine.mjs'
import { ask, defaults } from '../desktop/api.mjs'

const pair = (q, a) => [
  { role: 'user', content: q },
  { role: 'assistant', content: a },
]
const base = {
  paper: 'sample',
  sessionId: 'alpha',
  mode: 'auto',
  question: '세포에서 에너지를 만들어 내는 소기관은 무엇인가요?',
  history: [],
  pages: [],
}

test('real multilingual embeddings retrieve English evidence for Korean questions and persist in SQLite', async (t) => {
  const path = join(mkdtempSync(join(tmpdir(), 'folio-e5-')), 'index.sqlite')
  const pages = [
    'A bank can borrow money at a lower interest rate.',
    'A team of archaeologists discovered the ruins of a city.',
    'The authors evaluate three dimensionality reduction algorithms on synthetic data.',
    'Linear projections preserve directions of greatest variance in the data.',
    'Quantitative tests of statistical significance were performed.',
    'Severe weather warnings have led to flight cancellations.',
    'The mitochondria supply energy to a cell by producing ATP during respiration.',
    'A discussion of the political history of Europe.',
  ].map((text, i) => ({ page: i + 1, text }))
  let engine = createEngine(path, 'models/e5')
  t.after(() => engine.close())
  const input = { ...base, pages, quotes: [{ page: 4, text: 'ATP' }] }
  const result = await engine.run({ ...base, pages })
  assert.match(result.context, /mitochondria/)
  assert.ok(result.sources.pages.length <= 5)
  assert.ok(result.sources.pages.length < pages.length)
  engine.close()
  engine = createEngine(path, 'models/e5')
  const log = []
  const cached = await engine.run(input, undefined, (s) => log.push(s))
  assert.doesNotMatch(log.join(' '), /색인/)
  assert.match(cached.context, /\[p. 4\] Quote: ATP/)
  const last = Array.from({ length: 3 }, (_, i) => pair('질문 ' + i, '답변 ' + i)).flat()
  const history = [...pair('산소', pages[6].text), ...last]
  const withMemory = await engine.run({ ...base, mode: 'quotes', history })
  assert.match(withMemory.memory, /mitochondria/)
  assert.deepEqual(withMemory.history, last)
  const isolated = await engine.run({ ...base, mode: 'quotes', sessionId: 'other', history: last })
  assert.equal(isolated.memory, '')
  assert.deepEqual(isolated.history, last)
  const db = new DatabaseSync(path)
  const count = () => db.prepare("SELECT count(*) AS n FROM embeddings WHERE scope LIKE 'chat:%'").get().n
  assert.ok(count() > 0)
  engine.forget('alpha')
  assert.equal(count(), 0)
  db.close()
})

test('BM25 helps a rare term win and semantic similarity can retrieve a passage without keyword overlap', () => {
  const rows = [
    { text: 'Experiment Zephyr820', vector: [0.84] },
    { text: 'Experiment temperature', vector: [0.86] },
    { text: 'An unrelated text', vector: [0.66] },
  ]
  assert.equal(rank(rows, 'Zephyr820', [1])[0].text, rows[0].text)
  assert.equal(rank(rows, '온도', [1])[0].text, rows[1].text)
  const parts = splitText('검증할 요소와 문장입니다. '.repeat(170) + '마지막 문단')
  assert.ok(parts.length > 2 && parts.every((p) => p.length <= 840))
  assert.ok(parts.at(-1).endsWith('마지막 문단'))
})

test('three recent complete pairs including long text survive, older memory is bounded and errors excluded', async (t) => {
  const engine = createEngine(':memory:', 'models/e5')
  t.after(() => engine.close())
  const recent = [
    ...pair('시험 ' + 'A'.repeat(6900) + '마지막', '답변1'),
    ...pair('둘', '답변2'),
    ...pair('셋', '답변3'),
  ]
  const history = [
    ...pair('Zephyr820', '첫 근거'),
    ...pair('Zephyr820', '두 번째 근거'),
    ...pair('Zephyr820', '세 번째 근거'),
    ...recent,
    { role: 'user', content: '중단된 질문' },
    { role: 'assistant', content: '전송 실패', error: 'error' },
  ]
  const result = await engine.run({ ...base, mode: 'quotes', question: 'Zephyr820', history })
  assert.equal(turns(history).length, 6)
  assert.deepEqual(result.history, recent)
  assert.equal(result.sources.earlier.length, 2)
  assert.doesNotMatch(result.memory, /실패|시험/)
  assert.equal(result.context, '')
})

test('only explicitly included note excerpts count as PDF evidence, with their matching note numbers', async (t) => {
  const engine = createEngine(':memory:', 'models/e5')
  t.after(() => engine.close())
  const result = await engine.run({
    ...base,
    mode: 'quotes',
    noteQuotes: [
      { text: 'my memo' },
      { text: 'compare equations', page: 2, endPage: 3, excerpt: 'page content' },
    ],
  })
  assert.equal(result.context, '[p. 2–3] PDF quote for note 2: page content')
  assert.equal(result.noteContext, 'Note 1: my memo\n\nNote 2: compare equations')
  assert.equal(result.sources.noteQuotes, 2)
  assert.equal(result.sources.noteExcerpts, 1)
  assert.equal(result.sources.chars, result.context.length + result.noteContext.length)
})

test('explicit chat excerpts remain separate from PDF evidence in all modes and across providers', async (t) => {
  const engine = createEngine(':memory:', 'models/e5')
  t.after(() => engine.close())
  const chatQuotes = [
    { role: 'assistant', text: '가'.repeat(13000) + 'LAST_QUOTE' },
    { role: 'user', text: 'FOLLOW_UP' },
  ]
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    const body = JSON.parse(opts.body)
    requests.push(body.input?.at(-1).content ?? body.contents.at(-1).parts[0].text)
    return Response.json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })
  })
  for (const mode of ['auto', 'page', 'full', 'quotes']) {
    const result = await engine.run({
      ...base,
      mode,
      chatQuotes,
      pages: [{ page: 2, text: 'Paper content' }],
    })
    assert.equal(result.sources.chatQuotes, 2)
    assert.equal(result.sources.quotes, 0)
    assert.deepEqual(result.sources.pages, mode === 'quotes' ? [] : [2])
    assert.equal(result.sources.chars, result.context.length + result.chatContext.length)
    assert.doesNotMatch(result.context, /LAST_QUOTE|FOLLOW_UP/)
    assert.equal(result.memory, '')
    for (const provider of ['openai', 'gemini']) {
      await ask(
        { ...defaults, provider, key: 'fake', model: 'demo' },
        { ...result, question: 'Explain' },
        undefined,
        () => {},
      )
      const sent = requests.at(-1)
      assert.ok(sent.includes(chatQuotes[0].text))
      assert.match(sent, /User quote: FOLLOW_UP\n\nQuestion:\nExplain$/)
      if (mode === 'quotes') assert.doesNotMatch(sent, /PDF excerpts|\[p\./)
    }
  }
})
test('whole-paper mode preserves the last page beyond old limits, passes full recent answers to API', async (t) => {
  const engine = createEngine(':memory:', 'models/e5')
  t.after(() => engine.close())
  const history = pair('Question', 'x'.repeat(6800) + 'LAST_ANSWER')
  const input = {
    ...base,
    history,
    mode: 'full',
    pages: [
      { page: 1, text: 'x'.repeat(95000) },
      { page: 2, text: 'LAST_PAGE' },
    ],
  }
  const result = await engine.run(input)
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    const { input } = JSON.parse(opts.body)
    assert.match(input[1].content, /LAST_ANSWER/)
    assert.match(input.at(-1).content, /\[p. 2\] LAST_PAGE/)
    return new Response('data: {"type":"response.output_text.delta","delta":"ok"}\n\n')
  })
  await ask(
    { ...defaults, key: 'fake', model: 'demo' },
    { ...result, question: '요약' },
    new AbortController().signal,
    () => {},
  )
  const partial = await engine.run({ ...input, mode: 'page', pages: input.pages.slice(1) })
  assert.equal(partial.context, '[p. 2] LAST_PAGE')
  const quoted = await engine.run({ ...input, mode: 'quotes', quotes: [{ text: 'direct', page: 8 }] })
  assert.equal(quoted.context, '[p. 8] Quote: direct')
})
