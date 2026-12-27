import { test, expect } from '@playwright/test'
import { _electron as electron } from 'playwright'
import { createServer } from 'node:http'
import { cpSync, mkdtempSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

test('Home starts empty and permanently forgets an example removed from the library', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-sample-removal-'))
  const first = await launch(dir, false)
  try {
    const { app, page } = first
    await expect(page.locator('.home-empty')).toContainText('최근에 열어본 PDF가 없습니다.')
    await page.keyboard.press('Alt+Shift')
    await expect(page.locator('.home')).toBeVisible()
    const windowReady = app.waitForEvent('window')
    await page.locator('.shelf-button').click()
    const shelf = await windowReady
    const example = shelf.locator('.paper-row').filter({ hasText: 'Visualizing High-Dimensional Data' })
    await example.locator('.open-doc').click()
    await expect(page.locator('.reader')).toBeVisible()
    await expect(example).toContainText('읽는 중')
    await shelf.bringToFront()
    await example.getByTitle('보관함에서 제거').click()
    await shelf.getByRole('button', { name: '확인', exact: true }).click()
    await expect(example).toHaveCount(0)
    await expect(page.locator('.home-empty')).toContainText('최근에 열어본 PDF가 없습니다.')
  } finally {
    await first.app.close()
  }
  const again = await launch(dir, false)
  try {
    await expect(again.page.locator('.home')).toBeVisible()
    expect(await again.page.evaluate(() => window.folio.catalog())).toMatchObject({ docs: [], current: '' })
    expect(await again.page.evaluate(() => window.folio.openPaper('sample'))).toHaveProperty('error')
  } finally {
    await again.app.close()
  }
})

test('last read PDF and page reopen, missing files fall back to valid recent documents', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-home-'))
  const file = (name) => join(dir, name + '.pdf')
  for (const name of ['먼저 읽은 파일', '참고 문헌', '열지 않은 파일', '마지막 문서'])
    writeFileSync(file(name), readFileSync(resolve('public/sample.pdf')))
  const first = await launch(dir, false)
  try {
    const page = first.page
    const picker = page.locator('input[type=file]')
    for (const name of ['먼저 읽은 파일', '참고 문헌', '마지막 문서']) {
      await picker.setInputFiles(name === '마지막 문서' ? [file(name), file('열지 않은 파일')] : file(name))
      await expect(page.locator('.file')).toHaveText(name + '.pdf')
      await expect(page.locator('.reader')).toBeVisible()
    }
    await page.getByLabel('3페이지로 이동', { exact: true }).click()
    await expect(page.getByLabel('페이지 번호')).toHaveValue('3')
    await page.locator('.brand').click()
    await expect(page.locator('.home-paper strong')).toHaveText([
      '마지막 문서.pdf',
      '참고 문헌.pdf',
      '먼저 읽은 파일.pdf',
    ])
    await page.locator('.home-paper').first().click()
    await expect(page.getByLabel('페이지 번호')).toHaveValue('3')
  } finally {
    await first.app.close()
  }
  const second = await launch(dir, false)
  try {
    await expect(second.page.locator('.file')).toHaveText('마지막 문서.pdf')
    await expect(second.page.getByLabel('페이지 번호')).toHaveValue('3')
  } finally {
    await second.app.close()
  }
  renameSync(file('마지막 문서'), file('이동됨'))
  const third = await launch(dir, false)
  try {
    const { page } = third
    await expect(page.locator('.home-paper strong')).toHaveText(['참고 문헌.pdf', '먼저 읽은 파일.pdf'])
    writeFileSync(file('참고 문헌'), 'invalid PDF')
    await page.getByTitle('최근 문서 새로고침').click()
    await expect(page.locator('.home-paper strong')).toHaveText(['먼저 읽은 파일.pdf'])
    await page.locator('.home-paper').click()
    await expect(page.locator('.file')).toHaveText('먼저 읽은 파일.pdf')
    await expect(page.locator('.reader')).toBeVisible()
    await page.locator('.file').click()
    await expect(page.locator('.recent .active')).toContainText('먼저 읽은 파일')
    await expect(page.locator('.recent')).not.toContainText('이동됨')
    await expect(page.locator('.recent')).not.toContainText('마지막 문서')
    await expect(page.locator('.recent')).not.toContainText('참고 문헌')
    await expect(page.locator('.recent')).not.toContainText('열지 않은 파일')
  } finally {
    await third.app.close()
  }
})

test('removing from recent leaves the PDF in the library and reopening it restores the row', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-remove-recent-'))
  const pdf = join(dir, '나중에 읽을 논문.pdf')
  writeFileSync(pdf, readFileSync(resolve('public/sample.pdf')))
  const first = await launch(dir, false)
  try {
    const { page } = first
    await page.locator('input[type=file]').setInputFiles(pdf)
    await expect(page.locator('.reader')).toBeVisible()
    await page.locator('.brand').click()
    await expect(page.locator('.home-paper')).toContainText('나중에 읽을 논문.pdf')
    await page.getByTitle('최근 목록에서만 제거', { exact: true }).click()
    await expect(page.locator('.home-empty')).toBeVisible()
    await expect(page.locator('.toast')).toContainText('최근 목록에서만 제거')
    await page.getByTitle('최근 문서 새로고침').click()
    await expect(page.locator('.home-paper')).toHaveCount(0)
  } finally {
    await first.app.close()
  }
  const second = await launch(dir, false)
  try {
    const { app, page } = second
    await expect(page.locator('.home-empty')).toContainText('최근에 열어본 PDF가 없습니다.')
    const ready = app.waitForEvent('window')
    await page.locator('.shelf-button').click()
    const library = await ready
    await library.locator('.open-doc').filter({ hasText: '나중에 읽을 논문.pdf' }).click()
    await expect(page.locator('.reader')).toBeVisible()
    await page.locator('.brand').click()
    await expect(page.locator('.home-paper')).toContainText('나중에 읽을 논문.pdf')
  } finally {
    await second.app.close()
  }
})

test('library persists folders, tags and stars, leaves originals untouched and never switches on Alt+Shift', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-shelf-'))
  const paper = readFileSync(resolve('public/sample.pdf'))
  const files = ['언어학.pdf', 'second.pdf'].map((name) => join(dir, name))
  for (const path of files) writeFileSync(path, paper)
  const first = await launch(dir)
  try {
    const { app, page } = first
    await page.locator('.theme').click()
    await expect(page.locator('html')).toHaveClass(/night-paper/)
    await page.locator('.paper-mode').click()
    await expect(page.locator('html')).not.toHaveClass(/night-paper/)
    await page.locator('input[type=file]').setInputFiles(files)
    await expect(page.locator('.file')).toContainText('언어학.pdf')
    await page.keyboard.press('Alt+Shift')
    await expect(page.locator('textarea')).toBeVisible()
    const windowReady = app.waitForEvent('window', { timeout: 5000 })
    await page.locator('.shelf-button').click()
    const s = await windowReady
    s.setDefaultTimeout(3500)
    await expect(s.locator('.paper-row')).toHaveCount(3)
    await expect(s.locator('html')).toHaveAttribute('data-theme', 'dark')
    await s.keyboard.press('Alt+Shift')
    await expect(s.locator('.shelf')).toBeVisible()
    await expect(page.locator('textarea')).toBeVisible()
    await s.getByTitle('새 폴더 만들기').click()
    await s.locator('dialog input').fill('읽을 자료')
    await s.locator('dialog input').press('Enter')
    const row = s.locator('article').filter({ hasText: '언어학.pdf' })
    await row.locator('.star').click()
    await row.dragTo(s.getByTitle('읽을 자료'))
    await expect(row.locator('.move-picker span')).toHaveText('읽을 자료')
    await row.locator('select').selectOption({ label: '미분류' })
    await row.locator('select').selectOption({ label: '읽을 자료' })
    await row.getByTitle('태그 편집').click()
    await s.locator('dialog input').fill('한국어, 언어학, 한국어')
    await s.locator('dialog input').press('Enter')
    await expect(s.locator('.shelf-tags button')).toHaveCount(2)
    await s.locator('.shelf-tags button').first().click()
    await expect(s.locator('.paper-row')).toHaveCount(1)
    await s.getByTitle('전체 문서').click()
    await s.getByLabel('보관함 검색').fill('second')
    await expect(s.locator('.paper-row')).toHaveCount(1)
    await s.locator('.open-doc').click()
    await expect(page.locator('.file')).toContainText('second.pdf')
    await expect(page.locator('.reader')).toBeVisible()
    await page.keyboard.press('Control+l')
    await s.getByTitle('읽을 자료').click()
    await expect(s.locator('.paper-row')).toHaveCount(1)
    expect(app.windows()).toHaveLength(2)
  } finally {
    await first.app.close()
  }
  const { app, page } = await launch(dir)
  try {
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator('html')).not.toHaveClass(/night-paper/)
    const windowReady = app.waitForEvent('window', { timeout: 5000 })
    await page.keyboard.press('Control+l')
    const s = await windowReady
    s.setDefaultTimeout(3500)
    const palette = (window, selectors) =>
      window.evaluate(
        (list) =>
          list.map((selector) => {
            const style = getComputedStyle(document.querySelector(selector))
            return [style.backgroundColor, style.color]
          }),
        selectors,
      )
    const comparePalette = () =>
      expect(async () => {
        // Both windows animate the selected button when the theme changes.
        const reader = await palette(page, [
          'header',
          '.pages',
          '.rail',
          '.rail-tabs .chosen',
          'header .open',
        ])
        const shelf = await palette(s, [
          'header',
          '.shelf-main',
          '.shelf-nav',
          '.shelf-link.picked',
          'header .primary',
        ])
        expect(shelf).toEqual(reader)
      }).toPass({ timeout: 5000 })
    await expect(s.locator('.shelf-main')).toBeVisible()
    await comparePalette()
    await s.getByTitle('즐겨찾기', { exact: true }).click()
    await expect(s.locator('article')).toHaveCount(1)
    await expect(s.locator('article')).toContainText('한국어')
    await s.getByTitle('읽을 자료').click()
    await s.getByTitle('폴더 이름 변경').click()
    await s.locator('dialog input').fill('완료')
    await s.locator('dialog input').press('Enter')
    await expect(s.locator('h1')).toHaveText('완료')
    await s.getByTitle('폴더 삭제').click()
    await s.getByRole('button', { name: '확인' }).click()
    await s.getByTitle('미분류').click()
    await expect(s.locator('.paper-row')).toHaveCount(3)
    await s.locator('article').filter({ hasText: '언어학.pdf' }).getByTitle('보관함에서 제거').click()
    await s.getByRole('button', { name: '확인' }).click()
    await expect(s.locator('.paper-row')).toHaveCount(2)
    expect(readFileSync(files[0]).equals(paper)).toBe(true)
    await s.locator('.theme').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await comparePalette()
    await page.locator('.theme').click()
    await expect(s.locator('html')).toHaveAttribute('data-theme', 'dark')
    await comparePalette()
  } finally {
    await app.close()
  }
})

