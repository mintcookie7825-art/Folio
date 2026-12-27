import test from 'node:test'
import assert from 'node:assert/strict'
import { ask, configFor, defaults, listModels, profileFor, sessionConfig } from '../desktop/api.mjs'

test('credentials never store a chat model and each request resolves only the selected saved profile', () => {
  const openai = profileFor({ provider: 'openai', key: 'test-openai', model: 'ignored' })
  const gemini = profileFor({ provider: 'gemini', key: 'test-gemini' })
  const profiles = { openai, gemini }
  assert.equal(Object.hasOwn(openai, 'model'), false)
  assert.throws(() => sessionConfig(profiles, undefined), /선택/)
  assert.throws(
    () => sessionConfig(profiles, { provider: 'openai', base: 'https://example.org', model: 'x' }),
    /주소/,
  )
  assert.throws(() => sessionConfig(profiles, { provider: 'openai', base: openai.base }), /모델/)
  assert.throws(() => sessionConfig(profiles, { ...gemini, model: 'bad/model' }), /모델/)
  assert.deepEqual(sessionConfig(profiles, { ...openai, key: 'forged', model: 'model1' }), {
    ...openai,
    model: 'model1',
  })
  assert.deepEqual(sessionConfig(profiles, { ...gemini, model: 'model2' }), { ...gemini, model: 'model2' })
  assert.equal(Object.hasOwn(gemini, 'model'), false)
})

test('Gemini lists text models across pages, hiding non-chat models and duplicates', async (t) => {
  const build = (name, methods = ['generateContent']) => ({
    name: 'models/' + name,
    supportedGenerationMethods: methods,
  })
  let count = 0
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const dest = new URL(url)
    assert.equal(dest.origin + dest.pathname, 'https://generativelanguage.googleapis.com/v1beta/models')
    assert.equal(opts.headers['x-goog-api-key'], 'test-key')
    assert.equal(opts.redirect, 'error')
    assert.equal(dest.searchParams.has('key'), false)
    if (count++ === 0)
      return Response.json({
        models: [
          build('gemini-beta'),
          build('gemini-image'),
          build('gemini-tts'),
          build('other', ['embedContent']),
        ],
        nextPageToken: 'next+1',
      })
    assert.equal(dest.searchParams.get('pageToken'), 'next+1')
    return Response.json({ models: [build('gemini-alpha'), build('gemini-beta')] })
  })
  assert.deepEqual(await listModels('gemini', 'test-key'), ['gemini-alpha', 'gemini-beta'])
  assert.equal(count, 2)
})
test('OpenAI model discovery uses stored keys for the correct provider and sends no chat payload', async (t) => {
  const saved = { ...defaults, key: 'stored' }
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.openai.com/v1/models')
    assert.equal(opts.headers.Authorization, 'Bearer stored')
    assert.equal(opts.body, undefined)
    return Response.json({
      data: [
        'gpt-5-mini',
        'gpt-4o',
        'gpt-realtime',
        'whisper-1',
        'tts-1',
        'gpt-image-1',
        'text-embedding-3-small',
        'omni-moderation-latest',
      ].map((id) => ({ id })),
    })
  })
  assert.deepEqual(await listModels('openai', '', saved), ['gpt-4o', 'gpt-5-mini'])
  await assert.rejects(listModels('gemini', '', saved), /키/)
  await assert.rejects(listModels('compatible', '', saved), /지원/)
})

