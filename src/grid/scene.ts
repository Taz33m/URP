import type { Grid } from './read'
import { measure, type Quality } from './quality'

export type Metric = 'area' | 'scaled' | 'stretch'
export type Point = { x: number; y: number }
export type Camera = Point & { span: number }
export const metrics: Record<Metric, string> = {
  area: 'Cell area',
  scaled: 'Scaled Jacobian',
  stretch: 'Edge ratio',
}

export type Scene = {
  grid: Grid
  q: Quality
  domain: Camera
  flags: number[]
  ranges: Record<Metric, { lo: number; hi: number; minIndex: number; maxIndex: number }>
}

export function buildScene(grid: Grid): Scene {
  const q = measure(grid)
  const flags: number[] = []
  const { x, y } = grid
  let left = x[0],
    right = x[0],
    top = y[0],
    bottom = y[0]
  for (let k = 0; k < x.length; k++) {
    left = Math.min(x[k], left)
    right = Math.max(x[k], right)
    top = Math.max(y[k], top)
    bottom = Math.min(y[k], bottom)
    if (q.state[k]) flags.push(k)
  }
  const extent = Math.max(right - left, top - bottom)
  if (!Number.isFinite(extent)) throw Error('Rescale the coordinates to a smaller range.')
  const domain = { x: left + (right - left) / 2, y: bottom + (top - bottom) / 2, span: (extent || 1) * 1.12 }
  function range(key: Metric) {
    const values = q[key]
    let minIndex = 0,
      maxIndex = 0,
      lo = Infinity,
      hi = -Infinity
    for (let k = 0; k < values.length; k++) {
      const v = values[k]
      if (v < values[minIndex]) minIndex = k
      if (v > values[maxIndex]) maxIndex = k
      // Flagged cells have their own color and cannot distort the scale.
      if (q.state[k]) continue
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
    return { lo, hi, minIndex, maxIndex }
  }
  return {
    grid,
    q,
    domain,
    flags,
    ranges: { area: range('area'), scaled: range('scaled'), stretch: range('stretch') },
  }
}

export function corners(grid: Grid, k: number) {
  const a = k + Math.floor(k / (grid.ni - 1))
  return [a, a + 1, a + 1 + grid.ni, a + grid.ni].map((index) => ({ x: grid.x[index], y: grid.y[index] }))
}

export function cellCamera(scene: Scene, k: number): Camera {
  const points = corners(scene.grid, k)
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const dx = Math.max(...xs) - Math.min(...xs),
    dy = Math.max(...ys) - Math.min(...ys)
  return {
    x: Math.min(...xs) + dx / 2,
    y: Math.min(...ys) + dy / 2,
    span: (Math.max(dx, dy) || scene.domain.span / 100) * 3.8,
  }
}

export function cellName(grid: Grid, k: number) {
  return [(k % (grid.ni - 1)) + 1, Math.floor(k / (grid.ni - 1)) + 1]
}

// A winding-independent ray test works for concave cells as well as regular quads.
export function pick({ grid, q }: Scene, point: Point) {
  const { x, y, ni } = grid
  for (let k = 0; k < q.state.length; k++) {
    const a = k + Math.floor(k / (ni - 1)),
      b = a + 1,
      d = a + ni,
      c = d + 1
    if (
      point.x < Math.min(x[a], x[b], x[c], x[d]) ||
      point.x > Math.max(x[a], x[b], x[c], x[d]) ||
      point.y < Math.min(y[a], y[b], y[c], y[d]) ||
      point.y > Math.max(y[a], y[b], y[c], y[d])
    )
      continue
    let inside = false
    let last = d
    for (const next of [a, b, c, d]) {
      if (
        y[next] > point.y !== y[last] > point.y &&
        point.x < x[next] + ((point.y - y[next]) / (y[last] - y[next])) * (x[last] - x[next])
      )
        inside = !inside
      last = next
    }
    if (inside) return k
  }
  return -1
}

export function format(value: number, precision = 4) {
  if (!Number.isFinite(value)) return '∞'
  if (value === 0) return '0'
  if (Math.abs(value) < 0.001 || Math.abs(value) >= 10000)
    return value.toExponential(precision - 1).replace('e+', 'e')
  return Number(value.toPrecision(precision)).toString()
}
