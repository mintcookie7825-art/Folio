import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ask } from '../desktop/api.mjs'
import { readUsage } from '../desktop/usage.mjs'

const openai = { provider: 'openai', model: 'gpt-5.4-mini', base: 'https://api.openai.com/v1' }
const gemini = { provider: 'gemini', model: 'gemini-2.5-flash' }
const compatible = { provider: 'compatible', model: 'local', base: 'http://localhost:8181/v1' }
const payload = { history: [], question: 'test' }
function sse(...events) {
  return new Response(events.map((x) => 'data: ' + JSON.stringify(x) + '\n\n').join('') + 'data: [DONE]\n\n')
}
test('OpenAI Responses uses the actual model and final receipt, with reasoning already in output', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    sse(
      { type: 'response.output_text.delta', delta: 'ok' },
      {
        type: 'response.completed',
        response: {
          model: 'gpt-5.4-mini-2026-03-17',
          usage: {
            input_tokens: 1000,
            output_tokens: 100,
            input_tokens_details: { cached_tokens: 200 },
            output_tokens_details: { reasoning_tokens: 40 },
          },
        },
      },
    ),
  )
  const usage = await ask({ ...openai, model: 'alias' }, payload, undefined, () => {})
  assert.deepEqual(usage, {
    provider: 'openai',
    model: 'gpt-5.4-mini-2026-03-17',
    input: 1000,
    output: 100,
    cached: 200,
    thinking: 40,
    written: 0,
    usd: 0.001065,
  })
})
test('Gemini cumulative snapshots include thoughts and cached input only once', async (t) => {
  const frame = (text, n) => ({
    candidates: [{ content: { parts: [{ text }] } }],
    usageMetadata: {
      promptTokenCount: 1000,
      cachedContentTokenCount: 100,
      candidatesTokenCount: n,
      thoughtsTokenCount: 30,
      totalTokenCount: 1030 + n,
    },
  })
  t.mock.method(globalThis, 'fetch', async () => sse(frame('a', 15), frame('b', 70)))
  let text = ''
  const usage = await ask(gemini, payload, undefined, (s) => {
    text += s
  })
  assert.equal(text, 'ab')
  assert.equal(usage.input, 1000)
  assert.equal(usage.output, 100)
  assert.equal(usage.usd, (900 * 0.3 + 100 * 0.03 + 100 * 2.5) / 1e6)
})
test('Long prompts use tiered rates, missing data and unknown prices stay unknown', () => {
  const large = { usageMetadata: { promptTokenCount: 201000, candidatesTokenCount: 500 } }
  assert.equal(readUsage({ ...gemini, model: 'gemini-2.5-pro' }, large).usd, (201000 * 2.5 + 500 * 15) / 1e6)
  assert.equal(readUsage({ ...gemini, model: 'new' }, large).usd, undefined)
  assert.equal(
    readUsage({ ...compatible, model: openai.model }, { usage: { prompt_tokens: 10, completion_tokens: 12 } })
      .usd,
    undefined,
  )
  assert.equal(readUsage(openai, { usage: { input_tokens: 10 } }).output, undefined)
  assert.equal(readUsage(openai, { usage: { input_tokens: 10 } }).usd, undefined)
  assert.equal(
    readUsage(openai, { usage: { input_tokens: 10, output_tokens: 5 }, service_tier: 'priority' }).usd,
    undefined,
  )
  assert.equal(readUsage(openai, {}), undefined)
})
test('A compatible usage-only chunk and JSON cost reported in USD override estimates including zero', async (t) => {
  const fn = t.mock.method(globalThis, 'fetch', async (_, opts) => {
    assert.equal(JSON.parse(opts.body).stream_options.include_usage, true)
    return sse(
      { choices: [{ delta: { content: 'ok' } }], usage: null },
      { choices: [], usage: { prompt_tokens: 12, completion_tokens: 7, cost_usd: 0.0012 } },
    )
  })
  const receipt = await ask(compatible, payload, undefined, () => {})
  assert.equal(receipt.usd, 0.0012)
  assert.equal(receipt.reported, true)
  fn.mock.mockImplementation(async () =>
    Response.json({
      output: [{ content: [{ text: 'yes' }] }],
      usage: { input_tokens: 12, output_tokens: 7, cost: 0, currency: 'USD' },
    }),
  )
  const free = await ask(openai, payload, undefined, () => {})
  assert.equal(free.usd, 0)
  assert.equal(free.reported, true)
})
test('Only explicit stream option rejections cause a compatible request to retry', async (t) => {
  const requests = []
  const fn = t.mock.method(globalThis, 'fetch', async (_, opts) => {
    const body = JSON.parse(opts.body)
    requests.push(body)
    if (body.stream_options) return new Response('Unsupported stream_options', { status: 400 })
    return sse({ choices: [{ delta: { content: 'ok' } }] })
  })
  const receipt = await ask(compatible, payload, undefined, () => {})
  assert.equal(receipt, undefined)
  assert.equal(requests.length, 2)
  assert.equal(requests[1].stream_options, undefined)
  fn.mock.mockImplementation(async () => new Response('bad model', { status: 400 }))
  await assert.rejects(
    ask(compatible, payload, undefined, () => {}),
    /모델 이름/,
  )
  assert.equal(fn.mock.callCount(), 3)
})
test('OpenAI cache write durations and cached reads are included once, with correct long-context prices', () => {
  const r = readUsage(
    { ...openai, model: 'gpt-6.3-astra' },
    {
      usage: {
        input_tokens: 300000,
        output_tokens: 1000,
        input_tokens_details: {
          cached_tokens: 4000,
          cache_write_tokens: 7000,
          cache_write_tokens_details: { ttl_30m_tokens: 3000, ttl_12h_tokens: 4000 },
        },
      },
    },
  )
  assert.equal(r.input, 300000)
  assert.equal(r.usd, (289000 * 16 + 4000 * 0.8 + 3000 * 20 + 4000 * 40 + 1000 * 60) / 1e6)
  assert.equal(
    readUsage(gemini, {
      usageMetadata: { promptTokenCount: 1100, candidatesTokenCount: 50, serviceTier: 'PRIORITY' },
    }).usd,
    undefined,
  )
})
test('A partial answer retains any usage reported by the server', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    sse({ type: 'response.incomplete', response: { usage: { input_tokens: 45, output_tokens: 8 } } }),
  )
  let partial
  await assert.rejects(
    ask(
      openai,
      payload,
      undefined,
      () => {},
      (u) => {
        partial = u
      },
    ),
    /끝까지/,
  )
  assert.equal(partial.input, 45)
  assert.equal(partial.output, 8)
})
