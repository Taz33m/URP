import { type Grid } from './read'
import { type Quality } from './quality'

export const states = ['ok', 'folded', 'degenerate', 'reversed'] as const
export const demoI = 303
export const demoJ = 56
export const demoIndex = (demoJ - 1) * 448 + demoI - 1

/** Pull the upper right vertex toward its opposite corner in a fresh copy.
 * The original mesh, including every neighbor, remains available for comparison. */
export function foldExample(grid: Grid): Grid {
  if (grid.ni !== 449 || grid.nj !== 129) throw Error('The example uses the bundled grid only.')
  const a = (demoJ - 1) * grid.ni + demoI - 1
  const c = a + grid.ni + 1
  const x = grid.x.slice()
  const y = grid.y.slice()
  x[c] = x[a] * 0.67 + x[c] * 0.33
  y[c] = y[a] * 0.67 + y[c] * 0.33
  return { ...grid, x, y }
}

export function cellReport(grid: Grid, q: Quality, flaggedOnly = false): string {
  const rows = ['i,j,area,scaled,stretch,state']
  const width = grid.ni - 1
  for (let k = 0; k < q.state.length; k++) {
    if (flaggedOnly && !q.state[k]) continue
    rows.push(
      [
        (k % width) + 1,
        Math.floor(k / width) + 1,
        q.area[k],
        q.scaled[k],
        q.stretch[k],
        states[q.state[k]],
      ].join(','),
    )
  }
  return rows.join('\n') + '\n'
}
