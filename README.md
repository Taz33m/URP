# URP · Airfoil mesh inspector

[**Open the inspector**](https://taz33m.github.io/URP/)  ·  [See a folded cell](https://taz33m.github.io/URP/#fold)  ·  [Bring your own grid](docs/grid-input.md)  ·  [Check the numbers](docs/verification.md)

A mesh cell can have positive area and still fold over at one corner. Inspect all **57,344 cells** of a NACA 0012 airfoil section, find a suspect cell by index and export its measurements. The browser does the work locally.

[![The NACA 0012 mesh colored by cell area, with cell 303, 56 selected in the physical view and the index map](docs/mesh.png)](https://taz33m.github.io/URP/)

## Change one corner

Open [cell (303, 56)](https://taz33m.github.io/URP/#fold). The dashed lines trace the original corner. Switch between **Original** and **Fold one cell** to compare the same spot.

| Measurement | Original grid | Edited copy |
| --- | ---: | ---: |
| Folded cells | 0 | 1 |
| Area at (303, 56) | 1.1085 × 10⁻⁴ | 3.6579 × 10⁻⁵ |
| Minimum scaled Jacobian there | 0.999999 | −0.373931 |

The edit moves one vertex 67% of the way toward the opposite corner. The area stays positive while one corner changes orientation. The original CGNS file stays untouched.

[![A red folded cell with the original corner marked by dashed lines](docs/fold.png)](https://taz33m.github.io/URP/#fold)

## Inspect your grid

1. Choose **Open grid** or drop a [2D ASCII PLOT3D file](docs/grid-input.md) onto the inspector. Use one block with up to 500,000 nodes and 32 MiB. For a planar or uniformly extruded CGNS zone, [convert it locally](docs/grid-input.md#convert-a-cgns-mesh-locally).
2. Color by area, scaled Jacobian or edge ratio. Use **Min** and **Max** to visit extremes. Red marks folded, degenerate or reversed cells.
3. Enter one-based **i** and **j** indices or click the index map. Even a wall cell thinner than one pixel has an address there.
4. **Export CSV** saves every cell in the active grid. Selected files stay in the browser. The app has no upload endpoint.

A large edge ratio alone does not establish a defect. The longest edge in one regular cell here is nearly 30 million times its shortest. The checks cover local planar geometry. They cannot rule out distant overlaps, assess a 3D volume or predict solver accuracy.

## Run locally or in a pipeline

Use Node.js 24 and Python 3.11. The static inspector needs no Python server.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000/). For a report without a browser, run the same measurement code on a file.

```sh
npm run --silent inspect -- public/data/n0012.p2dfmt > cells.csv
npm run --silent inspect -- tests/fixtures/fold.p2dfmt --flagged > flagged.csv
```

The second command deliberately exits with **1**. Exit codes are **0** for all regular, **1** for flagged geometry and **2** for an input error. Standard output contains CSV only. Standard error gives counts in regular, folded, degenerate and reversed order, with the majority winding and a tie indicator.

| CSV column | Meaning |
| --- | --- |
| `i,j` | Cell column and row, starting at 1 with i varying fastest |
| `area` | Magnitude of signed polygon area in squared coordinate units |
| `scaled` | Minimum normalized corner Jacobian relative to the majority winding |
| `stretch` | Longest edge divided by shortest, `Infinity` for a collapsed edge |
| `state` | `ok`, `folded`, `degenerate` or `reversed` |

## Reproduce the checks

Across [six grids and 109,824 cells](docs/verification.md), every measurement agreed with the independent VTK check within 10⁻¹², relative for area and edge ratio and absolute for scaled Jacobian. The five external grids cover two smaller NACA 0012 resolutions, a cambered airfoil, a bump and a curved wall. The controlled fold is a separate test.

```sh
npm run check
npx playwright install chromium
npm run test:e2e
```

[GitHub Actions](https://github.com/Taz33m/URP/actions/workflows/checks.yml) also rebuilds the PLOT3D section from the checked-in CGNS and compares the full report against VTK. The [verification guide](docs/verification.md) has the commands, pinned external inputs and orientation checks.

## Research background

This repository began as an RPI Undergraduate Research Project with [Dr. Shaowu Pan](https://faculty.rpi.edu/shaowu-pan). The [CGNS file](public/data/n0012_449-129.cgns) contains mesh geometry with two matching spanwise planes and no flow variables. The inspector uses the x–z plane at y = 0.

- **Original mesh** · [ParaView inspection log](evidence/paraview/airfoil-cgns-inspection.txt), [state](evidence/paraview/urp-cgns-airfoil-mesh.pvsm) and [render](evidence/paraview/urp-cgns-airfoil-mesh.png)
- **Synthetic flow fields** · [Visualization pack](paraview-cfd-visualization-pack/README.md) with pressure, velocity, streamlines, vorticity and [animation](paraview-cfd-visualization-pack/outputs/airfoil_flow_animation.mp4). These fields demonstrate visualization techniques. They do not come from a CFD solve.
- **Review criteria** · [Scientific visualization rubric](docs/ai-sciviz-evaluation-rubric.md)

<details>
<summary>Run the original 3D CGNS viewer</summary>

With the Vite development server running, use a second terminal.

```sh
python3.11 -m venv .venv
. .venv/bin/activate
python -m pip install -r backend/requirements.txt
uvicorn backend.app.main:app --port 8001
```

Open [localhost:3000/viewer.html](http://localhost:3000/viewer.html). The local FastAPI and PyVista service reads CGNS files from `public/data` or the directory set by `URP_DATA_DIR`. The Three.js view renders the extracted surface.

</details>

<details>
<summary>Regenerate the ParaView artifacts</summary>

Install ParaView 6.1 and put its `pvpython` on your path. Run from the repository root.

```sh
pvpython scripts/inspect_cgns.py
pvpython scripts/render_airfoil_paraview.py
python3 scripts/generate_wake_field.py
pvpython scripts/render_wake_paraview.py
pvpython paraview-cfd-visualization-pack/scripts/generate_visuals.py
python3 scripts/check_evidence.py
```

The final command checks that the expected files exist. The geometric checks run separately.

</details>
