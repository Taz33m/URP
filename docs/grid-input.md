# Open a structured grid

Use a plain-text 2D PLOT3D file (`.p2dfmt`). The browser reads the file locally. To try a small example, save this as `two-cells.p2dfmt` and open it in the viewer.

```text
1
3 2
0 1 3
0 1 3
0 0 0
1 1 1
```

The two cells share a vertical edge at x = 1. Their areas are 1 and 2 square units. To check the same file from the repository root after installing the Node dependencies, run `npm run --silent inspect -- two-cells.p2dfmt > cells.csv`.

## File layout

1. An optional line containing the number of blocks, always `1`.
2. One line with two integer vertex counts, `ni nj`. Each must be at least 2. The grid may contain at most 500,000 vertices.
3. Exactly `ni × nj` x values followed by the same number of y values. Within each block, i varies fastest. The zero-based index of vertex (i, j) is `j * ni + i`.

Separate values with whitespace. Coordinate lines can wrap anywhere. Decimal values, including E and Fortran D exponents, must fit in double precision. Keep the file at or below 32 MiB. Decompress archives first. Omit comments, solution fields, z coordinates and blanking masks.

## Convert a CGNS mesh locally

Use Python 3.11 with NumPy and VTK. The repository's backend environment already includes both. To use a separate environment and reproduce the bundled grid, run these commands from the repository root.

```sh
python3.11 -m venv .venv
. .venv/bin/activate
python -m pip install numpy==1.26.3 vtk==9.3.0
python scripts/convert_grid.py public/data/n0012_449-129.cgns n0012.p2dfmt
cmp n0012.p2dfmt public/data/n0012.p2dfmt
python -m unittest discover -s tests -p test_convert_grid.py
```

For your own mesh, replace the two paths in the conversion command. Choose a distinct destination. The command replaces any existing output file. Only the planar coordinates and grid dimensions are exported.

The converter accepts one structured zone in one base at a single time step. Use either an axis-aligned 2D grid or a stack of identical planes. For a stack, one physical coordinate must be constant within each layer and increase or decrease strictly across the layers. Both in-plane coordinates must match exactly at every corresponding vertex. If several projections satisfy those conditions, as with a Cartesian box, export the intended plane separately. The converter rejects blanked grids, unstructured meshes, multiple zones and incomplete data.

## Bundled NACA 0012 grid

The [source CGNS](../public/data/n0012_449-129.cgns) has dimensions 2 × 449 × 129. VTK may report an older CGNS version when reading it. The two layers at y = 0 and y = −1 share every x and z coordinate. The [converted file](../public/data/n0012.p2dfmt) uses x and z as its two coordinate blocks, preserving all 57,921 vertex pairs in double precision. The first grid index follows the wake and airfoil surface. The second runs toward the far field.

The [Turbulence Modeling Resource](https://tmbwg.github.io/turbmodels/naca0012_grids.html) describes the structured C-grid and its nested resolutions. To try the public 113 × 33 and 225 × 65 meshes, run `python scripts/validation-inputs.py /tmp/urp-grids` and open the corresponding `n0012_*.p2dfmt` files. This downloads and verifies the five validation inputs. The two smaller NACA 0012 grids match every fourth and every second vertex, respectively, along each axis of the bundled grid to within 6 × 10⁻¹³ coordinate units.
