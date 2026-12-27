import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { loadEncoder } from './embedding.mjs'

const hash = (text) => createHash('sha256').update(text).digest('hex')
const namespace = (kind, id) => kind + ':' + hash(id)
const version = 'multilingual-e5-small-761b726d-q8-v1:'
const common = new Set(
  'a an the for on as of to and in from with is are how what do can i explain please 이 그 위 대해 대한 설명 설명해 설명해줘 알려줘 주세요 알려 줘 내용 문장 논문 질문 답변 이전 다시 문답 대화'.split(
    ' ',
  ),
)

function terms(text) {
  const words =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) || []
  const result = []
  for (let word of words) {
    if (word.length > 2 && /[가-힣]/.test(word))
      word = word.replace(/(?:에서|으로|에게|[은는이가을를의와과])$/u, '')
    if (common.has(word) || word.length < 2) continue
    result.push(word)
    if (/^[가-힣]{3,}$/.test(word)) {
      for (let i = 1; i < word.length; i++) result.push(word.slice(i - 1, i + 1))
    }
  }
  return result
}

// Keep page boundaries and a short overlap. Non-ASCII-heavy passages need a smaller character window.
export function splitText(raw) {
  const text = raw.replace(/\s+/gu, ' ').trim()
  const parts = []
  for (let start = 0; start < text.length;) {
    let end = start,
      units = 0
    while (end < text.length && units < 840) {
      const c = text.codePointAt(end)
      units += c > 127 ? 2.25 : 1
      end += c > 65535 ? 2 : 1
    }
    if (end < text.length) {
      const tail = text.slice(start + Math.floor((end - start) * 0.6), end)
      const cut = Math.max(
        tail.lastIndexOf('. '),
        tail.lastIndexOf('? '),
        tail.lastIndexOf('! '),
        tail.lastIndexOf('。'),
      )
      const space = cut >= 0 ? cut : tail.lastIndexOf(' ')
      if (space >= 0) end -= tail.length - space - 1
    }
    parts.push(text.slice(start, end).trim())
    if (end === text.length) break
    start = end - Math.min(85, Math.floor((end - start) * 0.15))
    const boundary = text.indexOf(' ', start)
    if (boundary >= start && boundary < end) start = boundary + 1
    if (/[\uDC00-\uDFFF]/.test(text[start])) start++
  }
  return parts
}
function dot(a, b) {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i]
  return sum
}

// Calculate BM25 over only the candidates belonging to this document or this thread.
export function rank(chunks, query, vector) {
  const keys = new Set(terms(query))
  const df = new Map()
  let total = 0
  const rows = chunks.map((chunk) => {
    const tokens = terms(chunk.text),
      freq = new Map()
    for (const t of tokens) if (keys.has(t)) freq.set(t, (freq.get(t) || 0) + 1)
    for (const t of freq.keys()) df.set(t, (df.get(t) || 0) + 1)
    total += tokens.length
    return { chunk, freq, length: tokens.length }
  })
  const avg = total / rows.length || 1
  return rows
    .map(({ chunk, freq, length }) => {
      let bm25 = 0
      for (const [t, n] of freq) {
        const idf = Math.log(1 + (rows.length - df.get(t) + 0.5) / (df.get(t) + 0.5))
        bm25 += (idf * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * length) / avg))
      }
      const cosine = dot(chunk.vector, vector)
      const semantic = Math.max(0, (cosine - 0.68) / 0.32)
      const score = 0.65 * semantic + 0.35 * (bm25 / (bm25 + 1.6))
      return { ...chunk, bm25, cosine, score }
    })
    .sort((a, b) => b.score - a.score)
}

function bestPages(rows) {
  const selected = []
  const seen = new Set()
  while (rows.length && selected.length < 5) {
    const next = rows.shift()
    if (seen.has(next.digest)) continue
    if (selected.length >= 2 && next.score < selected[0].score * 0.48) break
    selected.push(next)
    seen.add(next.digest)
    // Prefer a second useful page over highly overlapping passages.
    for (const row of rows) if (row.page === next.page) row.score *= 0.85
    rows.sort((a, b) => b.score - a.score)
  }
  return selected.sort((a, b) => a.page - b.page || a.index - b.index)
}

export function turns(history) {
  const pairs = []
  for (let i = 1; i < history.length; i++) {
    const q = history[i - 1],
      a = history[i]
    if (q.role === 'user' && a.role === 'assistant' && !a.error && a.content.trim()) {
      pairs.push({ id: i - 1, q: q.content, a: a.content })
    }
  }
  return pairs
}

function pdfChunks(pages) {
  return pages.flatMap(({ page, text }) =>
    splitText(text).map((part, index) => ({ page, index, text: part })),
  )
}

