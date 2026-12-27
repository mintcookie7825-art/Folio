import { packager } from '@electron/packager'
import { notices } from './notices.mjs'
import { rmSync, readdirSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
const pkg = JSON.parse(readFileSync('package.json'))
mkdirSync('tmp', { recursive: true })
const staging = mkdtempSync('tmp/package-')
for (const which of ['dist', 'desktop']) cpSync(which, staging + '/' + which, { recursive: true })
const { name, productName, version, main, type } = pkg
writeFileSync(staging + '/package.json', JSON.stringify({ name, productName, version, main, type }))
const result = await packager({
  dir: staging,
  name: productName,
  out: 'tmp/staged',
  overwrite: true,
  asar: true,
  prune: false,
  electronVersion: JSON.parse(readFileSync('node_modules/electron/package.json')).version,
  icon: 'public/folio.ico',
  platform: 'win32',
  arch: 'x64',
})
for (const target of result) {
  // Utility processes and native DLLs need real filesystem paths outside app.asar.
  const local = target + '/resources/local-rag/'
  for (const locale of readdirSync(target + '/locales')) {
    if (locale.endsWith('.pak') && !['en-US.pak', 'ko.pak'].includes(locale))
      rmSync(target + '/locales/' + locale)
  }
  cpSync('rag', local + 'rag', { recursive: true })
  const bin = 'node_modules/onnxruntime-node/bin/napi-v6/win32/x64/'
  for (const name of ['onnxruntime_binding.node', 'onnxruntime.dll']) cpSync(bin + name, local + bin + name)
  for (const name of ['onnxruntime-node', 'onnxruntime-common', '@huggingface/tokenizers']) {
    for (const item of ['package.json', 'dist']) {
      const path = 'node_modules/' + name + '/' + item
      cpSync(path, local + path, { recursive: true })
    }
  }
  notices(target)
  cpSync('README.md', target + '/README.md')
}
rmSync(staging, { recursive: true, force: true })
console.log(result)
