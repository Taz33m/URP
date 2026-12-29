import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { measure } from '../src/grid/quality'
import { readGrid } from '../src/grid/read'

type Point = [number, number]

function grid(ni: number, points: Point[]) {
  return {
    ni,
    nj: points.length / ni,
    x: Float64Array.from(points, ([x]) => x),
    y: Float64Array.from(points, ([, y]) => y),
  }
}

// Test fixtures use perimeter order. The file format uses row order.
function quad(a: Point, b: Point, c: Point, d: Point) {
  return measure(grid(2, [a, b, d, c]))
}

function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) <= 1e-12 * Math.abs(expected), `${actual} ≠ ${expected}`)
}

test('row-major cells retain their own area and edge ratio after a large translation', () => {
  const offset = 2 ** 45
  const points = [0, 1, 3].flatMap((y) => [0, 2, 5].map((x) => [x + offset, y - offset] as Point))
  const q = measure(grid(3, points))
  assert.deepEqual([...q.area], [2, 3, 4, 6])
  assert.deepEqual([...q.scaled], [1, 1, 1, 1])
  assert.deepEqual([...q.stretch], [2, 3, 1, 1.5])
  assert.deepEqual(q.counts, [4, 0, 0, 0])
  assert.equal(q.orientation, 1)
  assert.equal(q.orientationAmbiguous, false)
})

test('clockwise winding preserves the minimum over unequal corner angles', () => {
  for (const s of [1, -1]) {
    const q = quad([0, 0], [4, 0], [2, s], [0, s])
    assert.equal(q.orientation, s)
    assert.equal(q.area[0], 3)
    close(q.scaled[0], 1 / Math.sqrt(5))
    assert.equal(q.stretch[0], 4)
    assert.equal(q.state[0], 0)
  }
})

test('one large reversed cell cannot outvote two small regular cells', () => {
  for (const s of [1, -1]) {
    const points = [0, s].flatMap((y) => [0, 1, 2, -20].map((x) => [x, y] as Point))
    const q = measure(grid(4, points))
    assert.equal(q.orientation, s)
    assert.deepEqual(q.counts, [2, 0, 0, 1])
    assert.deepEqual([...q.state], [0, 0, 3])
    assert.deepEqual([...q.scaled], [1, 1, -1])
  }
})

test('an even orientation vote uses the documented fallback and reports ambiguity', () => {
  const q = measure(
    grid(3, [
      [0, 0],
      [1, 0],
      [0, 0],
      [0, 1],
      [1, 1],
      [0, 1],
    ]),
  )
  assert.equal(q.orientationAmbiguous, true)
  assert.equal(q.orientation, 1)
  assert.deepEqual([...q.state], [0, 3])
})

test('a bow tie folds despite cancellation of its two lobes', () => {
  const q = quad([0, 0], [1, 1], [0, 1], [1, 0])
  assert.equal(q.area[0], 0)
  assert.equal(q.state[0], 1)
  assert.equal(q.orientationAmbiguous, true)
  close(q.scaled[0], -Math.SQRT1_2)
})

test('a concave corner shows a fold for every cyclic shift, even with positive signed area', () => {
  const points: Point[] = [
    [0, 0],
    [2, 0],
    [0.5, 0.5],
    [0, 2],
  ]
  for (let i = 0; i < 4; i++) {
    const q = quad(points[0], points[1], points[2], points[3])
    assert.equal(q.area[0], 1)
    assert.equal(q.state[0], 1)
    close(q.scaled[0], -0.8)
    points.push(points.shift()!)
  }
})

test('a partially or fully collapsed cell reports zero quality and infinite stretch', () => {
  for (const q of [quad([0, 0], [1, 0], [1, 1], [1, 1]), quad([0, 0], [0, 0], [0, 0], [0, 0])]) {
    assert.equal(q.state[0], 2)
    assert.equal(q.stretch[0], Infinity)
    assert.equal(q.scaled[0], 0)
    assert.equal(q.orientationAmbiguous, true)
  }
})

test('a zero corner determinant is degenerate even with four nonzero edges', () => {
  const q = quad([0, 0], [1, 0], [2, 0], [0, 1])
  assert.equal(q.state[0], 2)
  assert.equal(q.area[0], 1)
  assert.equal(q.scaled[0], 0)
  close(q.stretch[0], Math.sqrt(5))
})

test('extremely thin orthogonal layers are regular regardless of area', () => {
  const q = quad([0, 0], [1, 0], [1, 1e-25], [0, 1e-25])
  assert.equal(q.state[0], 0)
  assert.equal(q.area[0], 1e-25)
  assert.equal(q.scaled[0], 1)
  close(q.stretch[0], 1e25)
})

test('near-parallel edges can still have an exactly positive determinant', () => {
  const n = 2 ** 27
  // n² - (n-1)(n+1) = 1, although both products round to the same double.
  const q = quad([0, 0], [n, n - 1], [2 * n + 1, 2 * n - 1], [n + 1, n])
  assert.equal(q.state[0], 0)
  assert.equal(q.area[0], 1)
  close(q.scaled[0], 1 / (2 * n * n))
})

test('unrepresentable determinants give a rescaling error instead of a false state', () => {
  for (const s of [1e200, 1e-200]) {
    assert.throws(() => quad([0, 0], [s, 0], [s, s], [0, s]), /rescale/i)
  }
})

test('all 57,344 cells in the supplied NACA 0012 layer are regular', () => {
  const input = readGrid(readFileSync('public/data/n0012.p2dfmt', 'utf8'))
  const q = measure(input)
  assert.equal(q.orientation, 1)
  assert.deepEqual(q.counts, [57344, 0, 0, 0])
  assert.ok(q.scaled.every((value) => value > 0 && value <= 1))
  close(Math.min(...q.area), 5.182071998317986e-10)
  close(Math.max(...q.stretch), 29899843.703493662)
  close(Math.min(...q.scaled), 0.9120641966152412)
})
