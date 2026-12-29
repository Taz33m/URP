import { cellName, corners, format, type Camera, type Metric, type Point, type Scene } from './scene'

const stops = [
  '#ff9756',
  '#ffb857',
  '#ffdb74',
  '#9be8bd',
  '#16aabe',
  '#095384',
  '#0f345b',
  '#102445',
  '#101e37',
]
export const alertColor = '#ff375e'
const palette = Array.from({ length: 129 }, (_, i) => {
  const t = (i * (stops.length - 1)) / 128
  const j = Math.min(stops.length - 2, Math.floor(t))
  const rgb = [1, 3, 5].map((at) => {
    const a = parseInt(stops[j].slice(at, at + 2), 16)
    const b = parseInt(stops[j + 1].slice(at, at + 2), 16)
    return Math.round(a + (b - a) * (t - j))
  })
  return 'rgb(' + rgb.join(',') + ')'
})

export function colors(scene: Scene, metric: Metric) {
  const { lo, hi } = scene.ranges[metric]
  const log = metric !== 'scaled'
  const low = log ? Math.log(lo) : lo,
    high = log ? Math.log(hi) : hi
  const invert = metric === 'stretch'
  const indices = new Uint8Array(scene.q.state.length)
  for (let k = 0; k < indices.length; k++) {
    const value = scene.q[metric][k]
    const t = high === low ? 0.5 : ((log ? Math.log(value) : value) - low) / (high - low)
    indices[k] = scene.q.state[k] ? 129 : Math.round(128 * (invert ? 1 - t : t))
  }
  if (hi === lo) return { indices, labels: [format(lo, 4)], gradient: palette[64] }
  const labels = Array.from({ length: 5 }, (_, i) => {
    const t = i / 4
    const val = low + t * (high - low)
    return format(log ? Math.exp(val) : val, 3)
  })
  return {
    indices,
    labels,
    gradient: 'linear-gradient(90deg,' + (invert ? [...stops].reverse() : stops).join(',') + ')',
  }
}

export type Size = { w: number; h: number }
export function scale(camera: Camera, { w, h }: Size) {
  return Math.min(w, h) / camera.span
}

export function screen(camera: Camera, size: Size, point: Point) {
  const s = scale(camera, size)
  return { x: size.w / 2 + (point.x - camera.x) * s, y: size.h / 2 - (point.y - camera.y) * s }
}
export function world(camera: Camera, size: Size, point: Point) {
  const s = scale(camera, size)
  return { x: camera.x + (point.x - size.w / 2) / s, y: camera.y - (point.y - size.h / 2) / s }
}

function prepare(canvas: HTMLCanvasElement, size: Size) {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = Math.round(size.w * dpr),
    h = Math.round(size.h * dpr)
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, size.w, size.h)
  return ctx
}

// Draw coincident edges in a single path so a hundred subpixel wall layers
// do not turn the plot black. Keep projection in double precision until drawn.
export function paint(
  canvas: HTMLCanvasElement,
  size: Size,
  camera: Camera,
  scene: Scene,
  indices: Uint8Array,
  wire: boolean,
) {
  const ctx = prepare(canvas, size)
  const { grid, flags } = scene
  const { w, h } = size
  const s = scale(camera, size)
  const x = new Float64Array(grid.x.length),
    y = new Float64Array(grid.y.length)
  for (let k = 0; k < x.length; k++) {
    x[k] = w / 2 + (grid.x[k] - camera.x) * s
    y[k] = h / 2 - (grid.y[k] - camera.y) * s
  }
  // Keep paths bounded. A uniform grid can put half a million quads in
  // a single color bin and make browser path tessellation stall.
  function batch() {
    const paths: Path2D[] = []
    let n = 0
    return {
      paths,
      next(count = 1) {
        if (!n || n + count > 1024) {
          paths.push(new Path2D())
          n = 0
        }
        n += count
        return paths[paths.length - 1]
      },
    }
  }
  const buckets = Array.from({ length: 130 }, batch)
  const wireframe = batch()
  const { ni } = grid
  let end = 0
  for (let k = 0; k < indices.length; k++) {
    const a = k + Math.floor(k / (ni - 1)),
      b = a + 1,
      d = a + ni,
      c = d + 1
    if (
      Math.max(x[a], x[b], x[c], x[d]) < -2 ||
      Math.min(x[a], x[b], x[c], x[d]) > w + 2 ||
      Math.max(y[a], y[b], y[c], y[d]) < -2 ||
      Math.min(y[a], y[b], y[c], y[d]) > h + 2
    )
      continue
    // Adjacent regular cells in the same color bin share a boundary.
    // Trace the outside of the run and leave the internal edges to the wireframe.
    if (k >= end) {
      const bin = indices[k]
      end = k + 1
      if (bin !== 129) {
        const limit = Math.min(k + 64, k + ni - 1 - (a % ni))
        while (end < limit && indices[end] === bin) end++
      }
      const path = buckets[bin].next(end - k)
      path.moveTo(x[a], y[a])
      for (let r = b; r <= a + end - k; r++) path.lineTo(x[r], y[r])
      for (let r = d + end - k; r >= d; r--) path.lineTo(x[r], y[r])
      path.closePath()
    }
    // Subpixel grids alias into solid dark patches. Keep the fills and
    // reveal those lines when the user zooms in.
    const dense =
      indices.length > 100000 &&
      Math.max(Math.abs(x[a] - x[c]), Math.abs(y[a] - y[c]), Math.abs(x[b] - x[d]), Math.abs(y[b] - y[d])) <
        1.5
    if (wire && !dense) {
      const lines = wireframe.next()
      lines.moveTo(x[d], y[d])
      lines.lineTo(x[a], y[a])
      lines.lineTo(x[b], y[b])
      if (b % ni === ni - 1) lines.lineTo(x[c], y[c])
      if (d >= x.length - ni) {
        lines.moveTo(x[d], y[d])
        lines.lineTo(x[c], y[c])
      }
    }
  }
  ctx.lineJoin = 'round'
  for (let j = 0; j < buckets.length; j++) {
    ctx.fillStyle = ctx.strokeStyle = palette[j] ?? alertColor
    ctx.lineWidth = 0.8
    for (const path of buckets[j].paths) {
      ctx.fill(path)
      ctx.stroke(path)
    }
  }
  if (wire) {
    ctx.strokeStyle = 'rgba(4,20,42,.56)'
    ctx.lineWidth = 0.72
    for (const path of wireframe.paths) ctx.stroke(path)
  }
  if (flags.length) {
    ctx.strokeStyle = alertColor
    ctx.lineWidth = 2
    for (const path of buckets[129].paths) ctx.stroke(path)
  }
}

