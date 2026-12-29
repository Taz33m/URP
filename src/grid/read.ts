/** One 2D structured grid in PLOT3D order. Vertex (i, j) has index j * ni + i. */
export type Grid = {
  ni: number
  nj: number
  x: Float64Array
  y: Float64Array
}

const MAX_VERTICES = 500_000
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/

/** Read formatted PLOT3D, with or without the separate single-block count line. */
export function readGrid(text: string): Grid {
  const lines = /\S[^\r\n]*/g
  let header = lines.exec(text)?.[0].trim() ?? ''
  if (/^\d+$/.test(header)) {
    if (Number(header) !== 1) {
      throw new Error('Only a single PLOT3D block is supported. Export one block at a time.')
    }
    header = lines.exec(text)?.[0].trim() ?? ''
  }

  const dimensions = /^(\d+)[ \t]+(\d+)$/.exec(header)
  if (!dimensions) {
    throw new Error('Expected an ASCII 2D PLOT3D grid with two dimensions on one line, e.g. 449 129.')
  }
  const ni = Number(dimensions[1])
  const nj = Number(dimensions[2])
  const count = ni * nj
  if (ni < 2 || nj < 2) throw new Error('Both grid dimensions must be at least 2.')
  if (count > MAX_VERTICES) throw new Error('Choose a grid with at most 500,000 vertices.')

  // Scan in place to avoid holding up to a million token strings in memory.
  const tokens = /\S+/g
  tokens.lastIndex = lines.lastIndex
  function readAxis(axis: string) {
    const values = new Float64Array(count)
    for (let i = 0; i < count; i++) {
      const token = tokens.exec(text)?.[0]
      if (!token) throw new Error(`Incomplete grid. Read ${i} of ${count} ${axis} coordinates.`)
      const value = decimal.test(token) ? Number(token.replace(/[dD]/, 'e')) : NaN
      if (!Number.isFinite(value) || (value === 0 && /[1-9]/.test(token.split(/[eEdD]/)[0]))) {
        throw new Error(
          `Invalid ${axis} coordinate at vertex ${i + 1}. Use a finite decimal in double precision range.`,
        )
      }
      values[i] = value
    }
    return values
  }

  const x = readAxis('x')
  const y = readAxis('y')
  if (tokens.test(text)) {
    throw new Error('Unexpected data after the y coordinates. Export only the 2D x and y blocks.')
  }
  return { ni, nj, x, y }
}
