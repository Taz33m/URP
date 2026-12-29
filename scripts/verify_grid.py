#!/usr/bin/env python3
"""Compare an all-cell CSV against VTK on the bundled CGNS or a 2D PLOT3D grid."""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

import numpy as np
import vtk
from vtk.util.numpy_support import vtk_to_numpy


def read_plane(source: Path, fold: bool):
    if not source.is_file():
        raise ValueError(f"Missing grid {source}")
    if source.suffix.lower() == ".cgns":
        reader = vtk.vtkCGNSReader()
        reader.SetFileName(str(source))
        reader.DoublePrecisionMeshOn()
        reader.Update()
        zone = reader.GetOutput()
        for _ in range(2):
            if not isinstance(zone, vtk.vtkMultiBlockDataSet) or zone.GetNumberOfBlocks() != 1:
                raise ValueError("Expected the bundled single-zone CGNS")
            zone = zone.GetBlock(0)
        dims = [0, 0, 0]
        if isinstance(zone, vtk.vtkStructuredGrid):
            zone.GetDimensions(dims)
        if dims != [2, 449, 129]:
            raise ValueError("Expected the bundled 2 × 449 × 129 CGNS")
        # Extract the y=0 face, keeping VTK's native quad connectivity.
        face = vtk.vtkExtractGrid()
        face.SetInputData(zone)
        face.SetVOI(0, 0, 0, 448, 0, 128)
        face.Update()
        grid = face.GetOutput()
        ni, nj = dims[1:]
        axes = [0, 2]
        if fold:
            points = grid.GetPoints()
            a = (56 - 1) * ni + (303 - 1)
            c = a + ni + 1
            points.SetPoint(c, 0.67 * np.array(points.GetPoint(a)) + 0.33 * np.array(points.GetPoint(c)))
            points.Modified()
    else:
        if fold:
            raise ValueError("--fold-example requires the bundled CGNS")
        # Limit the dimensions before handing a grid header to the native reader.
        with source.open(encoding="ascii") as stream:
            if stream.readline().strip() != "1":
                raise ValueError("Expected a PLOT3D block count of 1 on the first line")
            ni, nj = map(int, stream.readline().split())
            if min(ni, nj) < 2 or ni * nj > 500_000:
                raise ValueError("Expected dimensions ≥ 2 and at most 500,000 vertices")
            if sum(len(line.split()) for line in stream) != 2 * ni * nj:
                raise ValueError("Expected exactly two coordinate arrays")
        reader = vtk.vtkMultiBlockPLOT3DReader()
        reader.SetXYZFileName(str(source))
        reader.MultiGridOn()
        reader.TwoDimensionalGeometryOn()
        reader.DoublePrecisionOn()
        reader.BinaryFileOff()
        reader.HasByteCountOff()
        reader.Update()
        output = reader.GetOutput()
        if reader.GetErrorCode() or output.GetNumberOfBlocks() != 1 or not output.GetBlock(0):
            raise ValueError("Expected formatted 2D PLOT3D with a one-block header")
        grid = output.GetBlock(0)
        dims = [0, 0, 0]
        grid.GetDimensions(dims)
        if dims != [ni, nj, 1]:
            raise ValueError("VTK dimensions do not match the PLOT3D header")
        axes = [0, 1]
    if min(ni, nj) < 2 or grid.GetNumberOfCells() != (ni - 1) * (nj - 1):
        raise ValueError("Expected a rectangular array of quads")
    points = vtk_to_numpy(grid.GetPoints().GetData())
    if points.dtype != np.float64 or not np.isfinite(points).all():
        raise ValueError("Expected finite double-precision points")
    return grid, points[:, axes].reshape(nj, ni, 2)


def signed_corners(xy: np.ndarray):
    """Evaluate VTK's bilinear interpolation derivatives in the fixed world plane."""
    corners = np.stack([xy[:-1, :-1], xy[:-1, 1:], xy[1:, 1:], xy[1:, :-1]], axis=2)
    basis = np.empty((4, 8))
    for k, (u, v) in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        vtk.vtkQuad.InterpolationDerivs((u, v, 0), basis[k])
    jac = basis.reshape(4, 2, 4) @ corners.reshape(-1, 1, 4, 2)
    det = np.cross(jac[:, :, 0], jac[:, :, 1])
    lengths = np.linalg.norm(jac, axis=-1)
    collapsed = np.any(lengths == 0, axis=(1, 2))
    lo, hi = det.min(axis=1), det.max(axis=1)
    balance = np.count_nonzero(lo > 0) - np.count_nonzero(hi < 0)
    orientation = 1 if balance >= 0 else -1
    opposite = hi < 0 if orientation > 0 else lo > 0
    states = np.select(
        [(lo < 0) & (hi > 0), (lo == 0) | (hi == 0), opposite],
        ["folded", "degenerate", "reversed"],
        default="ok",
    )
    scale = lengths.prod(axis=-1)
    scores = np.divide(orientation * det, scale, out=np.zeros_like(det), where=scale != 0)
    scores[collapsed] = 0
    return states, scores.min(axis=1), collapsed, orientation, balance == 0