export function pointMarker(
  canvas: HTMLCanvasElement,
  size: Size,
  camera: Camera,
  scene: Scene,
  k: number,
  reference?: Scene,
) {
  const ctx = prepare(canvas, size)
  const points = corners(scene.grid, k).map((p) => screen(camera, size, p))
  const center = points.reduce((t, p) => ({ x: t.x + p.x / 4, y: t.y + p.y / 4 }), { x: 0, y: 0 })
  const { x, y } = center
  const { w, h } = size
  const bad = !!scene.q.state[k]
  const color = bad ? '#ff3c5e' : '#fff'
  if (x < 0 || x > w || y < 0 || y > h) return
  ctx.beginPath()
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
  ctx.closePath()
  ctx.strokeStyle = '#102039'
  ctx.lineWidth = 4
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.stroke()
  const extent = Math.max(...points.map((p) => Math.hypot(p.x - x, p.y - y)))
  if (extent > 40) {
    if (reference) {
      const [_, b, c, d] = corners(reference.grid, k).map((p) => screen(camera, size, p))
      const moved = points[2]
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(b.x, b.y)
      ctx.lineTo(c.x, c.y)
      ctx.lineTo(d.x, d.y)
      ctx.strokeStyle = '#112239'
      ctx.lineWidth = 1.8
      ctx.setLineDash([5, 4])
      ctx.stroke()
      ctx.restore()
      for (const p of [c, moved]) {
        ctx.beginPath()
        ctx.arc(p.x, p.y, 4, 0, 2 * Math.PI)
        ctx.fillStyle = p === moved ? alertColor : 'white'
        ctx.fill()
        ctx.strokeStyle = '#112239'
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
    }
    return
  }
  const [i, j] = cellName(scene.grid, k)
  const label = 'i ' + i + '   j ' + j
  ctx.font = '12px "IBM Plex Mono",monospace'
  const width = ctx.measureText(label).width + 20
  const dir = x + width + 44 < w ? 1 : -1
  const dx = x + dir * 32,
    dy = y < 104 ? y + 46 : y - 46
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(dx, dy)
  ctx.strokeStyle = '#0d203a'
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.stroke()
  const left = dir === 1 ? dx : dx - width
  ctx.beginPath()
  ctx.roundRect(left, dy - 13, width, 26, 4)
  ctx.fillStyle = bad ? '#950f34' : '#f5f9ff'
  ctx.fill()
  ctx.fillStyle = bad ? 'white' : '#081b33'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, left + 10, dy)
}

export function paintIndex(canvas: HTMLCanvasElement, scene: Scene, indices: Uint8Array) {
  const { ni, nj } = scene.grid
  const w = (canvas.width = Math.min(ni - 1, 1600)),
    h = (canvas.height = Math.min(nj - 1, 500))
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(w, h)
  const rgb = palette.map((color) => color.match(/\d+/g)!.map(Number)).concat([[255, 55, 94]])
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++) {
      const k =
        Math.floor(((h - row - 0.5) * (nj - 1)) / h) * (ni - 1) + Math.floor(((col + 0.5) * (ni - 1)) / w)
      const pixel = (row * w + col) * 4
      const color = rgb[indices[k]]
      image.data[pixel] = color[0]
      image.data[pixel + 1] = color[1]
      image.data[pixel + 2] = color[2]
      image.data[pixel + 3] = 255
    }
  ctx.putImageData(image, 0, 0)
  ctx.fillStyle = alertColor
  for (const k of scene.flags) {
    const [i, j] = cellName(scene.grid, k)
    ctx.fillRect(Math.floor(((i - 0.5) * w) / (ni - 1)), h - 1 - Math.floor(((j - 0.5) * h) / (nj - 1)), 1, 1)
  }
}
