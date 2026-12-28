"""Elevation profiles: resample a stitched line, look up heights in a DEM, and total the climb."""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import rasterio
import shapely
from pyproj import Transformer
from rasterio.windows import Window

from .geo import BRITISH_NATIONAL_GRID
from .paths import COPERNICUS_DIR, OS_TERRAIN_50_DIR

SAMPLE_SPACING_M = 25.0
POINTS_PER_WINDOW = 2000


@dataclass(frozen=True)
class Dem:
    """A height dataset, read through one or more GDAL virtual mosaics (one per native tile resolution)."""

    name: str
    label: str
    directory: Path
    mosaic_glob: str

    @property
    def mosaics(self) -> list[Path]:
        return sorted(self.directory.glob(self.mosaic_glob))


COPERNICUS_GLO30 = Dem("copernicus_glo30", "Copernicus GLO-30", COPERNICUS_DIR, "copernicus-glo30-*.vrt")
OS_TERRAIN_50 = Dem("os_terrain_50", "OS Terrain 50", OS_TERRAIN_50_DIR, "os-terrain-50.vrt")
DEMS = (COPERNICUS_GLO30, OS_TERRAIN_50)
RECOMMENDED_DEM = COPERNICUS_GLO30  # evidence in FINDINGS.md


@dataclass
class ResampledLine:
    """Points every ~25 m along a line in British National Grid metres, with distance along the line."""

    distances_m: np.ndarray
    eastings: np.ndarray
    northings: np.ndarray


def resample_line(bng_coords: list[tuple[float, float]], spacing_m: float = SAMPLE_SPACING_M) -> ResampledLine:
    line = shapely.LineString(bng_coords)
    distances = np.append(np.arange(0.0, line.length, spacing_m), line.length)
    points = shapely.line_interpolate_point(line, distances)
    xy = shapely.get_coordinates(points)
    return ResampledLine(distances_m=distances, eastings=xy[:, 0], northings=xy[:, 1])


class DemSampler:
    """Bilinear height lookup from a DEM. Each point is read from the first mosaic that has a height for it.

    Copernicus tiles north of 50 degrees have coarser longitude spacing than those south of it. Mosaicking
    them together would resample (and blur) one set, so each resolution gets its own mosaic.
    """

    def __init__(self, dem: Dem):
        if not dem.mosaics:
            raise FileNotFoundError(f"No {dem.label} mosaic in {dem.directory}: run `uv run spike download-dem`.")
        self.mosaics = [_MosaicSampler(path) for path in dem.mosaics]

    def sample(self, eastings: np.ndarray, northings: np.ndarray) -> np.ndarray:
        eastings, northings = np.asarray(eastings), np.asarray(northings)
        heights = np.full(len(eastings), np.nan)
        for mosaic in self.mosaics:
            missing = np.isnan(heights)
            if missing.any():
                heights[missing] = mosaic.sample(eastings[missing], northings[missing])
        return heights


