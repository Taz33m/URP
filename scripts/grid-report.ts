import { statSync, readFileSync } from 'node:fs'
import { readGrid } from '../src/grid/read'
import { measure } from '../src/grid/quality'
import { cellReport } from '../src/grid/report'

const [, , file, option, ...extra] = process.argv
if (!file || (option && option !== '--flagged') || extra.length) {
  console.error('Usage: npm run --silent inspect -- grid.p2dfmt [--flagged] > cells.csv')
  process.exitCode = 2
} else {
  try {
    if (statSync(file).size > 32 * 1024 * 1024) throw Error('Grid exceeds 32 MiB.')
    const grid = readGrid(readFileSync(file, 'utf8'))
    const q = measure(grid)
    console.error(
      JSON.stringify({
        ni: grid.ni,
        nj: grid.nj,
        counts: q.counts,
        orientation: q.orientation,
        ambiguous: q.orientationAmbiguous,
      }),
    )
    process.stdout.write(cellReport(grid, q, option === '--flagged'))
    if (q.state.length !== q.counts[0]) process.exitCode = 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