test('keeps stored keys scoped to their provider and exact endpoint', () => {
  const saved = profileFor({ ...defaults, key: 'test-secret' })
  assert.equal(configFor({ ...defaults, model: 'other' }, saved).key, 'test-secret')
  const other = { provider: 'compatible', base: 'https://example.org/v1', model: 'model' }
  assert.throws(() => configFor(other, saved), /키/)
  assert.throws(() => configFor({ ...other, base: 'http://example.org/v1', key: 'some' }), /HTTPS/)
  assert.throws(() => configFor({ ...other, base: 'https://example.org/v1?token=x', key: 'some' }), /쿼리/)
  assert.equal(configFor({ ...other, base: 'http://localhost:11434/v1/chat/completions/' }, saved).key, '')
})
test('OpenAI Responses request parses UTF-8 split over the network', async (t) => {
  let result = ''
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(opts.headers.Authorization, 'Bearer abc')
    const body = JSON.parse(opts.body)
    assert.equal(body.store, false)
    assert.equal(body.input.length, 2)
    assert.equal(body.input[1].role, 'user')
    assert.match(body.input[1].content, /p. 3/)
    const data = new TextEncoder().encode(
      'event: response.output_text.delta\r\ndata: {"type":"response.output_text.delta","delta":"안녕"}\r\n\r\ndata: {"type":"response.output_text.delta","delta":"하세요."}\n\ndata: {"type":"response.completed"}\n',
    )
    return new Response(
      new ReadableStream({
        start(ctrl) {
          for (const byte of data) ctrl.enqueue(Uint8Array.of(byte))
          ctrl.close()
        },
      }),
    )
  })
  await ask(
    { ...defaults, key: 'abc', model: 'gpt-example' },
    { question: '질문', context: '[p. 3] 인용문', history: [{ role: 'assistant', content: '이전 답변' }] },
    new AbortController().signal,
    (d) => (result += d),
  )
  assert.equal(result, '안녕하세요.')
})
test('authentication errors do not expose provider response bodies', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('private', { status: 401 }))
  await assert.rejects(
    ask(
      { ...defaults, model: 'gpt-example' },
      { question: 'Q', history: [] },
      new AbortController().signal,
      () => {},
    ),
    /API 키/,
  )
})

test('Gemini keys stay on Google and responses preserve full quoted text and visible parts only', async (t) => {
  const form = { provider: 'gemini', base: 'https://example.org', model: 'models/gemini-3.1-flash-lite' }
  assert.throws(() => configFor(form, { ...defaults, key: 'other-secret' }), /키/)
  assert.throws(() => configFor({ ...form, model: 'some/model', key: 'dummy' }), /모델/)
  const cfg = configFor({ ...form, key: 'dummy' })
  assert.equal(cfg.base, 'https://generativelanguage.googleapis.com/v1beta')
  assert.equal(configFor(form, cfg).key, 'dummy')
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(
      url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:streamGenerateContent?alt=sse',
    )
    assert.equal(opts.headers['x-goog-api-key'], 'dummy')
    assert.equal(opts.headers.Authorization, undefined)
    assert.equal(opts.redirect, 'error')
    const body = JSON.parse(opts.body)
    assert.match(body.systemInstruction.parts[0].text, /Korean/)
    assert.deepEqual(
      body.contents.map((m) => m.role),
      ['user', 'model', 'user'],
    )
    assert.equal(body.contents[1].parts[0].text, '이전 답변')
    assert.match(body.contents[2].parts[0].text, /인용문의 마지막 문장/)
    assert.match(body.contents[2].parts[0].text, /왜 그런가요/)
    const frames = [
      { candidates: [{ content: { parts: [{ thought: true, text: 'hidden' }, { text: '첫 부분' }] } }] },
      { candidates: [{ content: { parts: [{ text: '과 ' }, { text: '끝.' }] }, finishReason: 'STOP' }] },
      { usageMetadata: { totalTokenCount: 10 } },
    ]
    return new Response(frames.map((data) => 'data: ' + JSON.stringify(data) + '\r\n\r\n').join(''), {
      headers: { 'Content-Type': 'text/event-stream' },
    })
  })
  let result = ''
  await ask(
    cfg,
    {
      question: '왜 그런가요?',
      context: '[p. 3] Quote: 문장 중간 ... 인용문의 마지막 문장',
      history: [
        { role: 'user', content: '질문' },
        { role: 'assistant', content: '이전 답변' },
      ],
    },
    new AbortController().signal,
    (part) => (result += part),
  )
  assert.equal(result, '첫 부분과 끝.')
})
test('Gemini rejects invalid credentials without exposing the server error', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json(
      { error: { details: [{ reason: 'API_KEY_INVALID' }], message: 'private' } },
      { status: 400 },
    ),
  )
  await assert.rejects(
    ask(
      configFor({ provider: 'gemini', model: 'gemini-test', key: 'dummy' }),
      { question: 'Q', history: [] },
      new AbortController().signal,
      () => {},
    ),
    /Gemini API 키가 유효하지 않습니다/,
  )
})
