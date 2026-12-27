import { createEngine } from './engine.mjs'

// This utility process has no API credentials and never calls an external service.
const port = process.parentPort
let engine
let tail = Promise.resolve()
const pending = new Map()
port.on('message', ({ data }) => {
  const { id, op, input } = data
  if (op === 'cancel') {
    pending.get(id)?.abort()
    return
  }
  const controller = new AbortController()
  pending.set(id, controller)
  tail = tail.then(async () => {
    try {
      controller.signal.throwIfAborted()
      engine ??= createEngine(data.database, data.models)
      if (op === 'forget') {
        engine.forget(input.sessionId)
        port.postMessage({ id, done: true })
        return
      }
      const result = await engine.run(input, controller.signal, (progress) =>
        port.postMessage({ id, progress }),
      )
      port.postMessage({ id, done: true, result })
    } catch (error) {
      if (!controller.signal.aborted) console.error('Local retrieval:', error.message)
      port.postMessage({ id, done: true, error: true })
    } finally {
      pending.delete(id)
    }
  })
})