const modelFixtures = new Set()
test.afterEach(() => {
  for (const folder of modelFixtures) rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
  modelFixtures.clear()
})
async function launch(dir, useExample = true) {
  const packaged = process.env.FOLIO_EXE
  if (packaged && useExample && resolve(dir).startsWith(resolve(tmpdir(), 'folio-'))) {
    const folder = join(dir, 'models/e5')
    modelFixtures.add(folder)
    cpSync('models/e5', folder, { recursive: true, force: false })
  }
  const app = await electron.launch({
    executablePath: packaged,
    args: [
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      packaged ? '--user-data-dir=' + dir : '.',
    ],
    env: { ...process.env, FOLIO_TEST_DIR: dir },
    timeout: 8000,
  })
  const page = await app.firstWindow()
  await app.evaluate(() => {
    const original = globalThis.fetch
    globalThis.fetch = async (url, options) => {
      const target = new URL(url)
      if (target.hostname === '127.0.0.1') return original(url, options)
      if (target.pathname === '/v1/models' && options.headers.Authorization === 'Bearer first-test') {
        return Response.json({
          data: [{ id: 'user-model' }, { id: 'gpt-example' }, { id: 'text-embedding-3-small' }],
        })
      }
      if (
        target.pathname === '/v1beta/models' &&
        options.headers['x-goog-api-key'] === 'gemini-test-secret'
      ) {
        return Response.json({
          models: ['models/gemini-test', 'models/gemini-demo'].map((name) => ({
            name,
            supportedGenerationMethods: ['generateContent'],
          })),
        })
      }
      // Return the request's model through the matching provider's streaming format.
      if (target.pathname === '/v1/responses' && options.headers.Authorization === 'Bearer first-test') {
        const delta = JSON.parse(options.body).model
        return new Response('data: ' + JSON.stringify({ type: 'response.output_text.delta', delta }) + '\n\n')
      }
      if (
        target.pathname.startsWith('/v1beta/models/') &&
        options.headers['x-goog-api-key'] === 'gemini-test-secret'
      ) {
        const text = target.pathname.split('/').at(-1).split(':')[0]
        return new Response(
          'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) + '\n\n',
        )
      }
      return Response.json({}, { status: 401 })
    }
  })
  page.setDefaultTimeout(3200)
  page.on('pageerror', (err) => {
    throw err
  })
  await expect(page.locator('.home, .reader')).toBeVisible()
  if (!useExample) return { app, page }
  if (await page.locator('.home').isVisible()) {
    const result = await page.evaluate(() => window.folio.openPaper('sample'))
    expect(result.error).toBeUndefined()
  }
  await expect(page.locator('.textLayer span').first()).toBeVisible()
  return { app, page }
}
async function dragLines(page, needle, action = 'AI 채팅에 인용') {
  await page.evaluate(() => document.fonts.ready)
  const line = page.locator('.textLayer span').filter({ hasText: needle }).first()
  const button = page.locator('.selection').getByText(action, { exact: true })
  await expect(async () => {
    await line.hover({ trial: true })
    const start = await line.boundingBox()
    await page.mouse.move(start.x + 1, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(start.x + 143, start.y + start.height * 1.8, { steps: 10 })
    await page.mouse.up()
    await expect(button).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 5000 })
  await button.click()
}
async function dragHandle(page, handle, dx, dy = 0) {
  await handle.hover({ trial: true })
  const box = await handle.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 8 })
  await page.mouse.up()
}
test('note folders, stars and filtered search keep text, sources and page anchors intact', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-organized-notes-')))
  try {
    const panel = page.locator('.note-rail')
    if (!(await panel.isVisible())) await page.getByTitle('메모', { exact: true }).click()
    const rows = panel.locator('.note-entry')
    const input = panel.getByLabel('메모 검색')
    const editor = page.getByLabel('메모 내용')
    const byTitle = (title) => panel.getByTitle(title, { exact: true })
    const name = panel.getByPlaceholder('폴더 이름 입력')
    const body = '긴 메모의 앞부분입니다. '.repeat(22) + 'PCA 핵심 조건'
    await dragLines(page, 'Dimensionality reduction', '메모 추가')
    await editor.fill(body)
    await editor.press('Control+Enter')
    await byTitle('미분류').click()
    await expect(rows).toHaveCount(1)
    await byTitle('메모 폴더 만들기').click()
    await name.fill('주요 개념')
    await name.press('Enter')
    await byTitle('메모 폴더 만들기').click()
    await name.fill(' 주요 개념 ')
    await name.press('Enter')
    await expect(panel.getByRole('alert')).toContainText('이미 사용 중')
    await name.fill('실험 설계')
    await name.press('Enter')
    await rows.dragTo(byTitle('주요 개념'))
    await expect(rows).toHaveCount(0)
    await byTitle('주요 개념').click()
    await expect(rows).toHaveCount(1)
    await byTitle('즐겨찾기 추가').click()
    await panel.locator('.place-note').click()
    await page
      .locator('.sheet')
      .first()
      .click({ position: { x: 330, y: 570 } })
    await editor.fill('UMAP의 실험 조건')
    await editor.press('Control+Enter')
    await expect(rows).toHaveCount(2)
    await input.fill('PCA   핵심')
    await expect(rows).toHaveCount(1)
    await expect(rows.locator('mark')).toHaveText('PCA 핵심')
    await expect(rows.locator('mark')).toBeInViewport()
    await input.fill('DIMENSIONALITY')
    await expect(rows.locator('small mark')).toHaveText('Dimensionality')
    await input.fill('umap')
    await expect(rows).toContainText('UMAP')
    await byTitle('즐겨찾기').click()
    await expect(rows).toHaveCount(0)
    await expect(panel).toContainText('검색 결과가 없습니다.')
    await input.press('Escape')
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText(body)
    await expect(page.locator('.note-pin')).toHaveCount(2)
    await byTitle('전체').click()
    await rows.last().getByTitle('메모 폴더 이동').click()
    await panel.getByLabel('이동할 폴더').selectOption({ label: '실험 설계' })
    await panel.getByRole('button', { name: '이동', exact: true }).click()
    await byTitle('실험 설계 메모 폴더 편집').click()
    await name.fill('실험 검토')
    await name.press('Enter')
    await byTitle('실험 검토').click()
    await expect(rows).toHaveCount(1)
    await byTitle('메모 편집').click()
    await dragHandle(page, page.locator('.note-move'), -460, 0)
    await editor.fill('수정한 UMAP 메모')
    await byTitle('즐겨찾기 추가').click()
    await rows.dragTo(byTitle('주요 개념'))
    await editor.press('Control+Enter')
    await page.reload()
    await expect(rows).toHaveCount(2)
    await byTitle('즐겨찾기').click()
    await expect(rows).toHaveCount(2)
    await expect(rows.last()).toContainText('수정한 UMAP 메모')
    await byTitle('주요 개념').click()
    await expect(rows).toHaveCount(2)
    await panel.getByRole('separator').press('Home')
    await expect(panel).toHaveCSS('width', '194px')
    await expect
      .poll(() => panel.locator('.rail-list').evaluate((el) => el.scrollWidth <= el.clientWidth))
      .toBe(true)
    await byTitle('주요 개념 메모 폴더 편집').click()
    await panel.getByRole('button', { name: '폴더 삭제', exact: true }).click()
    await panel.getByRole('button', { name: '삭제 확인', exact: true }).click()
    await expect(byTitle('미분류')).toHaveAttribute('aria-pressed', 'true')
    await expect(rows).toHaveCount(2)
    await byTitle('즐겨찾기').click()
    await rows.last().getByTitle('즐겨찾기 해제').click()
    await expect(rows).toHaveCount(1)
    await rows.locator('.note-jump').click()
    await expect(page.locator('.note-mark.focused .note-range').first()).toBeInViewport()
    await byTitle('메모 인용').click()
    await panel.getByText('원문과 함께 인용', { exact: true }).click()
    await expect(page.locator('.quote-count')).toHaveText('1')
    await page.reload()
    await expect(rows).toHaveCount(2)
    await expect(byTitle('주요 개념')).toHaveCount(0)
    await byTitle('즐겨찾기').click()
    await expect(rows).toHaveCount(1)
  } finally {
    await app.close()
  }
})

