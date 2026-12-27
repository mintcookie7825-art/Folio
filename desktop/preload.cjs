const { contextBridge, ipcRenderer, webUtils } = require('electron')

function subscribe(channel, callback) {
  const listener = (_, data) => callback(data)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.off(channel, listener)
}

contextBridge.exposeInMainWorld('folio', {
  copyText: (text) => ipcRenderer.invoke('copy-text', text).catch(() => false),
  appearance: (dark, chat) => ipcRenderer.send('appearance', dark, chat),
  showShelf: () => ipcRenderer.send('show-shelf'),
  catalog: () => ipcRenderer.invoke('shelf', 'list'),
  recentPapers: () => ipcRenderer.invoke('shelf', 'recent'),
  resumePaper: () => ipcRenderer.invoke('shelf', 'resume'),
  paperLoaded: (id) => ipcRenderer.invoke('shelf', 'loaded', id),
  leavePaper: (failedId) => ipcRenderer.invoke('shelf', 'home', failedId),
  editShelf: (change) => ipcRenderer.invoke('shelf', 'edit', change),
  openPaper: (id) => ipcRenderer.invoke('shelf', 'open', id),
  addFiles: (files, folder, open) => {
    const paths = files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)
    return paths.length
      ? ipcRenderer.invoke('shelf', 'add', paths, folder, open)
      : { error: '파일 위치를 확인할 수 없습니다.' }
  },
  onPaper: (callback) => subscribe('paper', callback),
  onCatalog: (callback) => subscribe('catalog', callback),
  settings: () => ipcRenderer.invoke('settings'),
  models: (provider) => ipcRenderer.invoke('models', provider),
  save: (form) => ipcRenderer.invoke('save', form),
  clear: (provider) => ipcRenderer.invoke('clear', provider),
  cancel: () => ipcRenderer.send('cancel'),
  indexPaper: (input) => ipcRenderer.send('index-paper', input),
  forgetChat: (id) => ipcRenderer.invoke('forget-chat', id),
  send: async (payload, callback, onProgress) => {
    const requestId = crypto.randomUUID()
    const listener = (_, id, delta) => {
      if (id === requestId) callback(delta)
    }
    ipcRenderer.on('delta', listener)
    const progress = (_, id, text) => {
      if (id === requestId) onProgress?.(text)
    }
    ipcRenderer.on('retrieval', progress)
    try {
      return await ipcRenderer.invoke('send', requestId, payload)
    } finally {
      ipcRenderer.off('delta', listener)
      ipcRenderer.off('retrieval', progress)
    }
  },
})
