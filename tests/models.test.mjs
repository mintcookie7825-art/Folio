import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ensureModels } from '../desktop/models.mjs'

test('model cache checks all hashes, reuses valid files and rejects incomplete downloads', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-e5-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls++
    return new Response(readFileSync(join('models/e5', new URL(url).pathname.split('/').at(-1))))
  })
  assert.equal(await ensureModels(dir, { download: false }), false)
  assert.equal(await ensureModels(dir), true)
  assert.equal(await ensureModels(dir), true)
  assert.equal(calls, 3)
  const file = join(dir, 'tokenizer_config.json')
  writeFileSync(file, 'bad')
  globalThis.fetch.mock.mockImplementationOnce(async () => new Response('short'))
  await assert.rejects(ensureModels(dir), /hash mismatch/)
  assert.equal(readdirSync(dir).length, 3)
  assert.equal(readFileSync(file, 'utf8'), 'bad')
  assert.equal(await ensureModels(dir), true)
  assert.equal(calls, 4)
})