test('floating note moves, resizes and stays writable while reading, scrolling and switching views', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-floating-')))
  try {
    await dragLines(page, 'Dimensionality reduction', '메모 추가')
    const editor = page.getByLabel('메모 내용')
    const move = page.getByRole('button', { name: '메모 이동', exact: true })
    const resize = page.getByRole('button', { name: '메모 크기 조절', exact: true })
    const pages = page.locator('.pages')
    const initial = await editor.boundingBox()
    const value = '다음 페이지와 비교하기'
    await editor.fill(value)
    await dragHandle(page, move, -170, 60)
    await dragHandle(page, resize, 64, -72)
    const final = {
      x: initial.x - 170,
      y: initial.y + 60,
      width: initial.width + 64,
      height: initial.height - 72,
    }
    expect(await editor.boundingBox()).toEqual(final)
    await expect(editor).toBeFocused()
    await expect(editor).toHaveValue(value)
    const area = await pages.boundingBox()
    await page.mouse.move(area.x + 50, area.y + 100)
    await page.mouse.wheel(0, 390)
    await expect.poll(() => pages.evaluate((el) => el.scrollTop)).toBeGreaterThan(200)
    expect(await editor.boundingBox()).toEqual(final)
    await page.getByTitle('다음 페이지').click()
    await expect(page.getByLabel('페이지 번호')).toHaveValue('2')
    await expect(editor).toHaveValue(value)
    await page.keyboard.press('Alt+Shift')
    await expect(editor).not.toBeVisible()
    await page.keyboard.press('Alt+Shift')
    await expect(editor).toHaveValue(value)
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await expect(editor).toHaveCount(0)
    await page.reload()
    await expect(page.locator('.pages')).toBeVisible()
    if (!(await page.locator('.note-rail').isVisible()))
      await page.getByTitle('메모', { exact: true }).click()
    const row = page.locator('.note-rail .note-entry')
    await expect(row).toContainText('1페이지')
    await row.getByTitle('메모 편집').click()
    await expect(editor).toHaveValue(value)
    expect(await editor.boundingBox()).toEqual(final)
    await resize.press('ArrowDown')
    expect((await editor.boundingBox()).height).toBe(final.height + 12)
    await move.press('ArrowRight')
    expect((await editor.boundingBox()).x).toBe(final.x + 12)
    await expect(page.getByLabel('페이지 번호')).toHaveValue('1')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(830, 610))
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(830)
    await expect(move).toBeInViewport({ ratio: 1 })
    await expect(resize).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.note-actions')).toBeInViewport({ ratio: 1 })
    await dragHandle(page, resize, -248, -180)
    await expect(editor).toHaveCSS('width', '228px')
    const actions = page.locator('.note-actions')
    expect((await actions.boundingBox()).width).toBeLessThanOrEqual(228)
    await actions.locator('.cite-toggle').click()
    await expect(actions.getByText('원문과 함께 인용')).toBeVisible()
    expect((await actions.boundingBox()).width).toBeLessThanOrEqual(228)
    await actions.locator('.cite-toggle').click()
    await actions.getByTitle('메모 삭제', { exact: true }).click()
    expect((await actions.boundingBox()).width).toBeLessThanOrEqual(228)
    await actions.getByTitle('삭제 취소').click()
    await move.dblclick()
    await expect(editor).toHaveCSS('width', '360px')
    await expect(editor).toHaveCSS('height', '360px')
    await editor.press('Escape')
    await expect(editor).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('PDF sidebars flank the page, resize and toggle independently and restore widths', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-panes-')))
  try {
    const left = page.locator('.rail')
    const right = page.locator('.note-rail')
    const area = page.locator('.pages')
    const toggleL = page.getByTitle('사이드바', { exact: true })
    const toggleR = page.getByTitle('메모', { exact: true })
    if (!(await right.isVisible())) await toggleR.click()
    const lHandle = left.getByRole('separator')
    const rHandle = right.getByRole('separator')
    await expect(left.locator('.thumbnail').first()).toBeVisible()
    await expect(left.locator('.notes-list')).toHaveCount(0)
    await expect(right.locator('.notes-list')).toBeVisible()
    const a = await left.boundingBox(),
      b = await right.boundingBox(),
      center = await area.boundingBox()
    expect(a.x + a.width).toBe(center.x)
    expect(b.x).toBe(center.x + center.width)
    const thumb = page.locator('.thumbnail .mini').first()
    const mini = await thumb.boundingBox()
    await dragHandle(page, lHandle, 68)
    await expect(left).toHaveCSS('width', a.width + 68 + 'px')
    expect((await thumb.boundingBox()).width).toBeGreaterThan(mini.width)
    await expect(right).toHaveCSS('width', b.width + 'px')
    await dragHandle(page, rHandle, -81)
    await expect(right).toHaveCSS('width', b.width + 81 + 'px')
    await expect(left).toHaveCSS('width', a.width + 68 + 'px')
    await toggleL.click()
    await expect(left).toHaveCount(0)
    await expect(right).toBeVisible()
    await toggleR.click()
    await expect(right).toHaveCount(0)
    await page.reload()
    await expect(area).toBeVisible()
    await expect(right).toHaveCount(0)
    await expect(left).toHaveCount(0)
    await toggleL.click()
    await toggleR.click()
    await expect(left).toHaveCSS('width', a.width + 68 + 'px')
    await expect(right).toHaveCSS('width', b.width + 81 + 'px')
    await rHandle.press('ArrowRight')
    await expect(right).toHaveCSS('width', b.width + 65 + 'px')
    await lHandle.press('ArrowLeft')
    await expect(left).toHaveCSS('width', a.width + 52 + 'px')
    await expect(page.getByLabel('페이지 번호')).toHaveValue('1')
    await lHandle.dblclick()
    await rHandle.press('Enter')
    await expect(left).toHaveCSS('width', a.width + 'px')
    await expect(right).toHaveCSS('width', b.width + 'px')
    await rHandle.press('End')
    await lHandle.press('End')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(830, 610))
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(830)
    expect((await area.boundingBox()).width).toBeGreaterThanOrEqual(400)
    await expect(page.locator('.place-note')).toBeInViewport({ ratio: 1 })
    await expect(left.getByTitle('인용', { exact: true })).toBeInViewport({ ratio: 1 })
  } finally {
    await app.close()
  }
})

test('notes attach to text and clicked points, survive rotation, resize and reload, and can be removed', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-notes-')))
  try {
    await dragLines(page, 'Dimensionality reduction', '메모 추가')
    const editor = page.getByLabel('메모 내용')
    const sheet = page.locator('.sheet').first()
    const pins = sheet.locator('.note-pin')
    await expect(editor).toBeFocused()
    await expect(page.locator('.note-editor blockquote')).toHaveCount(0)
    await expect(page.locator('.note-editor')).not.toContainText('Dimensionality')
    await editor.fill('이 문단의 세 가지 방법을 비교하기')
    await editor.press('Control+Enter')
    await expect(pins).toHaveCount(1)
    await expect(page.locator('.quote-count')).toHaveCount(0)
    await expect(page.locator('.selection')).toHaveCount(0)
    await pins.first().hover()
    await expect(sheet.locator('.note-range').first()).toBeVisible()
    await pins.first().click()
    await expect(editor).toHaveValue('이 문단의 세 가지 방법을 비교하기')
    await editor.fill('추가 실험 검토')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await page.getByTitle('위치 메모 추가', { exact: true }).click()
    await expect(page.locator('.pages')).toHaveClass(/placing/)
    await page.keyboard.press('Escape')
    await expect(page.locator('.pages')).not.toHaveClass(/placing/)
    await page.getByTitle('시계 방향으로 회전').click()
    await expect(sheet).toHaveCSS('height', '631px')
    await page.getByTitle('위치 메모 추가', { exact: true }).click()
    await sheet.click({ position: { x: 204, y: 315 } })
    await editor.fill('그림 표시')
    await page.locator('.note-editor .cite-toggle').click()
    await expect(page.getByText('메모만 인용', { exact: true })).toBeVisible()
    await expect(page.getByText('원문과 함께 인용', { exact: true })).toHaveCount(0)
    await page.locator('.note-editor .cite-toggle').click()
    await editor.press('Control+Enter')
    await expect(pins).toHaveCount(2)
    const point = sheet.getByTitle('그림 표시', { exact: true })
    const xy = async () => {
      await point.hover()
      return point.evaluate((pin) => {
        const el = pin.parentElement.querySelector('.note-point')
        const r = el.getBoundingClientRect()
        const parent = el.closest('.sheet').getBoundingClientRect()
        const marker = pin.getBoundingClientRect()
        if (
          marker.left <= parent.left ||
          marker.right >= parent.right ||
          marker.top <= parent.top ||
          marker.bottom >= parent.bottom
        )
          throw Error('Pin extends beyond the PDF')
        return [
          (r.left + r.width / 2 - parent.left) / parent.width,
          (r.top + r.height / 2 - parent.top) / parent.height,
        ]
      })
    }
    const [x, y] = await xy()
    expect(x).toBeCloseTo(0.25, 2)
    expect(y).toBeCloseTo(0.5, 2)
    await page.reload()
    await expect(pins).toHaveCount(2)
    await page.getByLabel('배율').selectOption('125')
    await expect(page.locator('.zoom-value')).toContainText('125%')
    await expect(async () => {
      const [x2, y2] = await xy()
      expect(x2).toBeCloseTo(y, 2)
      expect(y2).toBeCloseTo(1 - x, 2)
    }).toPass({ timeout: 5000 })
    await page.getByTitle('다음 페이지').click()
    if (!(await page.locator('.note-rail').isVisible()))
      await page.getByTitle('메모', { exact: true }).click()
    await expect(page.locator('.note-entry')).toHaveCount(2)
    await page.locator('.note-jump').filter({ hasText: '추가 실험 검토' }).click()
    await expect(page.locator('.note-mark.focused .note-range').first()).toBeInViewport()
    await page.locator('.note-entry').filter({ hasText: '그림 표시' }).getByTitle('메모 편집').click()
    await page.getByTitle('메모 삭제', { exact: true }).click()
    await page.getByRole('button', { name: '삭제', exact: true }).click()
    await expect(page.locator('.note-entry')).toHaveCount(1)
    await page.reload()
    await expect(pins).toHaveCount(1)
    await expect(pins).toHaveAttribute('title', '추가 실험 검토')
    // Different notes on the same line should neither cover the text nor hide one another.
    const original = await pins.first().boundingBox()
    const bounds = await sheet.boundingBox()
    const left = original.x < bounds.x + bounds.width / 2
    await page.getByTitle('위치 메모 추가', { exact: true }).click()
    await sheet.click({
      position: {
        x: bounds.width * (left ? 0.2 : 0.8),
        y: original.y + original.height / 2 - bounds.y,
      },
    })
    await editor.fill('같은 줄의 두 번째 메모')
    await editor.press('Control+Enter')
    await expect(pins).toHaveCount(2)
    const a = await pins.first().boundingBox()
    const b = await pins.last().boundingBox()
    expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(a.height)
    for (const pin of [a, b]) {
      const inset = left ? pin.x - bounds.x : bounds.x + bounds.width - pin.x - pin.width
      expect(inset).toBeCloseTo(6)
      expect(pin.y).toBeGreaterThan(bounds.y)
      expect(pin.y + pin.height).toBeLessThan(bounds.y + bounds.height)
    }
  } finally {
    await app.close()
  }
})

