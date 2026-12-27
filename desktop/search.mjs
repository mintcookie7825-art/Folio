import { ensureModels } from './models.mjs'
import { app, utilityProcess } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'

export function createSearch() {
  const root = app.isPackaged ? join(process.resourcesPath, 'local-rag') : join(import.meta.dirname, '..')
  const database = join(app.getPath('userData'), 'retrieval.sqlite')
  const models = join(app.isPackaged ? app.getPath('userData') : root, 'models', 'e5')
  let ready = false
  async function checkModels(download, signal, progress) {
    if (ready) return true
    try {
      const ok = await ensureModels(models, { download, signal, progress })
      if (ok) ready = true
      return ok
    } catch {
      signal.throwIfAborted()
      throw Error(
        '로컬 검색 모델을 준비하지 못했습니다. 인터넷 연결과 저장 공간을 확인한 후 다시 시도하세요.',
      )
    }
  }
  const jobs = new Map()
  let child,
    sequence = 0,
    warmup
  const fail = () => Error('로컬 검색을 실행하지 못했습니다. 앱의 검색 모델 파일과 저장 공간을 확인하세요.')
  function connect() {
    if (child) return child
    const instance = utilityProcess.fork(join(root, 'rag', 'worker.mjs'), [], {
      serviceName: 'Folio 로컬 검색',
    })
    child = instance
    instance.on('message', ({ id, progress, error, result }) => {
      const job = jobs.get(id)
      if (!job) return
      if (progress) return job.progress?.(progress)
      job.finish(error ? fail() : null, result)
    })
    instance.once('exit', () => {
      if (child !== instance) return
      child = undefined
      for (const job of jobs.values()) job.finish(fail())
    })
    return instance
  }
  function request(op, input, signal, progress) {
    return new Promise((resolve, reject) => {
      signal?.throwIfAborted()
      const proc = connect()
      const id = ++sequence
      const finish = (error, value) => {
        signal?.removeEventListener('abort', cancel)
        jobs.delete(id)
        if (error) reject(error)
        else resolve(value)
      }
      function cancel() {
        proc.postMessage({ id, op: 'cancel' })
        finish(signal.reason)
      }
      signal?.addEventListener('abort', cancel, { once: true })
      jobs.set(id, { finish, progress })
      try {
        proc.postMessage({ op, id, input, models, database })
      } catch (e) {
        finish(fail())
      }
    })
  }
  return {
    warm(input) {
      warmup?.abort()
      if (!input) return
      warmup = new AbortController()
      const { signal } = warmup
      checkModels(false, signal)
        .then((ok) => ok && request('index', { ...input, warm: true }, signal))
        .catch(() => {})
    },
    async prepare(input, signal, progress) {
      warmup?.abort()
      if ((input.mode === 'auto' && input.pages?.some((p) => p.text.trim())) || input.history?.length >= 8) {
        progress('로컬 검색 모델 확인 중')
        await checkModels(true, signal, progress)
      }
      return request('search', input, signal, progress)
    },
    forget(sessionId) {
      if (child || existsSync(database)) return request('forget', { sessionId })
    },
    shutdown() {
      warmup?.abort()
      child?.kill()
    },
  }
}
