import assert from 'node:assert/strict'
import test from 'node:test'
import { readGrid } from '../src/grid/read'

test('reads a single block, i fastest, with arbitrary wrapping across x and y', () => {
  const grid = readGrid('\uFEFF   1\r\n 3\t2\r\n0 1 2\n 3 4 5 6 7\n8 9 10 11\n')
  assert.equal(grid.ni, 3)
  assert.equal(grid.nj, 2)
  assert.deepEqual(grid.x, Float64Array.of(0, 1, 2, 3, 4, 5))
  assert.deepEqual(grid.y, Float64Array.of(6, 7, 8, 9, 10, 11))
})

test('accepts a direct dimensions line and preserves double precision and Fortran exponents', () => {
  const grid = readGrid('\n2 2\n+.5 1.0000000000000002 -1.D-2 5e-324\n-0 1d0 +2E+01 0.E40')
  assert.deepEqual(grid.x, Float64Array.of(0.5, 1 + Number.EPSILON, -0.01, Number.MIN_VALUE))
  assert.deepEqual(grid.y, Float64Array.of(-0, 1, 20, 0))
})

test('rejects multiple blocks, 3D grids and invalid dimensions before allocation', () => {
  assert.throws(() => readGrid('2\n3 2 3 2\n'), /single PLOT3D block/)
  for (const header of ['', '1', '1\n2 2 3', '3.0 2', '2e1 2', '2 -2', '\x00\x00']) {
    assert.throws(() => readGrid(header), /two dimensions/)
  }
  assert.throws(() => readGrid('0 3'), /at least 2/)
  assert.throws(() => readGrid('2 1'), /at least 2/)
  assert.throws(() => readGrid('501 1000'), /500,000/)
  assert.throws(() => readGrid('2 9007199254740993'), /500,000/)
})

test('reports incomplete blocks and rejects trailing data', () => {
  assert.throws(() => readGrid('2 2\n0 1'), /2 of 4 x/)
  assert.throws(() => readGrid('2 2\n0 1 0 1\n0 0 1'), /3 of 4 y/)
  assert.throws(() => readGrid('2 2\n0 1 0 1\n0 0 1 1 2'), /Unexpected data/)
})

test('rejects non-decimal, non-finite and underflowing coordinates', () => {
  for (const token of ['NaN', '-Infinity', '1e999', '1d-999', '3cm', '0x5', '1.2.3', '1,2', '.']) {
    assert.throws(() => readGrid(`2 2\n0 1 0 1\n0 ${token} 1 1`), /Invalid y coordinate at vertex 2/)
  }
})