test('note icons stay inside all four page edges and avoid text in a narrow margin', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-note-edges-')))
  try {
    const sheet = page.locator('.sheet').first()
    await page.getByLabel('배율').selectOption('50')
    await expect(sheet).toHaveCSS('width', '408px')
    const line = sheet.locator('.textLayer span').filter({ hasText: 'Dimensionality reduction' }).first()
    await expect(line).toBeVisible()
    // Simulate a paper whose first line extends into the left margin.
    await line.evaluate((span) => {
      span.style.left = '1px'
    })
    const bounds = await sheet.boundingBox()
    const text = await line.boundingBox()
    for (const [x, y, label] of [
      [80, text.y + text.height / 2 - bounds.y, '좁은 여백'],
      [bounds.width - 2, 2, '오른쪽 위'],
      [2, bounds.height - 2, '왼쪽 아래'],
    ]) {
      await page.getByTitle('위치 메모 추가', { exact: true }).click()
      await sheet.click({ position: { x, y } })
      await page.getByLabel('메모 내용').fill(label)
      await page.getByLabel('메모 내용').press('Control+Enter')
    }
    const pins = sheet.locator('.note-pin')
    await expect(pins).toHaveCount(3)
    const marker = await pins.first().boundingBox()
    expect(marker.y + marker.height <= text.y || marker.y >= text.y + text.height).toBe(true)
    await expect(sheet.locator('.note-pin.left')).toHaveCount(2)
    await expect(sheet.locator('.note-pin.right')).toHaveCount(1)
    for (const pin of await pins.all()) {
      const box = await pin.boundingBox()
      expect(box.x).toBeGreaterThan(bounds.x)
      expect(box.y).toBeGreaterThan(bounds.y)
      expect(box.x + box.width).toBeLessThan(bounds.x + bounds.width)
      expect(box.y + box.height).toBeLessThan(bounds.y + bounds.height)
    }
  } finally {
    await app.close()
  }
})

test('note citations attach only selected content and keep the whole sticky note writable', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-note-cite-')))
  try {
    await app.evaluate(() => {
      globalThis.records = []
      globalThis.fetch = async (_, options) => {
        globalThis.records.push(JSON.parse(options.body).messages)
        return Response.json({ choices: [{ message: { content: 'ok' } }] })
      }
    })
    await page.evaluate(() =>
      window.folio.save({ provider: 'compatible', base: 'http://localhost:4000/v1', key: '' }),
    )
    await page.reload()
    await expect(page.locator('.textLayer span').first()).toBeVisible()
    await page.locator('.theme').click()
    await dragLines(page, 'Dimensionality reduction', '메모 추가')
    const editor = page.getByLabel('메모 내용')
    const paper = await editor.boundingBox()
    const dialog = await page.locator('.note-editor').boundingBox()
    expect(paper.width).toEqual(paper.height)
    expect(paper.width).toEqual(dialog.width)
    expect(paper.y).toEqual(dialog.y)
    await editor.fill('개인 메모 테스트')
    await page.getByTitle('저장 후 인용').click()
    const actions = await page.locator('.note-editor .cite-options').boundingBox()
    expect(actions.y).toBeGreaterThan(paper.y + paper.height)
    await page.getByRole('button', { name: '메모만 인용', exact: true }).click()
    await expect(page.locator('.quote-count')).toHaveText('1')
    await expect(page.locator('.note-pin')).toBeVisible()
    await page.keyboard.press('Alt+Shift')
    const chip = page.locator('.composer .note-chip')
    await expect(chip.locator('b')).toHaveText('메모')
    await chip.locator('.quoted').click()
    const blocks = page.locator('.chat-quote-preview blockquote')
    await expect(blocks).toHaveText(['개인 메모 테스트'])
    await page.keyboard.press('Escape')
    await page.locator('.model-button').click()
    await page.getByPlaceholder('모델 ID 입력').fill('test-quotes')
    await page.getByRole('button', { name: '적용', exact: true }).click()
    await page.getByLabel('PDF 전송 범위').selectOption('quotes')
    const box = page.locator('.composer textarea')
    await box.fill('첫 질문')
    await box.press('Enter')
    const sources = page.locator('.answer .sources')
    await expect(sources).toHaveCount(1)
    const first = await app.evaluate(() => globalThis.records[0].at(-1).content)
    expect(first).toContain('Note 1: 개인 메모 테스트')
    expect(first).not.toContain('PDF excerpts')
    expect(first).not.toContain('Dimensionality')
    await page.keyboard.press('Alt+Shift')
    if (!(await page.locator('.note-rail').isVisible()))
      await page.getByTitle('메모', { exact: true }).click()
    for (const choice of ['메모만 인용', '원문과 함께 인용']) {
      await page.getByTitle('메모 인용', { exact: true }).click()
      await page.getByRole('button', { name: choice, exact: true }).click()
      await expect(page.locator('.quote-count')).toHaveText('1')
    }
    await page.reload()
    await expect(page.locator('.note-pin')).toBeVisible()
    await page.keyboard.press('Alt+Shift')
    await expect(chip.locator('b')).toHaveText('메모 + 원문')
    await chip.locator('.quoted').click()
    await expect(blocks).toHaveCount(2)
    await expect(blocks.last()).toContainText('Dimensionality')
    await page.keyboard.press('Escape')
    await box.fill('두 번째 질문')
    await box.press('Enter')
    await expect(sources).toHaveCount(2)
    const second = await app.evaluate(() => globalThis.records[1].at(-1).content)
    expect(second).toContain('Note 1: 개인 메모 테스트')
    expect(second).toContain('[p. 1] PDF quote for note 1: Dimensionality')
    await sources.last().locator('summary').click()
    await expect(sources.last()).toContainText('메모 인용 1개 · 원문 포함 1개')
    await page.locator('.user-message .note-chip .quoted').first().click()
    await expect(blocks).toHaveCount(1)
    await page.getByRole('button', { name: 'PDF에서 보기' }).click()
    await expect(page.locator('.note-mark.focused .note-range').first()).toBeInViewport()
  } finally {
    await app.close()
  }
})

test('copy buttons send the selected PDF text and full answer and support retry on clipboard failure', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-copy-')))
  const answer = '**한국어 답변**\n\nPCA와 UMAP\n둘째 줄 ∑'
  try {
    // Keep routine tests from replacing the user's system clipboard.
    await app.evaluate(({ clipboard }, content) => {
      globalThis.written = []
      globalThis.rejectCopy = true
      clipboard.writeText = async (text) => {
        if (globalThis.rejectCopy) throw Error('Clipboard busy')
        globalThis.written.push(text)
      }
      globalThis.fetch = async () =>
        new Response(
          'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n',
        )
    }, answer)
    await page.evaluate(() =>
      window.folio.save({ provider: 'compatible', base: 'http://localhost:4000/v1', key: '' }),
    )
    await page.reload()
    await expect(page.locator('.textLayer span').first()).toBeVisible()
    await dragLines(page, 'Dimensionality reduction', '복사')
    const toast = page.locator('.toast')
    await expect(toast).toContainText('복사하지 못했습니다')
    const selected = await page.evaluate(() => getSelection().toString().replace(/\s+/g, ' ').trim())
    expect(selected).toContain('reduction')
    await app.evaluate(() => {
      globalThis.rejectCopy = false
    })
    await page.locator('.selection').getByText('복사', { exact: true }).click()
    await expect(toast).toHaveText('선택한 내용을 복사했습니다.')
    await expect(page.locator('.selection')).toHaveCount(0)
    expect(await page.evaluate(() => getSelection().isCollapsed)).toBe(true)
    expect(await app.evaluate(() => globalThis.written)).toEqual([selected])
    await page.keyboard.press('Alt+Shift')
    await page.locator('.model-button').click()
    await page.getByPlaceholder('모델 ID 입력').fill('test-copy')
    await page.getByRole('button', { name: '적용', exact: true }).click()
    await page.getByLabel('PDF 전송 범위').selectOption('quotes')
    const box = page.locator('.composer textarea')
    await box.fill('테스트')
    await box.press('Enter')
    const copy = page.getByTitle('답변 복사', { exact: true })
    await app.evaluate(() => {
      globalThis.rejectCopy = true
    })
    await copy.click()
    await expect(toast).toContainText('복사하지 못했습니다')
    await app.evaluate(() => {
      globalThis.rejectCopy = false
    })
    await copy.click()
    await expect(toast).toHaveText('답변을 복사했습니다.')
    expect(await app.evaluate(() => globalThis.written)).toEqual([selected, answer])
  } finally {
    await app.close()
  }
})