export function createEngine(path, modelFolder) {
  const db = new DatabaseSync(path)
  db.exec(
    'PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS embeddings(scope TEXT,digest TEXT,vec BLOB NOT NULL,PRIMARY KEY(scope,digest)) WITHOUT ROWID',
  )
  const get = db.prepare('SELECT vec FROM embeddings WHERE scope=? AND digest=?')
  const put = db.prepare('INSERT OR REPLACE INTO embeddings VALUES(?,?,?)')
  const remove = db.prepare('DELETE FROM embeddings WHERE scope=?')
  let encoder
  async function encode(texts, query = false) {
    encoder ??= loadEncoder(modelFolder)
    return (await encoder)(texts, query)
  }
  async function index(chunks, scope, signal, progress, label) {
    const missing = []
    for (const item of chunks) {
      item.digest = hash(version + item.text)
      const data = get.get(scope, item.digest)?.vec
      if (data?.byteLength === 384 * 4) item.vector = new Float32Array(data.slice().buffer)
      else missing.push(item)
    }
    // Cache batches as they finish, so cancelling and resuming never requires starting over.
    for (let i = 0; i < missing.length; i += 5) {
      signal.throwIfAborted()
      progress(label + ' 색인 중 · ' + i + ' / ' + missing.length)
      const group = missing.slice(i, i + 5)
      const vectors = await encode(group.map((c) => c.text))
      signal.throwIfAborted()
      db.exec('BEGIN')
      try {
        group.forEach((c, j) => {
          c.vector = vectors[j]
          put.run(scope, c.digest, new Uint8Array(c.vector.buffer))
        })
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    }
  }
  async function run(input, signal = new AbortController().signal, progress = () => {}) {
    const {
      mode,
      pages,
      paper,
      sessionId,
      question,
      quotes = [],
      chatQuotes = [],
      noteQuotes = [],
      history = [],
    } = input
    const auto = mode === 'auto'
    const chunks = auto ? pdfChunks(pages) : []
    if (chunks.length) await index(chunks, namespace('pdf', paper), signal, progress, 'PDF')
    if (input.warm) return
    const pairs = turns(history)
    const recent = pairs.slice(-3)
    const prior = pairs.slice(0, -3)
    const memoryChunks = prior.flatMap((turn) =>
      splitText('Q: ' + turn.q + '\nA: ' + turn.a).map((text, index) => ({ turn, index, text })),
    )
    if (memoryChunks.length)
      await index(memoryChunks, namespace('chat', sessionId), signal, progress, '이전 대화')
    let pdf = mode === 'quotes' ? [] : pages,
      matches = []
    if (chunks.length || memoryChunks.length) {
      signal.throwIfAborted()
      progress('이 PC에서 관련 내용 검색 중')
      const query = [
        question.slice(0, 650),
        ...[...quotes, ...chatQuotes, ...noteQuotes].map((q) => q.text.slice(0, 170)),
        ...noteQuotes.map((q) => q.excerpt?.slice(0, 170) ?? ''),
      ]
        .join(' ')
        .slice(0, 940)
      const [v] = await encode([query], true)
      signal.throwIfAborted()
      if (auto) pdf = bestPages(rank(chunks, query, v))
      const seen = new Set()
      for (const row of rank(memoryChunks, query, v)) {
        if (seen.has(row.turn.id) || (row.bm25 < 0.25 && row.cosine < 0.81)) continue
        matches.push(row)
        seen.add(row.turn.id)
        if (matches.length === 2) break
      }
      matches.sort((a, b) => a.turn.id - b.turn.id)
    }
    // A reader's note is never paper evidence. Only explicitly attached excerpts get PDF citations.
    const excerpts = noteQuotes.flatMap((q, i) => {
      if (!q.excerpt) return []
      const pages = q.endPage && q.endPage !== q.page ? q.page + '–' + q.endPage : q.page
      return ['[p. ' + pages + '] PDF quote for note ' + (i + 1) + ': ' + q.excerpt]
    })
    const noteContext = noteQuotes.map((q, i) => 'Note ' + (i + 1) + ': ' + q.text).join('\n\n')
    const context = [
      ...quotes.map((q) => '[p. ' + q.page + '] Quote: ' + q.text),
      ...excerpts,
      ...pdf.map((p) => '[p. ' + p.page + '] ' + p.text),
    ].join('\n\n')
    const chatContext = chatQuotes
      .map((q) => (q.role === 'assistant' ? 'Assistant' : 'User') + ' quote: ' + q.text)
      .join('\n\n')
    const memory = matches
      .map((m) => (m.index === 0 ? m.text : 'Q: ' + m.turn.q.slice(0, 220) + '\nExcerpt: ' + m.text))
      .join('\n\n')
    const historyOut = recent.flatMap((t) => [
      { role: 'user', content: t.q },
      { role: 'assistant', content: t.a },
    ])
    const sources = {
      mode,
      pages: [...new Set(pdf.map((p) => p.page))],
      passages: pdf.length,
      quotes: quotes.length,
      chatQuotes: chatQuotes.length,
      noteQuotes: noteQuotes.length,
      noteExcerpts: excerpts.length,
      recent: recent.length,
      earlier: matches.map((m) => m.turn.id),
      chars:
        context.length +
        noteContext.length +
        chatContext.length +
        memory.length +
        historyOut.reduce((n, m) => n + m.content.length, 0),
    }
    return { context, chatContext, noteContext, memory, history: historyOut, sources }
  }
  return { run, forget: (id) => remove.run(namespace('chat', id)), close: () => db.close() }
}
