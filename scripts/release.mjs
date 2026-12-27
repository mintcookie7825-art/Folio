import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, basename } from 'node:path'

const repo = 'mintcookie7825-art/Folio'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Expected a stable semantic version')
const tag = 'v' + version
const capture = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim()
const run = (command, ...args) => execFileSync(command, args, { stdio: 'inherit' })
const git = (...args) => capture('git', ...args)
const npm = (script) => run(process.execPath, process.env.npm_execpath, 'run', script)
const commit = git('rev-parse', 'HEAD')
function verify() {
  if (
    git('branch', '--show-current') !== 'main' ||
    git('status', '--porcelain') ||
    git('rev-parse', 'HEAD') !== commit
  )
    throw Error('Commit all changes on main before releasing.')
  if (git('remote', 'get-url', '--push', 'origin') !== 'https://github.com/' + repo + '.git')
    throw Error('Unexpected push target')
  if (capture('gh', 'repo', 'view', repo, '--json', 'visibility', '--jq', '.visibility') !== 'PRIVATE')
    throw Error('Private repository required')
  if (git('ls-remote', '--tags', 'origin', 'refs/tags/' + tag)) throw Error('Tag already exists')
}
verify()
npm('models')
npm('test')
npm('package')
process.env.FOLIO_EXE = resolve('tmp/staged/Folio-win32-x64/Folio.exe')
npm('test:ui')
const installer = 'installers/Folio-Setup-' + version + '.exe'
const sums = 'installers/SHA256SUMS.txt'
const digest = createHash('sha256').update(readFileSync(installer)).digest('hex')
writeFileSync(sums, digest + '  ' + basename(installer) + '\n')
verify()
run('git', 'push', '-u', 'origin', 'main')
run(
  'gh',
  'release',
  'create',
  tag,
  installer,
  sums,
  '--repo',
  repo,
  '--target',
  commit,
  '--title',
  'Folio ' + version,
  '--notes-file',
  'CHANGELOG.md',
)
run('git', 'fetch', 'origin', 'tag', tag)