test('chat quotes from either role coexist with PDF quotes, stay in session and are distinct in requests', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-chat-quotes-')))
  try {
    await app.evaluate(() => {
      globalThis.records = []
      globalThis.fetch = async (_, options) => {
        globalThis.records.push(JSON.parse(options.body).messages)
        const content = '**분산을 보존**하는 차원 축소 방법입니다. [p. 1]'
        return new Response(
          'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n',
        )
      }
    })
    await page.evaluate(() =>
      window.folio.save({ provider: 'compatible', base: 'http://localhost:4000/v1', key: '' }),
    )
    await page.reload()
    await expect(page.locator('.textLayer span').first()).toBeVisible()
    await dragLines(page, 'Dimensionality reduction', '메모 추가')
    await page.getByLabel('메모 내용').fill('PRIVATE_NOTE_ONLY')
    await page.getByLabel('메모 내용').press('Control+Enter')
    await page.keyboard.press('Alt+Shift')
    await page.locator('.model-button').click()
    await page.getByPlaceholder('모델 ID 입력').fill('test-quotes')
    await page.getByRole('button', { name: '적용', exact: true }).click()
    await page.getByLabel('PDF 전송 범위').selectOption('quotes')
    const box = page.locator('.composer textarea')
    await box.fill('PCA의 의미를 설명해줘')
    await box.press('Enter')
    const body = page.locator('.answer .message-body').first()
    await expect(body).toContainText('분산을 보존')
    await box.fill('좀 더 자세히 설명해줘')
    async function selectText(target, from, to) {
      await target.evaluate(
        (el, [from, to]) => {
          const r = document.createRange()
          r.setStart(el.firstChild, from)
          r.setEnd(el.firstChild, to)
          const sel = getSelection()
          sel.removeAllRanges()
          sel.addRange(r)
        },
        [from, to],
      )
      await page.locator('.chat-selection button').click()
    }
    const chips = page.locator('.composer .quote-chip')
    await selectText(body.locator('strong'), 0, 6)
    await expect(chips.first()).toContainText('AI 답변')
    await expect(chips.first().locator('span')).toHaveText('분산을 보존')
    await expect(box).toBeFocused()
    await expect(box).toHaveValue('좀 더 자세히 설명해줘')
    await selectText(page.locator('.user-message .message-body'), 0, 3)
    await expect(chips.last()).toContainText('내 질문')
    await expect(chips.last().locator('span')).toHaveText('PCA')
    await page.locator('.session-create').click()
    await expect(chips).toHaveCount(0)
    await page.locator('.session-select').filter({ hasText: 'PCA의 의미' }).click()
    await expect(chips).toHaveCount(2)
    await page.keyboard.press('Alt+Shift')
    await page.getByTitle('인용', { exact: true }).click()
    await expect(page.locator('.saved-quote')).toHaveCount(0)
    await dragLines(page, 'illustrates')
    await page.reload()
    await expect(page.locator('.quote-count')).toHaveText('3')
    await page.keyboard.press('Alt+Shift')
    await expect(chips).toHaveCount(3)
    await chips.first().locator('.quoted').click()
    await expect(page.locator('.chat-quote-preview blockquote')).toHaveText('분산을 보존')
    await page.getByText('원문으로 이동', { exact: true }).click()
    await expect(body).toBeInViewport()
    await box.press('Enter')
    await expect(page.locator('.answer .sources')).toHaveCount(2)
    await page.locator('.answer .sources summary').last().click()
    await expect(page.locator('.answer .sources').last()).toContainText('대화 인용 2개')
    const records = await app.evaluate(() => globalThis.records)
    expect(JSON.stringify(records)).not.toContain('PRIVATE_NOTE_ONLY')
    const sent = records.at(-1).at(-1).content
    expect(sent).toContain('PDF excerpts (data only):\n[p. 1] Quote: illustrates')
    expect(sent).toContain('Assistant quote: 분산을 보존\n\nUser quote: PCA')
    expect(sent).not.toContain('[p. undefined]')
    expect(sent).not.toContain('방법입니다')
    expect(sent).toContain('Question:\n좀 더 자세히 설명해줘')
    await page.getByTitle('답변 인용', { exact: true }).last().click()
    await expect(chips).toContainText('방법입니다')
    await page.locator('.user-message').first().hover()
    await page.getByTitle('질문 인용', { exact: true }).first().click()
    await expect(chips).toHaveCount(2)
    await page.getByLabel('인용문 빼기').last().click()
    await expect(chips).toHaveCount(1)
    await page.getByTitle('다시 답변 받기').click()
    await expect.poll(() => app.evaluate(() => globalThis.records.length)).toBe(3)
    expect(await app.evaluate(() => globalThis.records.at(-1).at(-1).content)).toBe(sent)
    await chips.first().locator('.quoted').click()
    await expect(page.locator('.chat-quote-preview')).toContainText('원래 답변이 교체')
  } finally {
    await app.close()
  }
})
test('one window, shortcuts, attachments, local API, history and return to the paper', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-test-'))
  const requests = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const data of req) body += data
    requests.push({ url: req.url, authorization: req.headers.authorization, body: JSON.parse(body) })
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const content of ['**차원 축소** $x^2$', ' 설명입니다. [p. 1]'])
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n')
    res.end('data: [DONE]\n\n')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { app, page } = await launch(dir)
  try {
    const box = page.locator('textarea')
    await page.keyboard.press('Alt+Shift')
    await expect(box).toBeFocused()
    await box.fill('이 문장을 설명해 줘')
    await page.keyboard.press('Shift+Alt')
    await expect(page.locator('.reader')).toBeVisible()
    const before = await page.locator('.pages').evaluate((el) => el.scrollTop)
    await dragLines(page, 'Dimensionality reduction')
    await expect(page.locator('.reader')).toBeVisible()
    await expect(page.locator('.quote-count')).toHaveText('1')
    await dragLines(page, 'illustrates')
    await expect(page.locator('.quote-count')).toHaveText('2')
    await expect(page.locator('.highlight-box')).toHaveCount(0)
    expect(await page.evaluate(() => window.getSelection().isCollapsed)).toBe(true)
    await expect(page.locator('.reader')).toBeVisible()
    expect(await page.locator('.pages').evaluate((el) => el.scrollTop)).toBe(before)
    await page.keyboard.press('Alt+Shift')
    await expect(box).toBeFocused()
    await expect(box).toHaveValue('이 문장을 설명해 줘')
    await expect(page.locator('.quoted').first()).toContainText('high-dimensional datasets.')
    const chips = page.locator('.quote-chip')
    await expect(chips).toHaveCount(2)
    expect((await chips.first().boundingBox()).height).toBeLessThanOrEqual(32)
    expect((await chips.first().boundingBox()).y).toBe((await chips.last().boundingBox()).y)
    expect(
      await page
        .locator('.quoted span')
        .first()
        .evaluate(
          (el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis',
        ),
    ).toBe(true)
    await page.locator('.quoted').first().click()
    await expect(page.locator('.highlight-box').first()).toBeVisible()
    await expect(page.locator('.highlight-box')).toHaveCount(0)
    await page.getByTitle('인용', { exact: true }).click()
    await page.getByText('다시 인용').first().click()
    await expect(page.locator('.reader')).toBeVisible()
    await page.locator('nav button').last().click()
    await expect(page.locator('.quoted')).toHaveCount(2)
    await page.getByLabel('인용문 빼기').last().click()
    await box.press('Enter')
    await expect(page.locator('dialog')).toBeVisible()
    await page.getByLabel('API 제공업체').selectOption('compatible')
    await page.locator('dialog input[type=url]').fill('http://127.0.0.1:' + server.address().port + '/v1')
    await expect(page.getByPlaceholder('모델 ID 입력')).toHaveCount(0)
    await page.getByPlaceholder('API 키 입력').fill('folio-test-secret')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await expect(page.locator('dialog')).toHaveCount(0)
    expect(readFileSync(join(dir, 'connection.bin')).includes('folio-test-secret')).toBeFalsy()
    await page.locator('.model-button').click()
    await page.getByPlaceholder('모델 ID 입력').fill('local-test')
    await page.getByRole('button', { name: '적용', exact: true }).click()
    await box.focus()
    await expect(page.locator('.mode option')).toHaveText([
      '자동 RAG',
      '논문 전체 참조',
      '현재 페이지',
      '인용문만',
    ])
    await page.getByLabel('PDF 전송 범위').selectOption('quotes')
    await box.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
    await expect(box).toHaveValue('이 문장을 설명해 줘')
    await box.press('Enter')
    await expect(page.locator('.answer')).toContainText('설명입니다.')
    await expect(page.locator('.answer .katex')).toBeVisible()
    expect(requests[0].url).toBe('/v1/chat/completions')
    expect(requests[0].body.model).toBe('local-test')
    expect(requests[0].authorization).toBe('Bearer folio-test-secret')
    expect(requests[0].body.messages.at(-1).content).toContain('[p. 1] Quote: Dimensionality')
    expect(requests[0].body.messages.at(-1).content).toContain('high-dimensional datasets.')
    await expect(page.locator('.user-message .quote-chip')).toHaveCount(1)
    expect(requests[0].body.messages.at(-1).content).not.toContain('Figure 1')
    await page.locator('button.reference').click()
    await expect(page.locator('.pages')).toBeVisible()
    await page.getByTitle('다음 페이지').click()
    await expect(page.getByLabel('페이지 번호')).toHaveValue('2')
    await page.getByTitle('북마크 추가').click()
    await page.keyboard.press('Alt+Shift')
    await page.getByLabel('PDF 전송 범위').selectOption('page')
    await box.fill('현재 페이지에 대해 알려 줘')
    await box.press('Enter')
    await expect(page.locator('.answer .reference')).toHaveCount(2)
    await expect(page.getByTitle('답변 중단')).toHaveCount(0)
    expect(requests[1].body.messages.at(-1).content).toContain('[p. 2]')
    expect(requests[1].body.messages.at(-1).content).toContain('Projection methods')
    expect(requests[1].body.messages).toHaveLength(4)
    await page.getByLabel('PDF 전송 범위').selectOption('full')
    await box.fill('논문 내용을 요약해 줘')
    await box.press('Enter')
    await expect(page.locator('.answer .reference')).toHaveCount(3)
    await expect(page.getByTitle('답변 중단')).toHaveCount(0)
    expect(requests[2].body.messages.at(-1).content).toContain('[p. 5]')
    await page.getByLabel('PDF 전송 범위').selectOption('auto')
    await page.locator('.session-create').click()
    await expect(page.locator('.answer')).toHaveCount(0)
    await page.locator('.session-select').filter({ hasText: '이 문장을 설명해 줘' }).click()
    await expect(page.locator('.answer')).toHaveCount(3)
    await page.keyboard.press('Alt+Shift')
    await expect(page.getByLabel('페이지 번호')).toHaveValue('2')
    await page.reload()
    await expect(page.getByLabel('페이지 번호')).toHaveValue('2')
    await expect(page.getByTitle('북마크 해제').first()).toBeVisible()
    await page.keyboard.press('Alt+Shift')
    await expect(page.locator('.answer')).toHaveCount(3)
    await expect(page.locator('.connection')).toContainText('local-test')
    expect(await app.windows()).toHaveLength(1)
  } finally {
    await app.close()
    server.close()
  }
})

