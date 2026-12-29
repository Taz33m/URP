"""Headless tests for conversion, including a full check against the source CGNS."""

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from vtkmodules.util.numpy_support import numpy_to_vtk, vtk_to_numpy
from vtkmodules.vtkCommonCore import vtkPoints
from vtkmodules.vtkCommonDataModel import vtkMultiBlockDataSet, vtkStructuredGrid, vtkUnstructuredGrid

from scripts.convert_grid import convert, project, read_cgns, single_zone


DATA = Path(__file__).resolve().parents[1] / "public" / "data"


def structured(coords):
    """Build a structured grid from (k, j, i, xyz) coordinates."""
    grid = vtkStructuredGrid()
    grid.SetDimensions(*reversed(coords.shape[:3]))
    points = vtkPoints()
    points.SetData(numpy_to_vtk(coords.reshape(-1, 3), deep=True))
    grid.SetPoints(points)
    return grid


def prism():
    k, j, i = np.indices((3, 2, 4), dtype=float)
    return np.stack((i + 0.25 * j, -k, j + i * i), axis=-1)


class TestConverter(unittest.TestCase):
    def test_planar_and_extruded_grids_keep_index_and_coordinate_order(self):
        coords = prism()
        expected = coords[0, :, :, ::2]
        for axis in range(3):
            for layers in (coords, coords[:1]):
                with self.subTest(axis=axis, layers=len(layers)):
                    grid = structured(np.moveaxis(layers, 0, axis))
                    np.testing.assert_array_equal(project(grid), expected)
        xy = coords[..., [0, 2, 1]]
        np.testing.assert_array_equal(project(structured(xy)), expected)

    def test_no_lost_vertices_in_intermediate_layers(self):
        for component in range(3):
            coords = prism()
            coords[1, -1, -1, component] += 1e-13
            with self.subTest(component=component), self.assertRaisesRegex(ValueError, "identical"):
                project(structured(coords))

    def test_rejects_collapsed_or_reversing_layers(self):
        for offsets in ([0, 0, 1], [0, 1, 0.5]):
            coords = prism()
            coords[..., 1] = np.array(offsets)[:, None, None]
            with self.subTest(offsets=offsets), self.assertRaisesRegex(ValueError, "monotone"):
                project(structured(coords))

    def test_rejects_ambiguous_cartesian_volume(self):
        coords = np.moveaxis(np.indices((2, 3, 4), dtype=float), 0, -1)
        with self.assertRaisesRegex(ValueError, "Ambiguous"):
            project(structured(coords))

    def test_rejects_nonfinite_incomplete_and_blanked_grids(self):
        coords = prism()
        coords[2, 0, -1, 2] = np.nan
        with self.assertRaisesRegex(ValueError, "finite"):
            project(structured(coords))
        with self.assertRaisesRegex(ValueError, "two dimensions"):
            project(structured(coords[:1, :1]))
        hidden = structured(prism())
        hidden.BlankCell(0)
        with self.assertRaisesRegex(ValueError, "blanked"):
            project(hidden)

    def test_rejects_missing_empty_multiple_or_unstructured_zones(self):
        base = vtkMultiBlockDataSet()
        root = vtkMultiBlockDataSet()
        root.SetBlock(0, base)
        with self.assertRaisesRegex(ValueError, "one structured"):
            single_zone(root)
        zone = structured(prism())
        base.SetBlock(0, zone)
        self.assertIs(single_zone(root), zone)
        for other in (zone, None):
            base.SetBlock(1, other)
            with self.assertRaisesRegex(ValueError, "one structured"):
                single_zone(root)
        with self.assertRaisesRegex(ValueError, "structured CGNS"):
            single_zone(vtkUnstructuredGrid())

    def test_rejects_invalid_input_without_overwriting_files(self):
        with TemporaryDirectory() as temp:
            source = Path(temp) / "invalid.cgns"
            source.write_text("not a grid")
            with self.assertRaisesRegex(ValueError, "separate output"):
                convert(source, source)
            destination = Path(temp) / "out.p2dfmt"
            with self.assertRaisesRegex(ValueError, "cannot read"):
                convert(source, destination)
            self.assertFalse(destination.exists())

    def test_bundled_grid_is_reproducible_and_preserves_both_planes(self):
        source = DATA / "n0012_449-129.cgns"
        with TemporaryDirectory() as temp:
            out = Path(temp) / "grid.p2dfmt"
            self.assertEqual(convert(source, out), (449, 129))
            self.assertEqual(out.read_bytes(), (DATA / "n0012.p2dfmt").read_bytes())
            words = out.read_text().split()
        self.assertEqual(words[:3], ["1", "449", "129"])
        result = np.array(words[3:], dtype=np.float64).reshape(2, -1).T
        points = vtk_to_numpy(read_cgns(source).GetPoints().GetData())
        np.testing.assert_array_equal(result, points[::2, ::2])
        np.testing.assert_array_equal(result, points[1::2, ::2])


if __name__ == "__main__":
    unittest.main()
