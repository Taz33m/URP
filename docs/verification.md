# Check a grid report against VTK

The [verifier](../scripts/verify_grid.py) compares every CSV row with the source mesh. All **109,824 cells** in six unmodified grids matched VTK 9.3.0 within the tolerances below. The CSV downloads from Chromium and the Node CLI were byte-identical for these grids. This checks planar geometry and indexing. It cannot establish solver accuracy, adequate resolution or the absence of overlap between distant cells.

## Reproduce the comparison

From the repository root, use Python 3.11 and the Node version used for the app. An existing backend environment already has NumPy and VTK.

```sh
npm ci
python3.11 -m venv .venv
. .venv/bin/activate
python -m pip install numpy==1.26.3 vtk==9.3.0
work=$(mktemp -d)
npm run --silent inspect -- public/data/n0012.p2dfmt > "$work/airfoil.csv"
python scripts/verify_grid.py public/data/n0012_449-129.cgns --csv "$work/airfoil.csv"
```

To check a browser download, substitute its path after `--csv`. Export **all cells**. The verifier rejects missing, duplicate and out-of-range indices, incorrect states and measurements outside tolerance. A successful comparison prints JSON with `max_errors`. Omit `--csv` to print just the reference statistics.

The bundled grid has 57,344 cells. Its minimum area is 5.18207 × 10⁻¹⁰ square coordinate units. All four corners have the same orientation in every cell, even where the longest edge is nearly 30 million times the shortest.

### Detect a known fold

Activate the folded example in the viewer and save the full CSV as `fold.csv`. The verifier applies the same single-vertex displacement to an in-memory copy of the CGNS face.

```sh
python scripts/verify_grid.py public/data/n0012_449-129.cgns --fold-example --csv fold.csv
```

Expect **one folded cell at (303, 56)** and 57,343 regular cells. The fold still has positive algebraic area magnitude (0.00003657916), while its minimum scaled Jacobian is −0.37393135. Area alone would miss the change in orientation within the cell.

### Repeat on five public grids

The [download script](../scripts/validation-inputs.py) pins [TMBWG/turbmodels at 20a39f5](https://github.com/TMBWG/turbmodels/tree/20a39f549dbff988a6accc421ac84dafc4487695) under [CC0](https://github.com/TMBWG/turbmodels/blob/20a39f549dbff988a6accc421ac84dafc4487695/LICENSE). It checks each SHA-256 digest and leaves existing files untouched. The two smaller NACA 0012 meshes are nested resolutions of one geometry. The cambered airfoil, bump and curved wall exercise different shapes.

```sh
(
  set -e
  python scripts/validation-inputs.py "$work"
  for grid in "$work"/*.p2dfmt; do
    npm run --silent inspect -- "$grid" > "${grid%.p2dfmt}.csv"
    python scripts/verify_grid.py "$grid" --csv "${grid%.p2dfmt}.csv"
  done
)
```

| Grid | Vertices | Cells | Minimum scaled Jacobian | Maximum edge ratio |
| --- | ---: | ---: | ---: | ---: |
| [Bundled CGNS](../public/data/n0012_449-129.cgns) | 449 × 129 | 57,344 | 0.912064 | 29,899,843.70 |
| [NACA 0012](https://tmbwg.github.io/turbmodels/naca0012_grids.html) | 113 × 33 | 3,584 | 0.807568 | 20,650,953.21 |
| [NACA 0012](https://tmbwg.github.io/turbmodels/naca0012_grids.html) | 225 × 65 | 14,336 | 0.864626 | 26,446,255.49 |
| [NACA 4412](https://tmbwg.github.io/turbmodels/naca4412sep_grids.html) | 225 × 65 | 14,336 | 0.627186 | 4,780.32 |
| [Bump in a channel](https://tmbwg.github.io/turbmodels/bump_grids.html) | 177 × 81 | 14,080 | 0.975670 | 7,522.37 |
| [Convex wall](https://tmbwg.github.io/turbmodels/smitscurve_grids.html) | 129 × 49 | 6,144 | 0.885227 | 6,130.01 |

## What the verifier measures

For the [bundled conversion](grid-input.md#bundled-naca-0012-grid), the verifier reads the original 2 × 449 × 129 CGNS directly with `vtkCGNSReader` and extracts the y = 0 face with `vtkExtractGrid`. It retains VTK's quad connectivity in the x–z plane. The other cases use `vtkMultiBlockPLOT3DReader` on formatted 2D files with an explicit one-block header and decimal or E-notation coordinates. Both readers use double precision. For one-based CSV indices, the VTK cell ID is `(j - 1) * (ni - 1) + i - 1`.

| CSV field | [vtkMeshQuality](https://vtk.org/doc/nightly/html/classvtkMeshQuality.html) measure | Tolerance | Largest error across the six grids |
| --- | --- | --- | ---: |
| `area` | Quad area | 10⁻¹² relative | 4.31 × 10⁻¹⁶ |
| `scaled` | Minimum scaled Jacobian | 10⁻¹² absolute | 6.66 × 10⁻¹⁶ |
| `stretch` | Edge ratio, longest edge divided by shortest | 10⁻¹² relative | 6.21 × 10⁻¹⁶ |

**Orientation needs a separate check.** VTK computes a local normal for each quad, so reversing the entire quad can leave its scaled Jacobian unchanged. The verifier also evaluates `vtkQuad.InterpolationDerivs` at all four corners in the fixed coordinate plane. Each strictly positive or strictly negative cell casts one vote for the grid orientation. A tie uses positive orientation and sets `ambiguous`. Mixed signs indicate a fold. Otherwise a zero determinant indicates degeneracy, and a cell opposing the majority is reversed.

For regular cells, the derivative check must agree with VTK's scaled Jacobian. For flagged cells, the verifier uses the minimum signed score from the derivatives. A collapsed edge gives a score of zero and an infinite edge ratio. These comparisons use floating-point arithmetic. Near cancellation or at extreme scales, VTK may lose precision. The [analytical fixtures](../tests/quality.test.ts) cover additional cases including near-parallel edges and collapsed cells.

## Browser stress test

Run `npm run test:e2e -- --grep "500,000-node"` after building the app and installing Chromium. The [test](../tests/inspect.spec.ts) creates a uniform 1,000 × 500 node grid, opens it through the file input and checks that all 498,501 cells are counted and the canvas has visible coverage. It logs elapsed time through two animation frames after selection. This includes file transfer to the browser and parsing. It is a responsiveness check on one grid, not a frame rate or a bound on memory usage.

In local headless Chromium, the original prototype with one path per color timed out after 60 seconds on this case. Bounded paths reduced the wait to 2.7 seconds. Combining neighboring fills and suppressing subpixel lines on dense grids brought it below half a second on the same machine. The comparison covers one uniform grid that puts every cell in the same color bin. Irregular grids and slower devices can take longer. Measurements and exported values always use the full grid.
