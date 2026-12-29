import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { readGrid } from '../src/grid/read'
import { cellReport, demoIndex, foldExample } from '../src/grid/report'
import { buildScene, cellCamera, cellName, pick } from '../src/grid/scene'
import { colors, screen, world } from '../src/grid/paint'

const raw = readFileSync('public/data/n0012.p2dfmt', 'utf8')
const original = buildScene(readGrid(raw))
const variant = buildScene(foldExample(original.grid))

test('a local edit is reversible, traceable and invisible to a positive-area check', () => {
  assert.deepEqual(original.q.counts, [57344, 0, 0, 0])
  assert.deepEqual(original.grid, readGrid(raw))
  assert.deepEqual(variant.flags, [demoIndex])
  assert.deepEqual(cellName(variant.grid, demoIndex), [303, 56])
  assert.ok(Math.abs(variant.q.area[demoIndex] - 0.00003657916405) < 1e-15)
  assert.ok(Math.abs(variant.q.scaled[demoIndex] + 0.37393134729) < 1e-10)
  assert.equal(variant.ranges.scaled.minIndex, demoIndex)
  assert.ok(variant.ranges.scaled.lo > 0)
  assert.equal(colors(variant, 'scaled').indices[demoIndex], 129)
  const lines = cellReport(variant.grid, variant.q, true).trim().split('\n')
  assert.equal(lines.length, 2)
  assert.equal(lines[0], 'i,j,area,scaled,stretch,state')
  assert.match(lines[1], /^303,56,[^,]+,-[^,]+,[^,]+,folded$/)
})

test('index extrema, pick and screen transforms agree for thin wall cells', () => {
  for (const [k, expected] of [
    [original.ranges.scaled.minIndex, [68, 68]],
    [original.ranges.stretch.maxIndex, [448, 1]],
    [original.ranges.area.minIndex, [224, 1]],
  ] as const) {
    assert.deepEqual(cellName(original.grid, k), expected)
    const camera = cellCamera(original, k)
    const size = { w: 1024, h: 740 }
    const point = world(camera, size, screen(camera, size, camera))
    assert.deepEqual(point, { x: camera.x, y: camera.y })
    assert.equal(pick(original, point), k)
  }
  assert.equal(pick(original, { x: 0.5, y: 0 }), -1)
})

test('CLI keeps stdout machine readable and distinguishes invalid geometry from malformed data', () => {
  const run = (file: string) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'scripts/grid-report.ts', file, '--flagged'], {
      encoding: 'utf8',
    })
  const clean = run('public/data/n0012.p2dfmt')
  assert.equal(clean.status, 0)
  assert.equal(clean.stdout, 'i,j,area,scaled,stretch,state\n')
  const fold = run('tests/fixtures/fold.p2dfmt')
  assert.equal(fold.status, 1)
  assert.match(fold.stdout, /1,1,0.3,-.+,folded/)
  assert.deepEqual(JSON.parse(fold.stderr).counts, [0, 1, 0, 0])
  const invalid = run('package.json')
  assert.equal(invalid.status, 2)
  assert.equal(invalid.stdout, '')
  assert.match(invalid.stderr, /PLOT3D/)
})
