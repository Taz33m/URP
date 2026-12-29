import type { Grid } from './read'

/** Cell arrays use j * (ni - 1) + i. Distances are in input units. */
export type Quality = {
  /** Absolute algebraic shoelace area. Folded regions can cancel. */
  area: Float64Array
  /** Minimum signed corner Jacobian normalized by incident lengths. Zero for a collapsed edge. */
  scaled: Float64Array
  /** Longest / shortest boundary edge. Infinity for a zero-length edge. */
  stretch: Float64Array
  /** 0 regular, 1 folded, 2 degenerate, 3 reversed. */
  state: Uint8Array
  /** Majority winding of strictly regular cells, +1 (CCW) on a tie. */
  orientation: 1 | -1
  /** True for a tie, including a grid with no regular cells. */
  orientationAmbiguous: boolean
  /** Counts indexed by state. */
  counts: number[]
}

function outOfRange(): never {
  throw new RangeError('Grid measurements exceed floating-point range. Rescale the coordinates.')
}

// Every finite binary64 coordinate is an integer multiple of 2^-1074.
// Only the cancellation fallback needs this exact representation.
const bits = new DataView(new ArrayBuffer(8))
function units(value: number): bigint {
  bits.setFloat64(0, Math.abs(value))
  const exponent = bits.getUint16(0) >> 4
  const fraction = bits.getBigUint64(0) & ((1n << 52n) - 1n)
  const magnitude = exponent === 0 ? fraction : ((1n << 52n) | fraction) << BigInt(exponent - 1)
  return value < 0 ? -magnitude : magnitude
}

// Signed cross product of AB and CD. If roundoff can change the sign, redo
// the subtractions and products exactly before converting to a double.
function cross(x: Float64Array, y: Float64Array, a: number, b: number, c: number, d: number) {
  const u = x[b] - x[a],
    v = y[b] - y[a]
  const r = x[d] - x[c],
    s = y[d] - y[c]
  const left = u * s,
    right = v * r
  const det = left - right
  if (Math.abs(det) > 4 * Number.EPSILON * (Math.abs(left) + Math.abs(right))) return det
  if ((u === 0 || s === 0) && (v === 0 || r === 0)) return 0

  const exact =
    (units(x[b]) - units(x[a])) * (units(y[d]) - units(y[c])) -
    (units(y[b]) - units(y[a])) * (units(x[d]) - units(x[c]))
  if (exact === 0n) return 0
  // The product has units 2^-2148. Shift before conversion to keep both
  // factors representable and retain enough bits for double precision.
  const abs = exact < 0n ? -exact : exact
  const shift = Math.max(1074, abs.toString(2).length - 53)
  const mantissa = abs >> BigInt(shift)
  const tail = abs - (mantissa << BigInt(shift))
  const half = 1n << BigInt(shift - 1)
  const roundUp = tail > half || (tail === half && (mantissa & 1n) === 1n)
  const value = Number(roundUp ? mantissa + 1n : mantissa) * 2 ** (shift - 2148)
  if (value === 0 || !Number.isFinite(value)) outOfRange()
  return exact < 0n ? -value : value
}

function corner(det: number, u: number, v: number): number {
  if (det === 0 || u === 0 || v === 0) return 0
  // Divide separately so the product of the lengths need not fit in a double.
  const value = det / Math.min(u, v) / Math.max(u, v)
  if (!Number.isFinite(value) || value === 0) outOfRange()
  return Math.max(-1, Math.min(1, value))
}

/**
 * Measure each bilinear quad independently. With A,B,C,D in perimeter order
 * starting at (i,j) and B at (i+1,j), the two i-edges are AB, DC and the two
 * j-edges are AD, BC. Their four cross products are the corner determinants.
 * The determinant is affine in the reference square, so opposite signs prove
 * a fold even in a cell whose center determinant and signed area are positive.
 *
 * Mixed signs take precedence over a zero corner. Otherwise any zero is
 * degenerate. We use no absolute tolerance that could reject thin layers.
 * These local checks do not detect overlap between non-neighboring cells.
 * Coordinates and reported metrics are binary64. Rescale if edge lengths,
 * determinants or finite ratios would exceed that range.
 */
export function measure({ ni, nj, x, y }: Grid): Quality {
  const size = (ni - 1) * (nj - 1)
  const area = new Float64Array(size)
  const scaled = new Float64Array(size)
  const maximum = new Float64Array(size)
  const stretch = new Float64Array(size)
  const state = new Uint8Array(size)
  const counts = [0, 0, 0, 0]

  let k = 0
  for (let j = 0; j < nj - 1; j++) {
    for (let i = 0; i < ni - 1; i++, k++) {
      const a = j * ni + i
      const b = a + 1
      const d = a + ni
      const c = d + 1
      const ab = Math.hypot(x[b] - x[a], y[b] - y[a])
      const dc = Math.hypot(x[c] - x[d], y[c] - y[d])
      const ad = Math.hypot(x[d] - x[a], y[d] - y[a])
      const bc = Math.hypot(x[c] - x[b], y[c] - y[b])
      const shortest = Math.min(ab, dc, ad, bc)
      const longest = Math.max(ab, dc, ad, bc)
      stretch[k] = shortest === 0 ? Infinity : longest / shortest
      if (!Number.isFinite(longest) || (shortest > 0 && !Number.isFinite(stretch[k]))) outOfRange()

      const ja = cross(x, y, a, b, a, d)
      const jb = cross(x, y, a, b, b, c)
      const jc = cross(x, y, d, c, b, c)
      const jd = cross(x, y, d, c, a, d)
      // Sum the two signed triangles along BD. If they oppose each other,
      // use the equivalent diagonal formula to avoid cancellation.
      const twiceArea = (ja < 0 && jc > 0) || (ja > 0 && jc < 0) ? cross(x, y, a, c, b, d) : ja + jc
      area[k] = Number.isFinite(twiceArea) ? Math.abs(twiceArea / 2) : Math.abs(ja / 2 + jc / 2)
      if (twiceArea !== 0 && area[k] === 0) outOfRange()

      const sa = corner(ja, ab, ad),
        sb = corner(jb, ab, bc)
      const sc = corner(jc, dc, bc),
        sd = corner(jd, dc, ad)
      const lo = Math.min(sa, sb, sc, sd)
      const hi = Math.max(sa, sb, sc, sd)
      scaled[k] = shortest === 0 ? 0 : lo
      maximum[k] = shortest === 0 ? 0 : hi
      if (lo < 0 && hi > 0) state[k] = 1
      else if (lo === 0 || hi === 0) state[k] = 2
      else if (hi < 0) state[k] = 3
      counts[state[k]]++
    }
  }

  // One vote per unfolded, nondegenerate cell, independent of its area.
  const orientationAmbiguous = counts[0] === counts[3]
  const orientation = counts[0] >= counts[3] ? 1 : -1
  if (orientation === -1) {
    ;[counts[0], counts[3]] = [counts[3], counts[0]]
    for (let i = 0; i < size; i++) {
      scaled[i] = maximum[i] === 0 ? 0 : -maximum[i]
      if (state[i] === 0) state[i] = 3
      else if (state[i] === 3) state[i] = 0
    }
  }
  return { area, scaled, stretch, state, orientation, orientationAmbiguous, counts }
}
