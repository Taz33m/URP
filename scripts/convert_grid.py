#!/usr/bin/env python3
"""Convert one planar or axis-aligned extruded CGNS zone to 2D ASCII PLOT3D."""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from vtkmodules.util.numpy_support import vtk_to_numpy
from vtkmodules.vtkCommonDataModel import vtkMultiBlockDataSet, vtkStructuredGrid
from vtkmodules.vtkCommonExecutionModel import vtkStreamingDemandDrivenPipeline
from vtkmodules.vtkIOCGNSReader import vtkCGNSReader


MAX_VERTICES = 500_000


def single_zone(data) -> vtkStructuredGrid:
    # Do not skip empty blocks. They may indicate a zone that failed to load.
    while isinstance(data, vtkMultiBlockDataSet):
        if data.GetNumberOfBlocks() != 1:
            raise ValueError("Expected exactly one structured CGNS zone.")
        data = data.GetBlock(0)
    if not isinstance(data, vtkStructuredGrid):
        raise ValueError("Expected a structured CGNS zone with a complete mesh.")
    return data


def read_cgns(source: Path) -> vtkStructuredGrid:
    if not source.is_file():
        raise ValueError(f"Cannot find input file {source}.")
    reader = vtkCGNSReader()
    errors = []
    for obj in (reader, reader.GetExecutive()):
        obj.AddObserver("ErrorEvent", lambda _, event: errors.append(event))
    if not reader.CanReadFile(str(source)):
        raise ValueError(f"VTK cannot read {source} as CGNS.")

    reader.SetFileName(str(source))
    reader.DoublePrecisionMeshOn()
    reader.DistributeBlocksOff()
    reader.UpdateInformation()
    if errors or reader.GetNumberOfBaseArrays() != 1:
        raise ValueError("Expected one readable CGNS base.")
    info = reader.GetOutputInformation(0)
    if info.Length(vtkStreamingDemandDrivenPipeline.TIME_STEPS()) > 1:
        raise ValueError("Export a single time step before converting.")

    reader.EnableAllBases()
    reader.GetFamilySelection().EnableAllArrays()
    reader.Update()
    if errors or reader.GetErrorCode():
        raise ValueError("VTK failed to load the complete CGNS mesh.")
    return single_zone(reader.GetOutput())


def project(zone: vtkStructuredGrid) -> np.ndarray:
    """Return (nj, ni, 2) coordinates, preserving the order of the retained axes."""
    dims = [0, 0, 0]
    zone.GetDimensions(dims)
    if min(dims) < 1 or dims.count(1) > 1 or zone.GetPoints() is None:
        raise ValueError("The mesh must have at least two dimensions with two or more vertices.")
    if zone.HasAnyBlankPoints() or zone.HasAnyBlankCells():
        raise ValueError("This PLOT3D format cannot preserve blanked points or cells.")
    points = vtk_to_numpy(zone.GetPoints().GetData())
    if points.shape != (dims[0] * dims[1] * dims[2], 3) or not np.isfinite(points).all():
        raise ValueError("Expected finite x, y and z coordinates at every vertex.")

    # VTK varies i fastest. Keep j before i in NumPy's row-major storage.
    mesh = points.reshape(*reversed(dims), 3)
    projections = []
    for axis, size in enumerate(mesh.shape[:3]):
        if 1 in dims and size != 1:
            continue  # A native 2D grid already identifies the missing index.
        layers = np.moveaxis(mesh, axis, 0)
        for normal in range(3):
            offsets = layers[:, 0, 0, normal]
            if not (np.all(offsets[1:] > offsets[:-1]) or np.all(offsets[1:] < offsets[:-1])):
                continue
            if not np.all(layers[..., normal] == offsets[:, None, None]):
                continue
            keep = [c for c in range(3) if c != normal]
            if all(np.all(layers[1:, ..., c] == layers[0, ..., c]) for c in keep):
                projections.append((layers[0], keep))

    if not projections:
        raise ValueError("Expected an axis-aligned plane or identical planes at monotone offsets.")
    if len(projections) != 1:
        raise ValueError("Ambiguous projection. Export the intended 2D plane as its own zone.")
    plane, keep = projections[0]
    if plane.shape[0] * plane.shape[1] > MAX_VERTICES:
        raise ValueError("The viewer supports at most 500,000 vertices per plane.")
    return plane[..., keep]


def convert(source: Path, destination: Path) -> tuple[int, int]:
    if destination.exists() and destination.samefile(source):
        raise ValueError("Use a separate output file to preserve the CGNS input.")
    plane = project(read_cgns(source))
    nj, ni, _ = plane.shape
    with destination.open("w", encoding="ascii", newline="\n") as output:
        output.write(f"1\n{ni} {nj}\n")
        for component in range(2):
            values = plane[..., component].ravel()
            for start in range(0, values.size, 4):
                # Python float repr round-trips every finite binary64 value.
                output.write(" ".join(map(repr, values[start:start + 4].tolist())) + "\n")
    return ni, nj


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Input .cgns file")
    parser.add_argument("destination", type=Path, help="Output .p2dfmt file")
    args = parser.parse_args()
    try:
        ni, nj = convert(args.source, args.destination)
    except (ValueError, OSError) as error:
        parser.error(str(error))
    print(f"Wrote {ni} × {nj} vertices to {args.destination}")


if __name__ == "__main__":
    main()
