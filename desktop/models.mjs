import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { join, basename } from 'node:path'
const revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78'
const files = {
  'onnx/model_quantized.onnx': 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193',
  'tokenizer.json': '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
  'tokenizer_config.json': 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
}

async function valid(path, hash) {
  try {
    const digest = createHash('sha256')
    for await (const data of createReadStream(path)) digest.update(data)
    return digest.digest('hex') === hash
  } catch (e) {
    if (e.code === 'ENOENT') return false
    throw e
  }
}
export async function ensureModels(folder, { download = true, signal, progress = () => {} } = {}) {
  if (download) await mkdir(folder, { recursive: true })
  for (const [file, hash] of Object.entries(files)) {
    signal?.throwIfAborted()
    const target = join(folder, basename(file))
    if (await valid(target, hash)) continue
    if (!download) return false
    progress('로컬 검색 모델 다운로드 중 · ' + basename(file))
    const temp = target + '.' + randomUUID() + '.part'
    try {
      const response = await fetch(
        'https://huggingface.co/Xenova/multilingual-e5-small/resolve/' + revision + '/' + file,
        { signal: AbortSignal.any([AbortSignal.timeout(600000), ...(signal ? [signal] : [])]) },
      )
      if (!response.ok || !response.body) throw Error('Model HTTP ' + response.status)
      await pipeline(response.body, createWriteStream(temp, { flags: 'wx' }), { signal })
      if (!(await valid(temp, hash))) throw Error('Model hash mismatch')
      signal?.throwIfAborted()
      await rename(temp, target)
    } finally {
      await rm(temp, { force: true })
    }
  }
  return true
}