class _MosaicSampler:
    """Reads one small window per batch of points and interpolates bilinearly between pixel centres."""

    def __init__(self, path: Path):
        self.dataset = rasterio.open(path)
        self.nodata = self.dataset.nodata
        self.from_bng = Transformer.from_crs(BRITISH_NATIONAL_GRID, self.dataset.crs, always_xy=True)

    def sample(self, eastings: np.ndarray, northings: np.ndarray) -> np.ndarray:
        xs, ys = (np.asarray(values) for values in self.from_bng.transform(eastings, northings))
        heights = np.empty(len(xs))
        for start in range(0, len(xs), POINTS_PER_WINDOW):
            batch = slice(start, start + POINTS_PER_WINDOW)
            heights[batch] = self._sample_batch(xs[batch], ys[batch])
        return heights

    def _sample_batch(self, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
        cols, rows = ~self.dataset.transform * (xs, ys)
        # Pixel centres sit at +0.5; shift so integer positions are pixel centres.
        cols, rows = np.asarray(cols) - 0.5, np.asarray(rows) - 0.5
        col_off, row_off = int(np.floor(cols.min())) - 1, int(np.floor(rows.min())) - 1
        width = int(np.ceil(cols.max())) - col_off + 2
        height = int(np.ceil(rows.max())) - row_off + 2
        window = Window(col_off, row_off, width, height)
        grid = self.dataset.read(1, window=window, boundless=True, fill_value=np.nan).astype("float64")
        if self.nodata is not None:
            grid[grid == self.nodata] = np.nan
        return _bilinear(grid, cols - col_off, rows - row_off)


def _bilinear(grid: np.ndarray, cols: np.ndarray, rows: np.ndarray) -> np.ndarray:
    col0, row0 = np.floor(cols).astype(int), np.floor(rows).astype(int)
    fx, fy = cols - col0, rows - row0
    top = grid[row0, col0] * (1 - fx) + grid[row0, col0 + 1] * fx
    bottom = grid[row0 + 1, col0] * (1 - fx) + grid[row0 + 1, col0 + 1] * fx
    return top * (1 - fy) + bottom * fy


def fill_missing_heights(heights: np.ndarray) -> tuple[np.ndarray, int]:
    """Linearly interpolate along the profile over DEM holes (e.g. a missing tile). Returns the count filled."""
    missing = np.isnan(heights)
    if not missing.any() or missing.all():
        return heights, int(missing.sum())
    indexes = np.arange(len(heights))
    filled = heights.copy()
    filled[missing] = np.interp(indexes[missing], indexes[~missing], heights[~missing])
    return filled, int(missing.sum())


# --- Totals and smoothing -------------------------------------------------------------------------


@dataclass(frozen=True)
class ClimbTotals:
    ascent_m: float
    descent_m: float
    min_m: float
    max_m: float


def climb_totals(heights: np.ndarray) -> ClimbTotals:
    steps = np.diff(heights)
    return ClimbTotals(
        ascent_m=float(steps[steps > 0].sum()),
        descent_m=float(-steps[steps < 0].sum()),
        min_m=float(heights.min()),
        max_m=float(heights.max()),
    )


def moving_average(heights: np.ndarray, window_samples: int) -> np.ndarray:
    """Centred moving average; the window shrinks at the ends so the profile keeps its length."""
    window_samples = min(window_samples, len(heights))  # np.convolve "same" grows the array if the window is longer
    if window_samples <= 1:
        return heights
    kernel = np.ones(window_samples)
    sums = np.convolve(heights, kernel, mode="same")
    counts = np.convolve(np.ones_like(heights), kernel, mode="same")
    return sums / counts


def hysteresis_climb(heights: np.ndarray, threshold_m: float) -> tuple[float, float]:
    """Ascent and descent counting only rises and falls bigger than threshold_m (ignores small wobbles)."""
    ascent = descent = 0.0
    reference = heights[0]
    for height in heights[1:]:
        change = height - reference
        if change >= threshold_m:
            ascent += change
            reference = height
        elif change <= -threshold_m:
            descent -= change
            reference = height
    return ascent, descent


@dataclass(frozen=True)
class SmoothingMethod:
    name: str
    window_samples: int = 1
    threshold_m: float = 0.0

    def totals(self, heights: np.ndarray) -> ClimbTotals:
        smoothed = moving_average(heights, self.window_samples)
        if self.threshold_m <= 0:
            return climb_totals(smoothed)
        ascent, descent = hysteresis_climb(smoothed, self.threshold_m)
        return ClimbTotals(ascent, descent, float(smoothed.min()), float(smoothed.max()))


SMOOTHING_METHODS = [
    SmoothingMethod("raw"),
    SmoothingMethod("moving average 75 m", window_samples=3),
    SmoothingMethod("moving average 125 m", window_samples=5),
    SmoothingMethod("moving average 225 m", window_samples=9),
    SmoothingMethod("threshold 1 m", threshold_m=1.0),
    SmoothingMethod("threshold 2 m", threshold_m=2.0),
    SmoothingMethod("threshold 3 m", threshold_m=3.0),
    SmoothingMethod("threshold 5 m", threshold_m=5.0),
    SmoothingMethod("threshold 10 m", threshold_m=10.0),
    SmoothingMethod("moving average 75 m + threshold 1 m", window_samples=3, threshold_m=1.0),
    SmoothingMethod("moving average 125 m + threshold 2 m", window_samples=5, threshold_m=2.0),
]
RECOMMENDED_SMOOTHING = next(m for m in SMOOTHING_METHODS if m.name == "threshold 3 m")  # evidence in FINDINGS.md
