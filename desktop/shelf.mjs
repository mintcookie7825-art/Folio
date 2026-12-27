import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'

const sample = {
  id: 'sample',
  name: 'Visualizing High-Dimensional Data.pdf',
  size: 0,
  added: 0,
  opened: 0,
  folder: '',
  tags: [],
  star: false,
}
const label = (s) =>
  String(s ?? '')
    .trim()
    .slice(0, 60)
const byPath = (path) => (process.platform === 'win32' ? path.toLowerCase() : path)
const summary = ({ path, ...doc }) => ({ ...doc, location: path ? basename(dirname(path)) : '' })

// Only inspect the header. Paths can disappear or point at a different file between sessions.
async function available(doc) {
  if (doc.id === 'sample') return existsSync(join(import.meta.dirname, '../dist/sample.pdf'))
  if (!doc.path || !isAbsolute(doc.path) || extname(doc.path).toLowerCase() !== '.pdf') return false
  let handle
  try {
    if (!(await stat(doc.path)).isFile()) return false
    handle = await open(doc.path, 'r')
    const bytes = Buffer.alloc(1024)
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)
    return bytes.subarray(0, bytesRead).includes('%PDF-')
  } catch {
    return false
  } finally {
    await handle?.close().catch(() => {})
  }
}

export function createShelf(file, changed) {
  let data = { docs: [sample], folders: [] }
  let recoveryNeeded = false
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      if (Array.isArray(parsed.docs) && Array.isArray(parsed.folders)) data = parsed
      else recoveryNeeded = true
    } catch {
      recoveryNeeded = true
    }
  }
  const history = () =>
    data.docs
      .filter((d) => d.opened > 0 && !d.hiddenFromRecent)
      .sort(
        (a, b) => b.opened - a.opened || Number(b.id === data.lastOpened) - Number(a.id === data.lastOpened),
      )
  // Older libraries only stored per-document timestamps. A cleared last ID deliberately opens Home.
  if (data.lastOpened === undefined) data.lastOpened = history()[0]?.id ?? null
  let current = ''
  let request = 0
  const failed = new Set()
  async function recent() {
    const docs = history().filter((d) => !failed.has(d.id))
    const result = []
    for (let i = 0; i < docs.length && result.length < 20; i += 8) {
      const batch = docs.slice(i, i + 8)
      const valid = await Promise.all(batch.map(available))
      result.push(...batch.filter((_, index) => valid[index]).map(summary))
    }
    return result.slice(0, 20)
  }
  function list() {
    return {
      folders: data.folders,
      current,
      docs: data.docs.map(summary),
    }
  }
  function commit(change) {
    const next = structuredClone(data)
    change(next)
    if (recoveryNeeded) {
      copyFileSync(file, file + '.backup-' + Date.now())
      recoveryNeeded = false
    }
    writeFileSync(file + '.new', JSON.stringify(next))
    renameSync(file + '.new', file)
    data = next
    if (current && !data.docs.some((d) => d.id === current)) current = ''
    changed(list())
  }
  async function add(paths, folder) {
    const files = []
    const seen = new Set()
    for (const path of paths) {
      if (!path || !isAbsolute(path) || extname(path).toLowerCase() !== '.pdf' || seen.has(byPath(path)))
        continue
      const info = await stat(path).catch(() => null)
      if (!info?.isFile()) continue
      seen.add(byPath(path))
      files.push({ path, name: basename(path), size: info.size })
    }
    if (!files.length) throw Error('불러올 수 있는 PDF 파일이 없습니다.')
    const ids = []
    commit((next) => {
      for (const file of files) {
        let doc = next.docs.find((d) => d.path && byPath(d.path) === byPath(file.path))
        if (!doc) {
          doc = { ...file, id: randomUUID(), added: Date.now(), opened: 0, folder: '', star: false, tags: [] }
          next.docs.unshift(doc)
        }
        doc.size = file.size
        if (folder && next.folders.some((f) => f.id === folder)) doc.folder = folder
        ids.push(doc.id)
      }
    })
    return ids
  }
  async function read(id) {
    const token = ++request
    const doc = data.docs.find((d) => d.id === id)
    if (!doc) throw Error('이 문서는 더 이상 보관함에 없습니다.')
    const valid = await available(doc)
    if (token !== request) return null
    if (!valid || !data.docs.some((d) => d.id === id))
      throw Error('PDF를 읽을 수 없습니다. 파일 위치와 형식을 확인해 주세요.')
    current = id
    return { id, name: doc.name, file: id === 'sample' ? './sample.pdf' : pathToFileURL(doc.path).href }
  }
  async function resume() {
    current = ''
    if (!data.lastOpened) return null
    return read(data.lastOpened).catch(() => null)
  }
  function opened(id) {
    if (!id || current !== id) return
    failed.delete(id)
    commit((next) => {
      const doc = next.docs.find((d) => d.id === id)
      doc.opened = Date.now()
      delete doc.hiddenFromRecent
      next.lastOpened = id
    })
  }
  function home(failedId) {
    request++
    if (failedId && current === failedId) failed.add(failedId)
    current = ''
    changed(list())
  }
  function edit({ op, id, value }) {
    const closing = op === 'remove' && id === current
    commit((next) => {
      const folder = next.folders.find((f) => f.id === id)
      if (op === 'create' || op === 'rename') {
        const name = label(value)
        if (!name) throw Error('폴더 이름을 입력하세요.')
        if (next.folders.some((f) => f.id !== id && f.name.toLowerCase() === name.toLowerCase()))
          throw Error('같은 이름의 폴더가 있습니다.')
        if (op === 'create') next.folders.push({ id: randomUUID(), name })
        else if (folder) folder.name = name
        return
      }
      if (op === 'delete-folder' && folder) {
        next.folders = next.folders.filter((f) => f.id !== id)
        for (const d of next.docs) if (d.folder === id) d.folder = ''
        return
      }
      const doc = next.docs.find((d) => d.id === id)
      if (!doc) throw Error('문서를 찾을 수 없습니다.')
      if (op === 'star') doc.star = !doc.star
      if (op === 'move' && (!value || next.folders.some((f) => f.id === value))) doc.folder = value
      if (op === 'tags') doc.tags = [...new Set(value.split(/[,#]/).map(label).filter(Boolean))]
      // Hiding a recent item keeps its reading date and organization in the library.
      if (op === 'remove-recent') doc.hiddenFromRecent = true
      if (op === 'remove') next.docs = next.docs.filter((d) => d.id !== id)
      if ((op === 'remove' || op === 'remove-recent') && next.lastOpened === id) next.lastOpened = null
    })
    return closing
  }
  return { list, add, read, edit, resume, recent, opened, home }
}