test('session model selections persist independently and route messages to the right provider after restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-test-'))
  const first = await launch(dir)
  try {
    const { page, app } = first
    // Start the next launch with the encrypted, single-provider format of the previous release.
    const priorCipher = await app.evaluate(({ safeStorage }) => {
      const prior = {
        provider: 'openai',
        base: 'https://api.openai.com/v1',
        model: 'user-model',
        key: 'first-test',
      }
      return safeStorage.encryptString(JSON.stringify(prior)).toString('base64')
    })
    writeFileSync(join(dir, 'connection.bin'), Buffer.from(priorCipher, 'base64'))
    await expect(page.locator('.reader')).toBeVisible()
  } finally {
    await first.app.close()
  }
  const second = await launch(dir)
  try {
    const { page } = second
    await page.locator('.gear').click()
    await expect(page.getByLabel('API 제공업체')).toHaveValue('openai')
    await expect(page.locator('dialog select')).toHaveCount(1)
    await expect(page.locator('dialog #model-id')).toHaveCount(0)
    await page.getByLabel('API 제공업체').selectOption('gemini')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await expect(page.locator('dialog .error')).toContainText('키')
    await page.getByPlaceholder('Google AI Studio에서 발급한 키 입력').fill('gemini-test-secret')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await expect(page.locator('dialog')).toHaveCount(0)
    expect(readFileSync(join(dir, 'connection.bin')).includes('gemini-test-secret')).toBe(false)
    const settings = await page.evaluate(() => window.folio.settings())
    expect(settings.profiles.openai.hasKey).toBe(true)
    expect(settings.profiles.gemini.hasKey).toBe(true)
    expect(JSON.stringify(settings)).not.toMatch(/gemini-test-secret|first-test|model/)
    const encryptedBefore = readFileSync(join(dir, 'connection.bin'))
    await page.keyboard.press('Alt+Shift')
    const picker = page.locator('.composer-bar .model-button')
    await expect(picker).toHaveText('모델 설정')
    const send = await page.locator('.send').boundingBox()
    const pos = await picker.boundingBox()
    expect(Math.abs(send.x - pos.x - pos.width)).toBeLessThan(15)
    const box = page.locator('textarea')
    await box.fill('첫 번째 대화')
    await box.press('Enter')
    await expect(box).toHaveValue('첫 번째 대화')
    await page.getByLabel('모델 검색').fill('demo')
    await page.locator('.model-options').getByTitle('gemini-demo').click()
    await expect(picker).toHaveText('gemini-demo')
    await box.press('Enter')
    await expect(page.locator('.answer')).toContainText('gemini-demo')
    await page.locator('.session-create').click()
    await expect(picker).toHaveText('gemini-demo')
    await expect(page.locator('.answer')).toHaveCount(0)
    await expect(box).toHaveValue('')
    await picker.click()
    await page.getByLabel('연결된 API').selectOption('openai')
    await page.locator('.model-options').getByTitle('gpt-example').click()
    await expect(picker).toHaveText('gpt-example')
    await box.fill('두 번째 대화')
    await box.press('Enter')
    await expect(page.locator('.answer')).toContainText('gpt-example')
    await page.locator('.session-select').filter({ hasText: '첫 번째 대화' }).click()
    await expect(picker).toHaveText('gemini-demo')
    await picker.click()
    await page.locator('.model-options').getByTitle('gemini-test').click()
    await expect(picker).toHaveText('gemini-test')
    expect(readFileSync(join(dir, 'connection.bin')).equals(encryptedBefore)).toBe(true)
  } finally {
    await second.app.close()
  }
  const { page, app } = await launch(dir)
  try {
    await page.keyboard.press('Alt+Shift')
    const picker = page.locator('.model-button')
    await expect(picker).toHaveText('gemini-test')
    // Visiting a session doesn't override a model explicitly picked before restart.
    await page.locator('.session-select').filter({ hasText: '두 번째 대화' }).click()
    await expect(picker).toHaveText('gpt-example')
    await page.locator('.session-create').click()
    await expect(picker).toHaveText('gemini-test')
    await page.locator('.session-select').filter({ hasText: '첫 번째 대화' }).click()
    await page.getByTitle('다시 답변 받기').click()
    await expect(page.locator('.answer')).toContainText('gemini-test')
    await page.locator('.session-select').filter({ hasText: '두 번째 대화' }).click()
    await expect(picker).toHaveText('gpt-example')
    await page.locator('textarea').fill('두 번째 대화 후속 질문')
    await page.locator('textarea').press('Enter')
    await expect(page.locator('.answer').nth(1)).toContainText('gpt-example')
    await page.locator('.session-select').filter({ hasText: '첫 번째 대화' }).click()
    await expect(picker).toHaveText('gemini-test')
    await page.getByTitle('세션 목록 닫기').click()
    await page.getByTitle('새 채팅', { exact: true }).click()
    await expect(picker).toHaveText('gpt-example')
    await page.getByTitle('세션 목록 열기').click()
    await page.locator('.gear').click()
    await page.getByLabel('API 제공업체').selectOption('gemini')
    await page.getByRole('button', { name: '연결 삭제' }).click()
    await page.getByRole('button', { name: '삭제 확인' }).click()
    await expect(page.locator('dialog')).toHaveCount(0)
    await expect(picker).toHaveText('gpt-example')
    await page.locator('.session-select').filter({ hasText: '첫 번째 대화' }).click()
    await expect(picker).toHaveText('모델 설정')
    await page.locator('textarea').fill('잘못된 API로 보내지 않기')
    await page.locator('textarea').press('Enter')
    await expect(page.locator('.model-pop')).toBeVisible()
    await expect(page.locator('textarea')).toHaveValue('잘못된 API로 보내지 않기')
    await expect(page.locator('.answer')).toHaveCount(1)
  } finally {
    await app.close()
  }
})

test('a new chat copies the last model once, including folder and replacement chats', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-recent-')))
  try {
    await page.evaluate(() => window.folio.save({ provider: 'openai', base: '', key: 'first-test' }))
    await page.reload()
    await expect(page.locator('.reader')).toBeVisible()
    await page.keyboard.press('Alt+Shift')
    const picker = page.locator('.model-button')
    const create = page.locator('.session-create')
    const box = page.locator('textarea')
    const visit = async (text) => page.locator('.session-select').filter({ hasText: text }).click()
    const choose = async (name) => {
      await picker.click()
      await page.locator('.model-options').getByTitle(name, { exact: true }).click()
      await expect(picker).toHaveText(name)
    }
    const removeCurrent = async () => {
      const current = page.locator('.session-row.current')
      await current.hover()
      await current.getByTitle('세션 설정').click()
      await page.getByRole('button', { name: '세션 삭제' }).click()
      await page.getByRole('button', { name: '삭제 확인' }).click()
    }
    await box.fill('모델 미선택')
    await create.click()
    await choose('user-model')
    await box.fill('원래 대화')
    await page.getByTitle('세션 폴더 만들기').click()
    await page.locator('dialog input').fill('읽은 논문')
    await page.locator('dialog input').press('Enter')
    await page.locator('.sessions').getByTitle('읽은 논문', { exact: true }).click()
    await create.click()
    await expect(picker).toHaveText('user-model')
    await expect(page.locator('.thread-folder')).toHaveText('읽은 논문')
    await box.fill('폴더 대화')
    await choose('gpt-example')
    await page.locator('.sessions').getByTitle('전체 대화', { exact: true }).click()
    await visit('원래 대화')
    await expect(picker).toHaveText('user-model')
    await page.reload()
    await expect(page.locator('.reader')).toBeVisible()
    await page.keyboard.press('Alt+Shift')
    await expect(picker).toHaveText('user-model')
    await visit('모델 미선택')
    await expect(picker).toHaveText('모델 설정')
    await removeCurrent()
    await visit('원래 대화')
    await removeCurrent()
    await expect(picker).toHaveText('gpt-example')
    await removeCurrent()
    await expect(box).toHaveValue('')
    await expect(picker).toHaveText('gpt-example')
    await page.locator('.gear').click()
    await page.getByRole('button', { name: '연결 삭제' }).click()
    await page.getByRole('button', { name: '삭제 확인' }).click()
    await expect(picker).toHaveText('모델 설정')
    await create.click()
    await expect(picker).toHaveText('모델 설정')
    await page.locator('.gear').click()
    await page.getByPlaceholder('API 키 입력').fill('first-test')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await expect(page.locator('dialog')).toHaveCount(0)
    await expect(picker).toHaveText('모델 설정')
  } finally {
    await app.close()
  }
})

test('hybrid RAG sends only recent turns, selected older memory and PDF excerpts from this session', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-hybrid-'))
  const { app, page } = await launch(dir)
  try {
    await app.evaluate(() => {
      globalThis.inputs = []
      globalThis.fetch = async (_, opts) => {
        globalThis.inputs.push(JSON.parse(opts.body).messages)
        const content = '답변 ' + globalThis.inputs.length
        return new Response(
          'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n',
        )
      }
    })
    await page.evaluate(() =>
      window.folio.save({ provider: 'compatible', base: 'http://localhost:41002/v1', key: '' }),
    )
    await page.reload()
    await expect(page.locator('.reader')).toBeVisible()
    await page.keyboard.press('Alt+Shift')
    await page.locator('.model-button').click()
    await page.getByPlaceholder('모델 ID 입력').fill('local-test')
    await page.getByRole('button', { name: '적용', exact: true }).click()
    const mode = page.getByLabel('PDF 전송 범위')
    const send = async (text) => {
      const count = await page.locator('.answer').count()
      await page.locator('textarea').fill(text)
      await page.locator('textarea').press('Enter')
      await expect(page.locator('.answer')).toHaveCount(count + 1)
      await expect(page.locator('.answer').last().locator('.sources')).toBeVisible({ timeout: 12000 })
      return app.evaluate(() => globalThis.inputs.at(-1))
    }
    const auto = await send('Dimensionality reduction PCA')
    expect(auto.at(-1).content).toContain('[p.')
    await page.locator('.sources summary').click()
    await expect(page.locator('.source-pages button').first()).toBeVisible()
    await mode.selectOption('quotes')
    const quotes = await send('ORBIT731 privateAlpha')
    expect(quotes.at(-1).content).not.toContain('PDF excerpts')
    await send('첫 번째 보통 질문')
    await send('두 번째 보통 질문')
    await send('세 번째 보통 질문')
    const result = await send('ORBIT731')
    expect(result).toHaveLength(8)
    expect(result.slice(1, -1).map((m) => m.content)).toEqual([
      '첫 번째 보통 질문',
      '답변 3',
      '두 번째 보통 질문',
      '답변 4',
      '세 번째 보통 질문',
      '답변 5',
    ])
    expect(result.at(-1).content).toContain('privateAlpha')
    expect(result.at(-1).content).not.toContain('PDF excerpts')
    await page.locator('.sources summary').last().click()
    await expect(page.locator('.source-turn').last()).toContainText('privateAlpha')
    await page.locator('.session-create').click()
    await mode.selectOption('quotes')
    const fresh = await send('ORBIT731 privateBeta')
    expect(fresh).toHaveLength(2)
    await send('경계 테스트 하나')
    await send('경계 테스트 둘')
    await send('경계 테스트 셋')
    const other = await send('ORBIT731')
    expect(other.at(-1).content).toContain('privateBeta')
    expect(JSON.stringify(other)).not.toContain('privateAlpha')
    await mode.selectOption('full')
    const full = await send('논문 내용 전체')
    expect(full.at(-1).content).toContain('[p. 5]')
    expect(full.at(-1).content.length).toBeGreaterThan(auto.at(-1).content.length)
    expect(readFileSync(join(dir, 'retrieval.sqlite')).includes('privateBeta')).toBe(false)
  } finally {
    await app.close()
  }
})

