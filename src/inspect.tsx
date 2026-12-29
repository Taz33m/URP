import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleHelp,
  Download,
  FolderOpen,
  RotateCcw,
  TriangleAlert,
  X,
} from 'lucide-react'
import '@fontsource/ibm-plex-mono/latin-400.css'
import './inspect.css'
import Viewport, { type Target, type View } from './Viewport'
import { readGrid } from './grid/read'
import { colors, paintIndex } from './grid/paint'
import { buildScene, cellName, format, metrics, type Metric, type Scene } from './grid/scene'
import { cellReport, demoIndex, foldExample, states } from './grid/report'

const inputGuide = 'https://github.com/Taz33m/URP/blob/main/docs/grid-input.md'
type DocumentData = { id: number; scene: Scene; name: string; example: boolean }

function Guide() {
  const guide = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button onClick={() => guide.current?.showModal()} aria-label="Guide" className="guide">
        <CircleHelp />
        <span>Guide</span>
      </button>
      <dialog ref={guide} aria-labelledby="guide-title">
        <div className="row">
          <h2 id="guide-title">Inspect a grid</h2>
          <button aria-label="Close guide" onClick={() => guide.current?.close()}>
            <X />
          </button>
        </div>
        <p>
          Drag to pan. Scroll or pinch to zoom. Tap a cell, choose a spot on the index map or enter its
          one-based column <i>i</i> and row <i>j</i>. Use <b>Cell</b> to center it.
        </p>
        <h3>What the colors show</h3>
        <p>
          Choose a measure below the plot. Colors span the regular cells. Red marks a fold, a collapse or a
          reversal. Min and Max search the entire grid, including flagged cells.
        </p>
        <p>
          <b>Cell area</b> is the magnitude of the signed polygon area in squared grid units. A fold can still
          have positive area.
        </p>
        <p>
          <b>Scaled Jacobian</b> is the smallest normalized corner determinant, relative to the grid’s
          majority orientation. Both signs within a cell indicate a fold. A zero corner without a sign change
          indicates a collapse.
        </p>
        <p>
          <b>Edge ratio</b> divides the longest edge by the shortest. Thin wall layers can have large ratios
          by design.
        </p>
        <h3>Use your own grid</h3>
        <p>
          Open a single-block 2D ASCII PLOT3D file, up to 32 MiB and 500,000 nodes. Files stay in this tab.
          CGNS needs a local conversion first.
        </p>
        <p>
          <a href={inputGuide} target="_blank" rel="noreferrer">
            File format and conversion <ArrowUpRight />
          </a>
        </p>
        <p>
          These checks cover individual planar cells. They cannot establish flow accuracy or rule out overlap
          between distant cells.
        </p>
        <a href="https://github.com/Taz33m/URP" target="_blank" rel="noreferrer">
          Source and validation <ArrowUpRight />
        </a>
      </dialog>
    </>
  )
}

function IndexMap({
  scene,
  indices,
  cell,
  jump,
}: {
  scene: Scene
  indices: Uint8Array
  cell: number
  jump: (k: number) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => paintIndex(ref.current!, scene, indices), [scene, indices])
  const w = scene.grid.ni - 1,
    h = scene.grid.nj - 1
  const [i, j] = cellName(scene.grid, cell)
  return (
    <section>
      <div className="row">
        <h2>Index map</h2>
        <small>
          {w} × {h}
        </small>
      </div>
      <div
        className="index"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const col = Math.min(w - 1, Math.floor(((e.clientX - rect.left) / rect.width) * w))
          const row = Math.min(h - 1, Math.floor(((e.clientY - rect.top) / rect.height) * h))
          jump((h - 1 - row) * w + col)
        }}
      >
        <canvas
          ref={ref}
          role="img"
          aria-label="Grid by index, columns increase right and rows increase up"
        />
        <span style={{ left: ((i - 0.5) / w) * 100 + '%', top: (1 - (j - 0.5) / h) * 100 + '%' }} />
      </div>
      <p className="fine">Select a cell here to see it on the mesh.</p>
    </section>
  )
}

