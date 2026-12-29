import { test, expect, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { readFileSync } from 'node:fs'
import { readGrid } from '../src/grid/read'
import { cellReport, foldExample } from '../src/grid/report'
import { measure } from '../src/grid/quality'

async function locate(page: Page, i: number, j: number) {
  await expect(page.getByLabel('Column i')).toHaveValue(String(i))
  await expect(page.getByLabel('Row j')).toHaveValue(String(j))
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const errors: string[] = []
test.beforeEach(({ page }) => {
  errors.length = 0
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
})
test.afterEach(() => expect(errors).toEqual([]))

test('download both states and compare every row with the CLI engine', async ({ page }) => {
  await page.goto('./')
  const grid = readGrid(readFileSync('public/data/n0012.p2dfmt', 'utf8'))
  for (const fold of [false, true]) {
    if (fold) await button(page, 'Fold one cell').click()
    await expect(page.getByRole('status')).toContainText(fold ? '1 folded' : 'All cells regular')
    await locate(page, 303, 56)
    const downloading = page.waitForEvent('download')
    await button(page, 'Export CSV').click()
    const download = await downloading
    expect(download.suggestedFilename()).toBe(fold ? 'n0012-fold-cells.csv' : 'n0012-cells.csv')
    const input = fold ? foldExample(grid) : grid
    expect(readFileSync(await download.path(), 'utf8') === cellReport(input, measure(input))).toBeTruthy()
  }
  await page.reload()
  await expect(page.getByText('-0.37393')).toBeVisible()
  await button(page, 'Original').click()
  await expect(page.getByRole('status')).toHaveText('All cells regular')
  await expect(button(page, 'Cell')).toHaveAttribute('aria-pressed', 'true')
  await expect(page).not.toHaveURL(/#fold/)
})

test('navigate by measurement, index and physical point', async ({ page }) => {
  await page.goto('./')
  await button(page, 'max Edge ratio').click()
  await locate(page, 448, 1)
  await button(page, 'min Scaled Jacobian').click()
  await locate(page, 68, 68)
  await page.getByLabel('Color by').selectOption('stretch')
  await page.getByLabel('Column i').fill('220')
  await page.getByLabel('Row j').fill('28')
  await button(page, 'Go to cell').click()
  await locate(page, 220, 28)
  await page.getByRole('img', { name: /Grid by index/ }).click({ position: { x: 1, y: 1 } })
  await expect(page.getByLabel('Column i')).not.toHaveValue('220')
  await button(page, 'Nose').click()
  await button(page, 'Toggle grid lines').click()
  await button(page, 'Zoom in').click()
  await button(page, 'Airfoil').click()
  const plot = page.getByRole('img', { name: /Physical mesh/ })
  await plot.click()
  await expect(page.getByText(/No cell here/)).toBeVisible()
  const rect = (await plot.boundingBox())!
  await plot.click({ position: { x: rect.width * 0.5, y: rect.height * 0.28 } })
  await expect(page.getByText(/No cell here/)).toBeHidden()
  await plot.press('ArrowRight')
  await expect(button(page, 'Airfoil')).toHaveAttribute('aria-pressed', 'false')
})

test('open local files without network requests and retain the last valid grid after a failure', async ({
  page,
}) => {
  await page.goto('./')
  await expect(page.getByText('All cells regular')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('http')) requests.push(request.url())
  })
  const file = page.locator('input[type=file]')
  await file.setInputFiles('tests/fixtures/fold.p2dfmt')
  await expect(page.getByText('1 folded', { exact: true })).toBeVisible()
  await expect(page.getByText(/No majority/)).toBeVisible()
  await expect(button(page, 'Fold one cell')).toHaveCount(0)
  await file.setInputFiles({
    name: 'wrong.cgns',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(''),
  })
  await expect(page.getByRole('alert')).toContainText('Convert CGNS')
  await expect(page.getByText('fold.p2dfmt')).toBeVisible()
  await file.setInputFiles({
    name: 'my-grid.dat',
    mimeType: 'text/plain',
    buffer: Buffer.from('3 2\n0 1 3 0 1 3\n0 0 0 1 1 1'),
  })
  await expect(page.getByText('my-grid.dat')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText('All cells regular')
  await button(page, 'max Cell area').click()
  await locate(page, 2, 1)
  expect(requests).toEqual([])
  await button(page, 'Example').click()
  await expect(page.getByText('NACA 0012')).toBeVisible()
})

test('small screen comparison, guide and accessibility', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('./#fold')
  await expect(page.getByText('1 folded', { exact: true })).toBeVisible()
  await expect(page.getByText('-0.37393')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(scan.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
  await button(page, 'Guide').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, 'Original').click()
  await expect(page.getByRole('status')).toHaveText('All cells regular')
})

test('the 500,000-node limit renders even with a single color bin', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByText('All cells regular')).toBeVisible()
  const ni = 1000,
    nj = 500
  const x = Array.from({ length: ni }, (_, i) => i).join(' ') + '\n'
  const buffer = Buffer.from(
    ni +
      ' ' +
      nj +
      '\n' +
      x.repeat(nj) +
      Array.from({ length: nj }, (_, j) => (j + ' ').repeat(ni)).join('\n'),
  )
  const start = performance.now()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'uniform.p2dfmt', buffer, mimeType: 'text/plain' })
  await expect(page.getByText('uniform.p2dfmt')).toBeVisible({ timeout: 15000 })
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  console.log(
    'Uniform grid, file selection through two animation frames (ms)',
    Math.round(performance.now() - start),
  )
  await expect(page.getByText(/498,501 cells/)).toBeVisible()
  await expect(page.getByText('constant')).toBeVisible()
  const alpha = await page
    .locator('.viewport canvas')
    .first()
    .evaluate(
      (canvas: HTMLCanvasElement) =>
        canvas
          .getContext('2d')!
          .getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data[3],
    )
  // Shared edges are antialiased across paths. The center must have substantial coverage.
  expect(alpha).toBeGreaterThan(200)
})