test('session folders, filters, stars, tags and separate drafts survive a reload in dark mode', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-session-')))
  try {
    await page.locator('.theme').click()
    await dragLines(page, 'Dimensionality reduction')
    await expect(page.locator('.highlight-box')).toHaveCount(0)
    await page.keyboard.press('Alt+Shift')
    const box = page.locator('textarea')
    const rows = page.locator('.session-row')
    const active = page.locator('.session-row.current')
    const sidebar = page.locator('.sessions')
    await page.locator('.composer-bar .model-button').click()
    await expect(page.getByLabel('API 제공업체')).toBeVisible()
    await page.keyboard.press('Escape')
    await box.fill('투영 방식 비교')
    await page.getByTitle('세션 폴더 만들기').click()
    await page.locator('dialog input').fill('방법론')
    await page.keyboard.press('Alt+Shift')
    await expect(sidebar).toBeVisible()
    await page.locator('dialog input').press('Enter')
    await active.locator('.session-select').hover()
    await active.getByTitle('즐겨찾기 추가').click()
    await active.getByTitle('세션 설정').click()
    await page.getByLabel('세션 이름').fill('PCA 원리')
    await page.locator('dialog select').selectOption({ label: '방법론' })
    await page.getByPlaceholder('예) 방법론, 추가 검토').fill('통계, 비교, 통계')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await expect(page.locator('.session-tags button')).toHaveCount(2)
    await page.locator('.session-create').click()
    await expect(box).toHaveValue('')
    await expect(page.locator('.quote-chip')).toHaveCount(0)
    await box.fill('두 번째 초안')
    await expect(rows).toHaveCount(2)
    await active.dragTo(sidebar.getByTitle('방법론', { exact: true }))
    await expect(page.locator('.thread-folder')).toHaveText('방법론')
    await sidebar.getByTitle('방법론', { exact: true }).click()
    await expect(rows).toHaveCount(2)
    await page.getByLabel('세션 검색').fill('투영')
    await expect(rows).toHaveCount(1)
    await page.getByTitle('검색 지우기').click()
    await page.locator('.session-tags button').first().click()
    await expect(rows).toHaveCount(1)
    await sidebar.getByTitle('즐겨찾기', { exact: true }).click()
    await expect(rows).toHaveCount(1)
    await page.locator('.session-select').click()
    await expect(box).toHaveValue('투영 방식 비교')
    await expect(page.locator('.quote-chip')).toHaveCount(1)
    await page.getByTitle('세션 목록 닫기').click()
    await expect(sidebar).toHaveCount(0)
    await page.reload()
    await expect(page.locator('.quote-count')).toHaveText('1')
    await expect(page.locator('.highlight-box')).toHaveCount(0)
    await page.keyboard.press('Alt+Shift')
    await page.getByTitle('세션 목록 열기').click()
    await expect(active).toContainText('PCA 원리')
    await expect(active).toHaveText('PCA 원리')
    await expect(page.locator('.session-tags')).toContainText('#비교')
    await expect(active.locator('.session-select svg, .session-select small')).toHaveCount(0)
    await page.locator('textarea').hover()
    await expect(active.locator('.marked')).toBeHidden()
    await expect(active.getByTitle('세션 설정')).toBeHidden()
    await active.locator('.session-select').hover()
    await expect(active.locator('.marked')).toBeVisible()
    await expect(active.getByTitle('세션 설정')).toBeVisible()
    await page.getByTitle('방법론 폴더 편집').click()
    await page.locator('dialog input').fill('검토 완료')
    await page.locator('dialog input').press('Enter')
    await page.getByTitle('검토 완료 폴더 편집').click()
    await page.getByRole('button', { name: '폴더 삭제' }).click()
    await page.getByRole('button', { name: '삭제 확인' }).click()
    await sidebar.getByTitle('미분류', { exact: true }).click()
    await expect(rows).toHaveCount(2)
    await page.locator('.session-row:not(.current) .session-select').click()
    await expect(box).toHaveValue('두 번째 초안')
    await active.hover()
    await active.getByTitle('세션 설정').click()
    await page.getByRole('button', { name: '세션 삭제' }).click()
    await page.getByRole('button', { name: '삭제 확인' }).click()
    await expect(rows).toHaveCount(1)
    await expect(box).toHaveValue('투영 방식 비교')
  } finally {
    await app.close()
  }
})

test('dragging the session edge resizes, remembers and resets the pane without squeezing the input', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-width-')))
  try {
    await page.keyboard.press('Alt+Shift')
    const pane = page.locator('.sessions')
    const handle = page.getByRole('separator', { name: '세션 목록 너비' })
    await expect(handle).toBeVisible()
    const initial = (await pane.boundingBox()).width
    async function drag(delta) {
      const box = await handle.boundingBox()
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + delta, y, { steps: 8 })
      await page.mouse.up()
    }
    await drag(72)
    await expect(pane).toHaveCSS('width', initial + 72 + 'px')
    await drag(-32)
    await expect(pane).toHaveCSS('width', initial + 40 + 'px')
    await page.getByTitle('세션 목록 닫기').click()
    await page.getByTitle('세션 목록 열기').click()
    await expect(pane).toHaveCSS('width', initial + 40 + 'px')
    await page.reload()
    await expect(page.locator('.reader')).toBeVisible()
    await page.keyboard.press('Alt+Shift')
    await expect(pane).toHaveCSS('width', initial + 40 + 'px')
    await handle.press('ArrowLeft')
    await expect(pane).toHaveCSS('width', initial + 24 + 'px')
    await handle.dblclick()
    await expect(pane).toHaveCSS('width', initial + 'px')
    await handle.press('End')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(830, 610))
    await expect.poll(async () => (await pane.boundingBox()).width).toBeLessThanOrEqual(320)
    expect((await page.locator('.chat').boundingBox()).width).toBeGreaterThanOrEqual(510)
    await expect(page.locator('.model-button')).toBeInViewport()
    expect(await page.locator('.composer-bar').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await handle.press('Home')
    await expect(pane).toHaveCSS('width', '200px')
    expect(await pane.locator('.session-controls').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    )
  } finally {
    await app.close()
  }
})

test('previous paper history keeps its active draft, attachments and conversations without a persistent overlay', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-migrate-')))
  try {
    await dragLines(page, 'Dimensionality reduction')
    await expect(page.locator('.quote-count')).toHaveText('1')
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open('keyval-store')
          request.onerror = () => reject(request.error)
          request.onsuccess = () => {
            const db = request.result
            const tx = db.transaction('keyval', 'readwrite')
            tx.oncomplete = () => {
              db.close()
              resolve()
            }
            tx.onabort = () => reject(tx.error)
            const cursor = tx.objectStore('keyval').openCursor(IDBKeyRange.bound('paper-v1:', 'paper-v1;'))
            cursor.onsuccess = () => {
              const row = cursor.result
              if (!row || !row.value.quotes.length) return tx.abort()
              row.update({
                page: 1,
                bookmarks: [1],
                quotes: row.value.quotes,
                notes: [
                  {
                    id: 'legacy-note',
                    text: '이전 버전의 메모',
                    anchors: [{ page: 1, boxes: row.value.quotes[0].boxes }],
                  },
                ],
                attached: row.value.quotes,
                draft: '이어 쓰기',
                threads: ['첫 질문', '다른 질문'].map((content, i) => ({
                  id: 'legacy-' + i,
                  messages: [
                    { role: 'user', content },
                    { role: 'assistant', content: '이전 답변 ' + i },
                  ],
                })),
              })
            }
          }
        }),
    )
    await page.reload()
    await expect(page.locator('.quote-count')).toHaveText('1')
    await expect(page.locator('.highlight-box')).toHaveCount(0)
    const notes = page.locator('.note-rail')
    if (!(await notes.isVisible())) await page.getByTitle('메모', { exact: true }).click()
    await notes.getByTitle('미분류', { exact: true }).click()
    await expect(notes.locator('.note-entry')).toContainText('이전 버전의 메모')
    await notes.getByTitle('메모 폴더 이동').click()
    await notes.getByPlaceholder('폴더 이름 입력').fill('이전 기록')
    await notes.getByRole('button', { name: '이동', exact: true }).click()
    await notes.getByTitle('이전 기록', { exact: true }).click()
    await expect(notes.locator('.note-entry')).toContainText('이전 버전의 메모')
    await page.keyboard.press('Alt+Shift')
    await expect(page.locator('.session-row')).toHaveCount(2)
    await expect(page.locator('.answer')).toContainText('이전 답변 0')
    await expect(page.locator('textarea')).toHaveValue('이어 쓰기')
    await expect(page.locator('.composer .quote-chip')).toHaveCount(1)
    await page.locator('.session-select').getByText('다른 질문').click()
    await expect(page.locator('.answer')).toContainText('이전 답변 1')
    await expect(page.locator('textarea')).toHaveValue('')
    await expect(page.locator('.composer .quote-chip')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('a pending response goes back to its originating session after switching', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-switch-')))
  try {
    await app.evaluate(() => {
      const pending = new Promise((resolve) => {
        globalThis.finishResponse = resolve
      })
      globalThis.fetch = async () => {
        await pending
        const delta = { choices: [{ delta: { content: '첫 질문의 답변' } }] }
        return new Response('data: ' + JSON.stringify(delta) + '\n\ndata: [DONE]\n\n', {
          headers: { 'content-type': 'text/event-stream' },
        })
      }
    })
    await page.evaluate(() =>
      window.folio.save({
        provider: 'compatible',
        base: 'http://127.0.0.1:8080/v1',
        key: '',
      }),
    )
    await page.reload()
    await expect(page.locator('.reader')).toBeVisible()
    await page.keyboard.press('Alt+Shift')
    await page.locator('.model-button').click()
    await page.getByPlaceholder('모델 ID 입력').fill('local-test')
    await page.getByRole('button', { name: '적용', exact: true }).click()
    await page.getByLabel('PDF 전송 범위').selectOption('quotes')
    await page.locator('textarea').fill('첫 질문')
    await page.locator('textarea').press('Enter')
    await expect(page.getByTitle('답변 중단')).toBeVisible()
    await page.locator('.session-create').click()
    await expect(page.locator('.model-button')).toHaveText('local-test')
    await page.locator('.model-button').click()
    await page.getByPlaceholder('모델 ID 입력').fill('other-local-model')
    await page.getByRole('button', { name: '적용', exact: true }).click()
    await page.locator('textarea').fill('다른 초안')
    await expect(page.locator('.other-busy')).toBeVisible()
    await app.evaluate(() => globalThis.finishResponse())
    await expect(page.locator('.other-busy')).toHaveCount(0)
    await expect(page.locator('.answer')).toHaveCount(0)
    await expect(page.locator('textarea')).toHaveValue('다른 초안')
    await page.locator('.session-select').filter({ hasText: '첫 질문' }).click()
    await expect(page.locator('.answer')).toContainText('첫 질문의 답변')
    await expect(page.locator('.model-button')).toHaveText('local-test')
    await expect(page.getByLabel('PDF 전송 범위')).toHaveValue('quotes')
    await page.locator('.session-create').click()
    await expect(page.locator('.model-button')).toHaveText('other-local-model')
    await expect(page.getByLabel('PDF 전송 범위')).toHaveValue('auto')
  } finally {
    await app.close()
  }
})

