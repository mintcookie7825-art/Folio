import { app, BrowserWindow, clipboard, ipcMain, safeStorage, session } from 'electron'
import { readFileSync, writeFileSync, rmSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { ask, profileFor, sessionConfig, defaults, listModels } from './api.mjs'
import { createShelf } from './shelf.mjs'
import { createSearch } from './search.mjs'

app.setName('Folio')
if (!app.isPackaged)
  app.setPath('userData', process.env.FOLIO_TEST_DIR || join(app.getPath('appData'), 'Folio-Dev'))
app.whenReady().then(start)

async function start() {
  const search = createSearch()
  const file = join(app.getPath('userData'), 'connection.bin')
  let connections = { lastProvider: defaults.provider, profiles: {} }
  let current
  let configError = ''
  try {
    const saved = JSON.parse(safeStorage.decryptString(readFileSync(file)))
    // Read both legacy formats without using a previous global model for any chat.
    const oldProfiles = saved.profiles ?? { [saved.provider]: saved }
    connections = {
      lastProvider: saved.lastProvider ?? saved.active ?? saved.provider,
      profiles: Object.fromEntries(
        Object.entries(oldProfiles).map(([provider, { base, key }]) => [provider, { provider, base, key }]),
      ),
    }
  } catch (e) {
    if (e.code !== 'ENOENT') configError = '저장된 설정을 읽을 수 없습니다. API를 다시 설정해 주세요.'
  }

  const settings = () => {
    const profiles = Object.fromEntries(
      Object.entries(connections.profiles).map(([name, item]) => [
        name,
        { base: item.base, hasKey: !!item.key },
      ]),
    )
    const lastProvider = Object.hasOwn(profiles, connections.lastProvider)
      ? connections.lastProvider
      : (Object.keys(profiles)[0] ?? defaults.provider)
    return { lastProvider, profiles, error: configError }
  }
  function persist(next) {
    if (!Object.keys(next.profiles).length) {
      rmSync(file, { force: true })
    } else {
      if (!safeStorage.isEncryptionAvailable()) throw Error('이 PC에서는 설정을 암호화할 수 없습니다.')
      writeFileSync(file + '.new', safeStorage.encryptString(JSON.stringify(next)))
      renameSync(file + '.new', file)
    }
    connections = next
    configError = ''
    return settings()
  }
  ipcMain.handle('settings', settings)
  let lookup
  ipcMain.handle('models', async (_, provider) => {
    lookup?.abort()
    lookup = new AbortController()
    try {
      const signal = AbortSignal.any([lookup.signal, AbortSignal.timeout(15000)])
      return { models: await listModels(provider, '', connections.profiles[provider], signal) }
    } catch (e) {
      return {
        error:
          e.name === 'Error'
            ? e.message
            : '모델 목록을 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도하세요.',
      }
    }
  })
  ipcMain.handle('save', (_, form) => {
    try {
      const next = profileFor(form, connections.profiles[form.provider])
      return persist({
        lastProvider: next.provider,
        profiles: { ...connections.profiles, [next.provider]: next },
      })
    } catch (e) {
      return { error: e.code ? '설정을 저장할 수 없습니다.' : e.message }
    }
  })
  ipcMain.handle('clear', (_, provider) => {
    const profiles = { ...connections.profiles }
    delete profiles[provider]
    try {
      return persist({ lastProvider: connections.lastProvider, profiles })
    } catch {
      return { error: '선택한 연결을 삭제하지 못했습니다.' }
    }
  })
  ipcMain.on('index-paper', (_, input) => {
    if (!current) search.warm(input)
  })
  ipcMain.handle('forget-chat', (_, id) => search.forget(id))
  ipcMain.handle('send', async (event, requestId, payload) => {
    if (current) return { answer: '', error: '이전 답변이 끝난 후 다시 시도해 주세요.' }
    current = new AbortController()
    // The invoke reply can reach the renderer before the last streaming event.
    let answer = ''
    let timeout, sources, usage
    try {
      const { selection, ...input } = payload
      const config = sessionConfig(connections.profiles, selection)
      const status = (text) => {
        if (!event.sender.isDestroyed()) event.sender.send('retrieval', requestId, text)
      }
      status('로컬 검색 준비 중')
      const prepared = await search.prepare(input, current.signal, status)
      current.signal.throwIfAborted()
      sources = prepared.sources
      status('답변을 준비하고 있어요')
      timeout = AbortSignal.timeout(180000)
      usage = { provider: config.provider, model: config.model }
      await ask(
        config,
        { ...prepared, question: input.question },
        AbortSignal.any([current.signal, timeout]),
        (delta) => {
          answer += delta
          if (!event.sender.isDestroyed()) event.sender.send('delta', requestId, delta)
        },
        (value) => {
          usage = value
        },
      )
      return { answer, sources, usage }
    } catch (e) {
      if (current.signal.aborted) return { answer, usage, error: '답변 생성을 중단했습니다.' }
      if (timeout?.aborted) return { answer, usage, error: '응답 시간이 초과되었습니다.' }
      if (e instanceof TypeError || e instanceof SyntaxError)
        return {
          answer,
          usage,
          error: 'API 서버에 연결할 수 없거나 응답을 읽을 수 없습니다. 주소와 네트워크를 확인해 주세요.',
        }
      return { answer, usage, error: e.message }
    } finally {
      current = null
    }
  })
  ipcMain.on('cancel', () => current?.abort())
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  function createWindow(library = false) {
    const win = new BrowserWindow({
      width: library ? 1100 : 1400,
      height: library ? 750 : 940,
      minWidth: library ? 790 : 830,
      minHeight: 610,
      show: false,
      icon: join(import.meta.dirname, '../dist/folio.png'),
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#ffffff', symbolColor: '#424454', height: library ? 57 : 51 },
      webPreferences: {
        preload: join(import.meta.dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    win.removeMenu()
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    win.once('ready-to-show', () => win.show())
    return win
  }
  const win = createWindow()
  ipcMain.handle('copy-text', async (event, text) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) return false
    if (typeof text !== 'string' || !text.length) return false
    try {
      await clipboard.writeText(text)
      return true
    } catch {
      return false
    }
  })
  let library
  const shelf = createShelf(join(app.getPath('userData'), 'library.json'), (items) => {
    for (const w of [win, library]) if (w && !w.isDestroyed()) w.webContents.send('catalog', items)
  })
  const html = join(import.meta.dirname, '../dist/index.html')
  ipcMain.on('appearance', (e, dark, chat) => {
    const target = BrowserWindow.fromWebContents(e.sender)
    const shelfWindow = target === library
    target?.setTitleBarOverlay({
      color: dark ? '#211f1f' : '#ffffff',
      symbolColor: dark ? '#e5e3e3' : '#505050',
      height: shelfWindow ? 57 : chat ? 42 : 51,
    })
  })
  ipcMain.on('show-shelf', () => {
    if (library && !library.isDestroyed()) {
      if (library.isMinimized()) library.restore()
      library.show()
      library.focus()
      return
    }
    library = createWindow(true)
    library.on('closed', () => {
      library = undefined
    })
    library.loadFile(html, { hash: 'shelf' })
  })
  ipcMain.handle('shelf', async (event, action, ...args) => {
    try {
      if (action === 'list') return shelf.list()
      if (action === 'recent') return await shelf.recent()
      if (action === 'resume') return await shelf.resume()
      if (action === 'loaded') shelf.opened(args[0])
      if (action === 'home') shelf.home(args[0])
      if (action === 'edit' && shelf.edit(args[0])) win.webContents.send('paper', null)
      if (action === 'add') {
        const ids = await shelf.add(args[0], args[1])
        if (!args[2]) return { count: ids.length }
        action = 'open'
        args = [ids[0]]
      }
      if (action === 'open') {
        const doc = await shelf.read(args[0])
        if (!doc) return {}
        win.webContents.send('paper', doc)
        if (event.sender !== win.webContents) {
          if (win.isMinimized()) win.restore()
          win.show()
          win.focus()
        }
      }
      return {}
    } catch (err) {
      return { error: err.code ? 'PDF 보관함을 읽거나 저장할 수 없습니다.' : err.message }
    }
  })
  win.on('closed', () => {
    current?.abort()
    search.shutdown()
    app.quit()
  })
  await win.loadFile(html)
}
