import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function notices(target) {
  const { packages } = JSON.parse(readFileSync('package-lock.json'))
  const licenses = [
    'Multilingual E5 Small (intfloat, ONNX conversion by Xenova)\nhttps://huggingface.co/Xenova/multilingual-e5-small\n' +
      readFileSync('models/e5/LICENSE', 'utf8'),
    'Microsoft ONNX Runtime\n' + readFileSync('rag/ONNXRUNTIME-LICENSE.txt', 'utf8'),
  ]
  for (const [folder, meta] of Object.entries(packages)) {
    if (!folder || meta.dev || !existsSync(folder)) continue
    const names = readdirSync(folder).filter((n) => /^(license|licence|notice|ofl)(\..*)?$/i.test(n))
    if (!names.length) continue
    const name = folder.split('node_modules/').at(-1)
    licenses.push(
      name + ' ' + meta.version + '\n\n' + names.map((n) => readFileSync(join(folder, n), 'utf8')).join('\n'),
    )
  }
  writeFileSync(join(target, 'THIRD-PARTY-NOTICES.txt'), licenses.join('\n\n========================\n\n'))
}