def reference(grid, xy: np.ndarray):
    quality = vtk.vtkMeshQuality()
    quality.SetInputData(grid)

    def measure(setter):
        setter()
        quality.Update()
        cells = quality.GetOutput().GetCellData()
        return vtk_to_numpy(cells.GetArray("Quality")).copy()

    area = measure(quality.SetQuadQualityMeasureToArea)
    scaled = measure(quality.SetQuadQualityMeasureToScaledJacobian)
    stretch = measure(quality.SetQuadQualityMeasureToEdgeRatio)
    states, signed, collapsed, orientation, ambiguous = signed_corners(xy)
    # VTK uses a cell-local normal. A reversed cell's signed minimum can be
    # minus the largest local value, which cannot be recovered by negating the minimum.
    if not all(np.isfinite(values).all() for values in (area, scaled, stretch, signed)):
        raise ValueError("Reference measurements exceed floating-point range")
    regular = states == "ok"
    if not np.allclose(signed[regular], scaled[regular], rtol=0, atol=1e-12):
        raise ValueError("VTK and the world-plane derivatives disagree on a regular cell")
    scaled[~regular] = signed[~regular]
    stretch[collapsed] = np.inf  # VTK uses a large finite sentinel.
    return (area, scaled, stretch), states, orientation, ambiguous


def compare(path: Path, width: int, metrics, states):
    n = len(states)
    seen = np.zeros(n, dtype=bool)
    actual = np.empty((3, n))
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.reader(stream)
        if next(rows, None) != ["i", "j", "area", "scaled", "stretch", "state"]:
            raise ValueError("Expected an all-cell CSV with i,j,area,scaled,stretch,state")
        for i, j, area, scaled, stretch, state in rows:
            i, j = int(i), int(j)
            k = (j - 1) * width + i - 1
            if not (1 <= i <= width and 0 <= k < n) or seen[k]:
                raise ValueError(f"Duplicate or invalid cell ({i},{j})")
            if state != states[k]:
                raise ValueError(f"Cell ({i},{j}) is {state}, expected {states[k]}")
            actual[:, k] = float(area), float(scaled), float(stretch)
            seen[k] = True
    if not seen.all():
        raise ValueError(f"Missing {n - seen.sum()} cells. Export all cells.")

    errors = {}
    for name, observed, expected in zip(["area", "scaled", "stretch"], actual, metrics):
        # Absolute tolerance for a bounded signed score. Relative for positives
        # spanning many orders of magnitude. Zeros and infinities must match.
        relative = name != "scaled"
        matches = np.isclose(
            observed, expected, rtol=1e-12 if relative else 0, atol=0 if relative else 1e-12
        )
        if not matches.all():
            k = np.flatnonzero(~matches)[0]
            raise ValueError(
                f"Cell ({k % width + 1},{k // width + 1}) {name} "
                f"is {observed[k]}, expected {expected[k]}"
            )
        mask = np.isfinite(expected) & (expected != 0) if relative else np.ones(n, bool)
        error = np.abs(observed[mask] - expected[mask])
        if relative:
            error /= np.abs(expected[mask])
        errors[name + ("_relative" if relative else "_absolute")] = error.max(initial=0)
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--csv", type=Path, help="Compare all rows. Omit for reference values only.")
    parser.add_argument(
        "--fold-example", action="store_true", help="Apply the 303,56 example to the CGNS face"
    )
    args = parser.parse_args()
    try:
        grid, xy = read_plane(args.source, args.fold_example)
        metrics, states, orientation, ambiguous = reference(grid, xy)
        area, scaled, stretch = metrics
        nj, ni = xy.shape[:2]
        result = {
            "source": str(args.source),
            "fold_example": args.fold_example,
            "vtk": vtk.__version__,
            "ni": ni,
            "nj": nj,
            "cells": len(states),
            "orientation": orientation,
            "ambiguous": ambiguous,
            "states": {state: int((states == state).sum()) for state in np.unique(states)},
            "min_area": area.min(),
            "max_area": area.max(),
            "min_scaled": scaled.min(),
            "max_stretch": "Infinity" if np.isinf(stretch).any() else stretch.max(),
        }
        if args.csv:
            result["max_errors"] = compare(args.csv, ni - 1, metrics, states)
        print(json.dumps(result, allow_nan=False))
    except (OSError, csv.Error, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
