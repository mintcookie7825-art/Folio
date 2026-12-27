import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createShelf } from '../desktop/shelf.mjs'

test('removing a recent item preserves its library record and only affects resume for the last item', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-recent-'))
  const create = () => createShelf(join(dir, 'library.json'), () => {})
  const shelf = create()
  const files = ['first.pdf', 'second.pdf'].map((name) => join(dir, name))
  const pdf = readFileSync('public/sample.pdf')
  for (const path of files) writeFileSync(path, pdf)
  shelf.edit({ op: 'create', value: '연구' })
  const [a, b] = await shelf.add(files, shelf.list().folders[0].id)
  shelf.edit({ op: 'star', id: a })
  shelf.edit({ op: 'tags', id: a, value: '초안, PCA' })
  for (const id of [a, b]) {
    await shelf.read(id)
    shelf.opened(id)
  }
  shelf.home()
  const doc = shelf.list().docs.find((d) => d.id === a)
  shelf.edit({ op: 'remove-recent', id: a })
  const again = create()
  assert.equal((await again.resume()).id, b)
  assert.deepEqual(
    (await again.recent()).map((d) => d.id),
    [b],
  )
  assert.deepEqual(readFileSync(files[0]), pdf)
  again.home()
  again.edit({ op: 'remove-recent', id: b })
  const empty = create()
  assert.equal(await empty.resume(), null)
  assert.deepEqual(await empty.recent(), [])
  const saved = empty.list().docs.find((d) => d.id === a)
  for (const key of Object.keys(doc)) assert.deepEqual(saved[key], doc[key])
  await empty.read(a)
  assert.deepEqual(await empty.recent(), [])
  empty.opened(a)
  assert.deepEqual(
    (await create().recent()).map((d) => d.id),
    [a],
  )
})

test('legacy reading history resumes the last viewed file and never automatically picks a replacement after removal', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-legacy-shelf-'))
  const file = join(dir, 'library.json')
  const pdf = readFileSync('public/sample.pdf')
  const docs = [100, 500, 0].map((opened, i) => {
    const path = join(dir, i + '.pdf')
    writeFileSync(path, pdf)
    return {
      path,
      id: String(i),
      name: i + '.pdf',
      opened,
      added: 1000 + i,
      folder: '',
      tags: [],
      star: false,
    }
  })
  writeFileSync(file, JSON.stringify({ docs, folders: [] }))
  const start = () => createShelf(file, () => {})
  const shelf = start()
  assert.equal((await shelf.resume()).id, '1')
  assert.deepEqual(
    (await shelf.recent()).map((d) => d.id),
    ['1', '0'],
  )
  assert.equal(shelf.edit({ op: 'remove', id: '1' }), true)
  assert.equal(shelf.list().current, '')
  assert.deepEqual(readFileSync(docs[1].path), pdf)
  const again = start()
  assert.equal(await again.resume(), null)
  assert.deepEqual(
    (await again.recent()).map((d) => d.id),
    ['0'],
  )
})

test('canceled or failed loads do not replace the last successfully opened PDF', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-viewed-'))
  const file = join(dir, 'library.json')
  const paths = ['a.pdf', 'b.pdf'].map((name) => join(dir, name))
  for (const path of paths) writeFileSync(path, readFileSync('public/sample.pdf'))
  const start = () => createShelf(file, () => {})
  const shelf = start()
  const [first, next] = await shelf.add(paths)
  await shelf.read(first)
  shelf.opened(first)
  await shelf.read(next)
  shelf.home()
  shelf.opened(next)
  assert.equal((await start().resume()).id, first)
  assert.deepEqual(
    (await shelf.recent()).map((d) => d.id),
    [first],
  )
  await shelf.read(next)
  shelf.home(next)
  assert.equal((await start().resume()).id, first)
  await shelf.read(next)
  shelf.opened(next)
  assert.equal((await start().resume()).id, next)
  assert.deepEqual(
    (await shelf.recent()).map((d) => d.id),
    [next, first],
  )
})