function save(scene: Scene, name: string) {
  const data = new Blob([cellReport(scene.grid, scene.q)], { type: 'text/csv' })
  const a = document.createElement('a')
  a.download = name + '-cells.csv'
  a.href = URL.createObjectURL(data)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

function Workspace({ doc, reset, open }: { doc: DocumentData; reset: () => void; open: () => void }) {
  const { scene: original, name, example } = doc
  const [fold, setFold] = useState(example && location.hash === '#fold')
  const scene = useMemo(() => (fold ? buildScene(foldExample(original.grid)) : original), [original, fold])
  const { grid, q, flags } = scene
  const [metric, setMetric] = useState<Metric>('area')
  const [cell, setCell] = useState(example ? demoIndex : (flags[0] ?? scene.ranges.scaled.minIndex))
  const [target, setTarget] = useState<Target>({
    view: fold ? 'Cell' : example ? 'Airfoil' : 'Full grid',
    cell,
  })
  const ramp = useMemo(() => colors(scene, metric), [scene, metric])
  const [i, j] = cellName(grid, cell)
  const aim = (view: View) => setTarget({ view, cell })
  function jump(k: number) {
    setCell(k)
    setTarget({ view: 'Cell', cell: k })
  }
  function compare(next: boolean) {
    setFold(next)
    jump(demoIndex)
    history.replaceState(null, '', next ? '#fold' : location.pathname + location.search)
  }
  const bad = q.state[cell]
  const totals = q.counts
    .map((n, k) => (k && n ? n.toLocaleString('en-US') + ' ' + states[k] : ''))
    .filter(Boolean)
  const fileName = example ? 'n0012' + (fold ? '-fold' : '') : name.replace(/\.[^.]+$/, '')
  return (
    <>
      <header>
        <h1>
          <svg viewBox="0 0 32 32" role="presentation" fill="none" stroke="currentColor" strokeWidth="1.65">
            <path d="M2 8 21 2l9 20-16 8Z M8 6l10 22M15 4l9 21M6 15l18-7M10 23l17-9" />
          </svg>
          URP <span>Mesh inspector</span>
        </h1>
        <nav>
          <Guide />
          <button className="open" onClick={open} aria-label="Open grid">
            <FolderOpen />
            <span>Open grid</span>
          </button>
          <button className="export" aria-label="Export CSV" onClick={() => save(scene, fileName)}>
            <Download />
            <span>Export CSV</span>
          </button>
        </nav>
      </header>
      <main>
        <Viewport
          reference={fold && cell === demoIndex ? original : undefined}
          {...{ scene, example, cell, metric, setMetric, ramp, target, aim }}
          select={(k) => {
            if (target.view === 'Cell') jump(k)
            else setCell(k)
          }}
        />
        <aside aria-label="Grid inspector">
          <section>
            <div className="row">
              <div className="kicker">{example ? 'Airfoil  /  X–Z section' : 'Local file  /  PLOT3D'}</div>
              {!example && (
                <button className="plain" onClick={reset}>
                  <RotateCcw /> Example
                </button>
              )}
            </div>
            <h2 className="name">{name}</h2>
            <div className="meta">
              {grid.ni} × {grid.nj} nodes <span>·</span> {q.state.length.toLocaleString('en-US')} cells
            </div>
            {example && (
              <div role="group" aria-label="Compare grids" className="compare">
                <button aria-pressed={!fold} onClick={() => compare(false)}>
                  Original
                </button>
                <button aria-pressed={fold} onClick={() => compare(true)}>
                  Fold one cell
                </button>
              </div>
            )}
            <div className={'status ' + (flags.length ? 'alert' : '')} role="status">
              {flags.length ? <TriangleAlert /> : <CheckCircle2 />}
              <strong>{flags.length ? totals.join(' · ') : 'All cells regular'}</strong>
              {!!flags.length && (
                <button
                  className="plain"
                  onClick={() => jump(flags[(flags.indexOf(cell) + 1) % flags.length])}
                >
                  {flags.length > 1 ? 'Next' : 'Locate'}
                  <ArrowRight />
                </button>
              )}
            </div>
            {fold && (
              <p className="note">
                Cell (303, 56) still has positive area after moving one vertex. The dashed lines show the
                original corner in Cell view.
              </p>
            )}
            {q.orientationAmbiguous && (
              <p className="note">
                No majority orientation. Reversals use counterclockwise as the reference.
              </p>
            )}
          </section>
          <section>
            <div className="row">
              <h2>Selected cell</h2>
              <span className={'state ' + (bad ? 'alert' : '')}>{bad ? states[bad] : 'Regular'}</span>
            </div>
            <form
              key={cell}
              onSubmit={(e) => {
                e.preventDefault()
                const values = new FormData(e.currentTarget)
                jump((Number(values.get('j')) - 1) * (grid.ni - 1) + Number(values.get('i')) - 1)
              }}
            >
              <label>
                i
                <input
                  aria-label="Column i"
                  name="i"
                  type="number"
                  required
                  min={1}
                  max={grid.ni - 1}
                  defaultValue={i}
                />
              </label>
              <label>
                j
                <input
                  aria-label="Row j"
                  name="j"
                  type="number"
                  required
                  min={1}
                  max={grid.nj - 1}
                  defaultValue={j}
                />
              </label>
              <button type="submit" aria-label="Go to cell">
                Go <ArrowRight />
              </button>
            </form>
            <dl>
              {(Object.keys(metrics) as Metric[]).map((key) => (
                <div className="measure" key={key}>
                  <dt>{metrics[key]}</dt>
                  <dd>{format(q[key][cell], 5)}</dd>
                  {(['min', 'max'] as const).map((bound) => {
                    const k = scene.ranges[key][(bound + 'Index') as 'minIndex' | 'maxIndex']
                    return (
                      <dd key={bound}>
                        <button
                          aria-label={bound + ' ' + metrics[key]}
                          title={format(q[key][k], 6) + ' at (' + cellName(grid, k).join(', ') + ')'}
                          onClick={() => jump(k)}
                        >
                          {bound}
                        </button>
                      </dd>
                    )
                  })}
                </div>
              ))}
            </dl>
          </section>
          <IndexMap scene={scene} indices={ramp.indices} cell={cell} jump={jump} />
          <footer>
            URP <span>/</span>{' '}
            <a href="https://github.com/Taz33m/URP" target="_blank" rel="noreferrer">
              View on GitHub <ArrowUpRight />
            </a>
          </footer>
        </aside>
      </main>
    </>
  )
}

function App() {
  const [doc, setDoc] = useState<DocumentData>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const ref = useRef<HTMLInputElement>(null)
  const version = useRef(0)
  async function load(file?: File) {
    const v = ++version.current
    setError('')
    setBusy(true)
    try {
      if (file && file.size > 32 * 1024 ** 2)
        throw Error('This file exceeds 32 MiB. Choose a smaller 2D grid.')
      if (file && /\.cgns$/i.test(file.name)) throw Error('Convert CGNS to 2D PLOT3D locally first.')
      const data = file ?? (await fetch('./data/n0012.p2dfmt'))
      if (data instanceof Response && !data.ok) throw Error('The example could not be loaded.')
      const text = await data.text()
      if (version.current !== v) return
      const scene = buildScene(readGrid(text))
      if (file || doc) history.replaceState(null, '', location.pathname + location.search)
      setDoc({ id: v, scene, name: file?.name ?? 'NACA 0012', example: !file })
    } catch (err) {
      if (version.current === v) setError(err instanceof Error ? err.message : 'Could not open the grid.')
    } finally {
      if (version.current === v) setBusy(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  const open = () => ref.current?.click()
  return (
    <div
      className="shell"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files.length === 1) void load(e.dataTransfer.files[0])
        else setError('Drop one PLOT3D file at a time.')
      }}
    >
      <input
        ref={ref}
        type="file"
        hidden
        accept=".p2dfmt,.xyz,.dat,.txt,.p3d,.grd"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void load(file)
        }}
      />
      {doc && <Workspace key={doc.id} doc={doc} reset={() => load()} open={open} />}
      {busy && (
        <div className="toast" role="status">
          Reading grid…
        </div>
      )}
      {error && (
        <div className="toast" role="alert">
          <span>
            {error}{' '}
            <a href={inputGuide} target="_blank" rel="noreferrer">
              Input guide
            </a>
          </span>
          {!doc && <button onClick={() => load()}>Retry</button>}
          {!doc && <button onClick={open}>Open grid</button>}
          {doc && (
            <button onClick={() => setError('')} aria-label="Dismiss">
              <X />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