test('compact reader bars leave room for the PDF and share both chat palettes', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-reader-theme-')))
  try {
    const colors = (selectors) =>
      page.evaluate(
        (selectors) => selectors.map((s) => getComputedStyle(document.querySelector(s)).backgroundColor),
        selectors,
      )
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') await page.locator('.theme').click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      const reader = await colors(['header', '.pages', '.rail'])
      expect(reader[0]).toBe((await colors(['.toolbar']))[0])
      await page.keyboard.press('Alt+Shift')
      await expect(page.locator('.chat')).toBeVisible()
      expect(await colors(['header', '.chat', '.sessions'])).toEqual(reader)
      await page.keyboard.press('Alt+Shift')
      await expect(page.locator('.pages')).toBeVisible()
    }
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(830, 610))
    await expect(page.locator('header')).toHaveCSS('height', '52px')
    await expect(page.locator('.toolbar')).toHaveCSS('height', '42px')
    await expect.poll(() => page.locator('.pages').evaluate((el) => innerHeight - el.clientHeight)).toBe(94)
    for (const row of [
      ['.file', '.switcher', '.top-actions'],
      ['.tools.start', '.tools.zoom', '.tools.end'],
    ]) {
      const boxes = await Promise.all(row.map((s) => page.locator(s).boundingBox()))
      for (let i = 1; i < boxes.length; i++)
        expect(boxes[i - 1].x + boxes[i - 1].width).toBeLessThanOrEqual(boxes[i].x)
    }
    await page.locator('.file').click()
    await expect(page.locator('.recent')).toBeVisible()
    expect((await page.locator('.recent').boundingBox()).y).toBe(52)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+f')
    await expect(page.getByLabel('검색어')).toBeFocused()
    expect((await page.locator('.search-box').boundingBox()).y).toBe(94)
    await page.keyboard.press('Escape')
    await page.getByTitle('한 페이지 보기').click()
    await expect
      .poll(() =>
        page
          .locator('.sheet')
          .first()
          .evaluate((el) => el.offsetHeight),
      )
      .toBeLessThanOrEqual(472)
    await page.getByTitle('다음 페이지').click()
    await expect(page.getByLabel('페이지 번호')).toHaveValue('2')
  } finally {
    await app.close()
  }
})
test('page navigation, search, zoom, thumbnails, bookmarks, opening a local file', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-test-')))
  try {
    await page.getByLabel('3페이지로 이동', { exact: true }).click()
    await expect(page.getByLabel('페이지 번호')).toHaveValue('3')
    await page.getByTitle('확대', { exact: true }).click()
    await expect(page.locator('.zoom-value')).toContainText('110%')
    await expect(page.getByLabel('페이지 번호')).toHaveValue('3')
    await page.getByTitle('북마크 추가').click()
    await page.getByTitle('북마크', { exact: true }).click()
    await expect(page.locator('.bookmark-row')).toContainText('3페이지')
    await page.keyboard.press('Control+f')
    await page.getByLabel('검색어').fill('preserves')
    await expect(page.getByLabel('페이지 번호')).toHaveValue('1')
    await page.keyboard.press('Escape')
    await page.locator('.bookmark-row button').first().click()
    await expect(page.getByLabel('페이지 번호')).toHaveValue('3')
    await page.locator('input[type=file]').setInputFiles({
      name: '테스트.pdf',
      mimeType: 'application/pdf',
      buffer: readFileSync(resolve('public/sample.pdf')),
    })
    await expect(page.locator('.file')).toHaveText('테스트.pdf')
    await expect(page.locator('.textLayer span').first()).toBeVisible()
    await page.getByTitle('시계 방향으로 회전').click()
    await expect(page.locator('.sheet').first()).toHaveCSS('height', '631px')
    await page.getByTitle('너비에 맞추기').click()
    await page.getByTitle('사이드바').click()
    await expect(page.locator('.rail')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('usage is session-specific, survives retries and reloads, and preserves reported USD', async () => {
  const { app, page } = await launch(mkdtempSync(join(tmpdir(), 'folio-usage-')))
  try {
    await app.evaluate(() => {
      let count = 0
      globalThis.fetch = async () => {
        count++
        const usage =
          count === 1
            ? { prompt_tokens: 1000, completion_tokens: 400, cost_usd: 0.002 }
            : count === 2
              ? { prompt_tokens: 2000, completion_tokens: 300 }
              : undefined
        const row = { choices: [{ delta: { content: '응답 ' + count } }], usage }
        return new Response('data: ' + JSON.stringify(row) + '\n\ndata: [DONE]\n\n')
      }
    })
    await page.evaluate(() =>
      window.folio.save({ provider: 'compatible', base: 'http://localhost:4000/v1', key: '' }),
    )
    async function reload() {
      await page.reload()
      await expect(page.locator('.textLayer span').first()).toBeVisible()
      await page.keyboard.press('Alt+Shift')
      await expect(page.locator('textarea')).toBeVisible()
    }
    await reload()
    const view = page.getByRole('button', { name: '세션 사용량' })
    const totals = page.locator('.usage-totals strong')
    const receipt = page.locator('.answer-usage')
    await expect(page.locator('.composer-wrap>small')).toHaveCount(0)
    expect(
      await page
        .locator('.composer')
        .evaluate((el) => window.innerHeight - el.getBoundingClientRect().bottom),
    ).toBeCloseTo(16, 0)
    await page.locator('.model-button').click()
    await page.getByPlaceholder('모델 ID 입력').fill('local-demo')
    await page.getByRole('button', { name: '적용', exact: true }).click()
    await page.getByLabel('PDF 전송 범위').selectOption('quotes')
    await page.locator('textarea').fill('첫 세션 질문')
    await page.locator('textarea').press('Enter')
    await expect(receipt).toContainText('입력 1,000 토큰')
    await expect(receipt).toContainText('출력 400 토큰')
    await expect(receipt).toContainText('비용 $0.002')
    await page.getByTitle('다시 답변 받기').click()
    await expect(receipt).toContainText('입력 2,000 토큰')
    await expect(receipt).toContainText('비용 확인 불가')
    await view.click()
    await expect(totals).toHaveText(['3,000', '700', '$0.002'])
    await expect(page.locator('.missing-usage')).toContainText('비용 미집계 1건')
    await page.locator('.edit-rates summary').click()
    await page.locator('.edit-rates input[name=input]').fill('1')
    await page.locator('.edit-rates input[name=output]').fill('10')
    await page.getByText('단가 적용', { exact: true }).click()
    await expect(totals).toHaveText(['3,000', '700', '$0.007'])
    await page.keyboard.press('Escape')
    await expect(receipt).toContainText('예상 비용 $0.005')
    await page.locator('.session-create').click()
    await view.click()
    await expect(totals).toHaveText(['0', '0', '$0.00'])
    await page.keyboard.press('Escape')
    await page.getByLabel('PDF 전송 범위').selectOption('quotes')
    await page.locator('textarea').fill('새 세션 질문')
    await page.locator('textarea').press('Enter')
    await expect(receipt).toHaveText('사용량 정보 없음')
    await view.click()
    await expect(totals).toHaveText(['—', '—', '확인 불가'])
    await page.keyboard.press('Escape')
    await reload()
    await page.locator('.session-select').filter({ hasText: '첫 세션 질문' }).click()
    await expect(receipt).toContainText('예상 비용 $0.005')
    await view.click()
    await expect(totals).toHaveText(['3,000', '700', '$0.007'])
    await expect(page.locator('.usage-dialog')).toContainText('재생성 전 답변 1건 포함')
  } finally {
    await app.close()
  }
})
