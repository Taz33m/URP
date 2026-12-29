import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Grid2x2, Minus, Plus, Scan } from 'lucide-react'
import { colors, paint, pointMarker, scale, world, type Size } from './grid/paint'
import {
  cellCamera,
  format,
  metrics,
  pick,
  type Camera,
  type Metric,
  type Point,
  type Scene,
} from './grid/scene'

export type View = 'Airfoil' | 'Nose' | 'Full grid' | 'Cell'
export type Target = { view: View; cell: number }
type Props = {
  scene: Scene
  reference?: Scene
  example: boolean
  cell: number
  select: (k: number) => void
  metric: Metric
  setMetric: (metric: Metric) => void
  ramp: ReturnType<typeof colors>
  target: Target
  aim: (view: View) => void
}

function preset(target: Target, scene: Scene, size: Size): Camera {
  if (target.view === 'Cell') return cellCamera(scene, target.cell)
  if (target.view === 'Full grid') return scene.domain
  const factor = Math.min(1, size.h / size.w)
  if (target.view === 'Nose') return { x: 0.045, y: 0, span: Math.max(0.24 * factor, 0.21) }
  return { x: 0.5, y: 0, span: Math.max(1.3 * factor, 0.5) }
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export default function Viewport({
  scene,
  reference,
  example,
  cell,
  select,
  metric,
  setMetric,
  ramp,
  target,
  aim,
}: Props) {
  const base = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const active = useRef(new Map<number, Point>())
  const click = useRef<Point | null>(null)
  const [size, setSize] = useState({ w: 1, h: 1 })
  const [manual, setManual] = useState<Camera>()
  const [wire, setWire] = useState(true)
  const [hint, setHint] = useState('')
  const camera = manual ?? preset(target, scene, size)
  const { x, y, span } = camera
  const s = scale(camera, size)
  const unit = 10 ** Math.floor(Math.log10(83 / s))
  const length = unit * (unit * s < 16 ? 5 : unit * s < 36 ? 2 : 1)
  const views: View[] = example ? ['Airfoil', 'Nose', 'Full grid', 'Cell'] : ['Full grid', 'Cell']

  useLayoutEffect(() => {
    const node = box.current!
    const update = () => setSize({ w: node.clientWidth, h: node.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    setManual(undefined)
    setHint('')
  }, [target])
  useLayoutEffect(() => {
    if (size.w < 2 || size.h < 2) return
    const frame = requestAnimationFrame(() =>
      paint(base.current!, size, { x, y, span }, scene, ramp.indices, wire),
    )
    return () => cancelAnimationFrame(frame)
  }, [scene, size, x, y, span, ramp, wire])
  useLayoutEffect(() => {
    if (size.w > 1 && size.h > 1) pointMarker(overlay.current!, size, { x, y, span }, scene, cell, reference)
  }, [scene, size, x, y, span, cell, reference])

  // A trackpad or pinch should keep the world point under the cursor fixed.
  function zoom(factor: number, center?: Point, panX = 0, panY = 0) {
    setHint('')
    setManual((previous) => {
      const before = previous ?? preset(target, scene, size)
      const next = Math.min(scene.domain.span * 4, Math.max(scene.domain.span * 1e-14, before.span * factor))
      const ratio = next / before.span
      const focus = center ? world(before, size, center) : before
      const density = scale(before, size)
      return {
        x: before.x + (focus.x - before.x) * (1 - ratio) - panX / density,
        y: before.y + (focus.y - before.y) * (1 - ratio) + panY / density,
        span: next,
      }
    })
  }
  useEffect(() => {
    const node = overlay.current!
    const point = (ev: MouseEvent) => {
      const rect = node.getBoundingClientRect()
      return { x: ev.clientX - rect.left, y: ev.clientY - rect.top }
    }
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const delta = e.deltaY * (e.deltaMode === 1 ? 20 : 1)
      zoom(Math.exp(Math.max(-1, Math.min(1, delta * 0.002))), point(e))
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [target, size, scene])
  function coords(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  return (
    <div className="viewport" ref={box}>
      <canvas ref={base} aria-hidden />
      <canvas
        ref={overlay}
        tabIndex={0}
        role="img"
        aria-label="Physical mesh. Tap a cell or use the cell indices in the inspector. Arrow keys pan, plus and minus zoom."
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const p = coords(e)
          active.current.set(e.pointerId, p)
          click.current = active.current.size === 1 ? p : null
        }}
        onPointerMove={(e) => {
          const prev = active.current.get(e.pointerId)
          if (!prev) return
          const now = coords(e)
          if (click.current && distance(now, click.current) < 4) return
          click.current = null
          const other = [...active.current.keys()].find((id) => id !== e.pointerId)
          if (other !== undefined) {
            const p = active.current.get(other)!
            zoom(Math.max(1, distance(p, prev)) / Math.max(1, distance(p, now)), p)
          } else zoom(1, undefined, now.x - prev.x, now.y - prev.y)
          active.current.set(e.pointerId, now)
        }}
        onPointerUp={(e) => {
          if (!active.current.delete(e.pointerId)) return
          if (click.current) {
            const k = pick(scene, world(camera, size, coords(e)))
            if (k >= 0) {
              select(k)
              setHint('')
            } else setHint('No cell here. Select a colored region.')
          }
          click.current = null
        }}
        onLostPointerCapture={(e) => {
          active.current.delete(e.pointerId)
          click.current = null
        }}
        onKeyDown={(e) => {
          if (e.key === '+' || e.key === '=') zoom(0.6)
          else if (e.key === '-') zoom(1.65)
          else if (e.key === 'ArrowRight') zoom(1, undefined, -60, 0)
          else if (e.key === 'ArrowLeft') zoom(1, undefined, 60, 0)
          else if (e.key === 'ArrowUp') zoom(1, undefined, 0, 60)
          else if (e.key === 'ArrowDown') zoom(1, undefined, 0, -60)
          else return
          e.preventDefault()
        }}
      />
      <div className="plot-tools">
        <div className="toolstrip" role="group" aria-label="Frame the mesh">
          {views.map((v) => (
            <button key={v} aria-pressed={!manual && target.view === v} onClick={() => aim(v)}>
              {v}
            </button>
          ))}
        </div>
        <div className="toolstrip zoom">
          <button
            aria-label="Toggle grid lines"
            aria-pressed={wire}
            onClick={() => setWire(!wire)}
            title="Grid lines"
          >
            <Grid2x2 />
          </button>
          <button aria-label="Zoom out" onClick={() => zoom(1.6)}>
            <Minus />
          </button>
          <button aria-label="Zoom in" onClick={() => zoom(0.625)}>
            <Plus />
          </button>
          <button aria-label="Frame selected cell" title="Frame selected cell" onClick={() => aim('Cell')}>
            <Scan />
          </button>
        </div>
      </div>
      {hint && (
        <div className="hint" role="status">
          {hint}
        </div>
      )}
      <div className="plot-bottom">
        <div className="legend">
          <div className="legend-top">
            <select
              aria-label="Color by"
              value={metric}
              onChange={(e) => setMetric(e.target.value as Metric)}
            >
              {(Object.keys(metrics) as Metric[]).map((key) => (
                <option key={key} value={key}>
                  {metrics[key]}
                </option>
              ))}
            </select>
            <span>
              {scene.flags.length > 0 ? 'Red = flagged · ' : ''}
              {ramp.labels.length === 1 ? 'constant' : metric === 'scaled' ? 'linear scale' : 'log scale'}
            </span>
          </div>
          {scene.q.counts[0] > 0 ? (
            <>
              <div className="ramp" style={{ background: ramp.gradient }} />
              <div className={ramp.labels.length === 1 ? 'constant' : 'ticks'}>
                {ramp.labels.map((label, i) => (
                  <span key={i}>{label}</span>
                ))}
              </div>
            </>
          ) : (
            <span>All cells flagged</span>
          )}
        </div>
        <div className="ruler">
          <div>
            {format(length, 2)} {example ? 'chord' : 'units'}
          </div>
          <div style={{ width: Math.max(1, length * s) }} />
        </div>
      </div>
    </div>
  )
}
