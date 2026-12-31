"""Copernicus GLO-30 heights: fetch the 1x1 degree tiles a run needs, mosaic them, and look up heights.

Copernicus longitude spacing depends on latitude (1" below 50 degrees N, 1.5" up to 60, 2" above). Tiles are
mosaicked per pixel width, because mixing them would resample, and blur, one group
(docs/research/phase-0-spike-findings.md §3).
"""

import math
import subprocess
from collections import defaultdict
from collections.abc import Callable, Iterable, Sequence
from itertools import pairwise
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.windows import Window

from .download import download
from .http_fetch import RetryableFetchError, curl_status, with_retries
from .osm_model import LonLat

COPERNICUS_BUCKET_URL = "https://copernicus-dem-30m.s3.amazonaws.com"
MOSAIC_GLOB = "copernicus-glo30-*px.vrt"
SEA_TILES_FILE = "sea-tiles.txt"
POINTS_PER_WINDOW = 2000
TILE_EDGE_MARGIN_DEGREES = 0.001  # about 100 m: a few pixels, more than a bilinear lookup reaches

BoundingBox = tuple[float, float, float, float]  # min_lon, min_lat, max_lon, max_lat


def prepare_copernicus_mosaics(tile_names: Iterable[str], tiles_dir: Path) -> list[Path]:
    """Download the tiles (once; they never change) and build one mosaic per resolution."""
    tiles = download_copernicus_tiles(tile_names, tiles_dir)
    return build_mosaics(tiles, tiles_dir)


def download_copernicus_tiles(tile_names: Iterable[str], tiles_dir: Path) -> list[Path]:
    """Tiles that are all sea don't exist in the bucket (it answers 403 or 404) and are skipped; they're listed
    in sea-tiles.txt so later runs don't ask again. Any other failure stops the run, so a flaky connection can't
    silently leave a hole in the heights."""
    sea_tiles_file = tiles_dir / SEA_TILES_FILE
    sea_tiles = set(sea_tiles_file.read_text().split()) if sea_tiles_file.exists() else set()
    tiles = []
    for name in sorted(set(tile_names)):
        target = tiles_dir / f"{name}.tif"
        url = f"{COPERNICUS_BUCKET_URL}/{name}/{name}.tif"
        if name in sea_tiles or (not target.exists() and not _remote_file_exists(url)):
            sea_tiles.add(name)
            continue
        tiles.append(download(url, target))
    tiles_dir.mkdir(parents=True, exist_ok=True)
    sea_tiles_file.write_text("".join(f"{name}\n" for name in sorted(sea_tiles)))
    return tiles


def copernicus_tiles_along(lines: Iterable[Sequence[LonLat]]) -> set[str]:
    """The tiles the lines pass through, not every tile in their bounding boxes: a 4,000 km trail's box covers
    hundreds of tiles its line never enters (docs/research/d6-spike-findings.md §4). Each segment adds the tiles of
    its own box, which holds every tile it crosses. The box is grown by TILE_EDGE_MARGIN_DEGREES, so a line running
    along a tile's edge also gets the neighbour its bilinear lookups read from."""
    names: set[str] = set()
    for coords in lines:
        segments = pairwise(coords) if len(coords) > 1 else [(coords[0], coords[0])]
        for (lon1, lat1), (lon2, lat2) in segments:
            box = (min(lon1, lon2), min(lat1, lat2), max(lon1, lon2), max(lat1, lat2))
            names.update(copernicus_tile_names(_grown(box, TILE_EDGE_MARGIN_DEGREES)))
    return names


def _grown(bbox: BoundingBox, margin: float) -> BoundingBox:
    min_lon, min_lat, max_lon, max_lat = bbox
    return min_lon - margin, min_lat - margin, max_lon + margin, max_lat + margin


def copernicus_tile_names(bbox: BoundingBox) -> list[str]:
    min_lon, min_lat, max_lon, max_lat = bbox
    names = []
    for lat in range(math.floor(min_lat), math.floor(max_lat) + 1):
        for lon in range(math.floor(min_lon), math.floor(max_lon) + 1):
            lat_part = f"{'N' if lat >= 0 else 'S'}{abs(lat):02d}_00"
            lon_part = f"{'E' if lon >= 0 else 'W'}{abs(lon):03d}_00"
            names.append(f"Copernicus_DSM_COG_10_{lat_part}_{lon_part}_DEM")
    return names


def _remote_file_exists(url: str, fetch_status: Callable[[str], int] | None = None) -> bool:
    """Whether the bucket has the file: 403 or 404 means it doesn't (an all-sea tile). A failed connection or a
    server error is retried; any other answer stops the run."""
    check_status = fetch_status or curl_status

    def exists() -> bool:
        status = check_status(url)
        if status in (403, 404):
            return False
        if 200 <= status < 300:
            return True
        if status >= 500:
            raise RetryableFetchError(f"{url} answered {status}")
        raise RuntimeError(f"{url} answered {status}")

    return with_retries(exists, url)


def build_mosaics(tiles: list[Path], mosaics_dir: Path) -> list[Path]:
    """One GDAL virtual mosaic per tile width, so every tile is read at its native resolution."""
    for stale in mosaics_dir.glob(MOSAIC_GLOB):
        stale.unlink()
    tiles_by_width: dict[int, list[Path]] = defaultdict(list)
    for tile in sorted(tiles):
        with rasterio.open(tile) as dataset:
            tiles_by_width[dataset.width].append(tile)
    mosaics = []
    for width, group in sorted(tiles_by_width.items()):
        mosaic = mosaics_dir / f"copernicus-glo30-{width}px.vrt"
        file_list = mosaic.with_suffix(".txt")
        file_list.write_text("\n".join(str(tile) for tile in group))
        subprocess.run(
            [
                "gdalbuildvrt",
                "-q",
                "-overwrite",
                "-vrtnodata",
                "-32767",
                "-input_file_list",
                str(file_list),
                str(mosaic),
            ],
            check=True,
        )
        mosaics.append(mosaic)
    return mosaics


class DemSampler:
    """Bilinear height lookup by lon/lat. Each point is read from the first mosaic that has a height for it."""

    def __init__(self, mosaics: list[Path]):
        if not mosaics:
            raise FileNotFoundError("No height mosaics: download the Copernicus tiles first.")
        self.mosaics = [_MosaicSampler(path) for path in mosaics]

    def close(self) -> None:
        for mosaic in self.mosaics:
            mosaic.close()

    def __enter__(self) -> "DemSampler":
        return self

    def __exit__(self, *_) -> None:
        self.close()

    def sample(self, lons: np.ndarray, lats: np.ndarray) -> np.ndarray:
        """Heights in metres, NaN where no mosaic has data."""
        lons, lats = np.asarray(lons), np.asarray(lats)
        heights = np.full(len(lons), np.nan)
        for mosaic in self.mosaics:
            missing = np.isnan(heights)
            if missing.any():
                heights[missing] = mosaic.sample(lons[missing], lats[missing])
        return heights


class _MosaicSampler:
    """Reads one small window per batch of points and interpolates bilinearly between pixel centres."""

    def __init__(self, path: Path):
        self.dataset = rasterio.open(path)
        self.nodata = self.dataset.nodata
        self.from_lonlat = Transformer.from_crs("EPSG:4326", self.dataset.crs, always_xy=True)

    def close(self) -> None:
        self.dataset.close()

    def __enter__(self) -> "_MosaicSampler":
        return self

    def __exit__(self, *_) -> None:
        self.close()

    def sample(self, lons: np.ndarray, lats: np.ndarray) -> np.ndarray:
        xs, ys = (np.asarray(values) for values in self.from_lonlat.transform(lons, lats))
        heights = np.empty(len(xs))
        for start in range(0, len(xs), POINTS_PER_WINDOW):
            batch = slice(start, start + POINTS_PER_WINDOW)
            heights[batch] = self._sample_batch(xs[batch], ys[batch])
        return heights

    def _sample_batch(self, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
        cols, rows = ~self.dataset.transform @ (xs, ys)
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
    corners = np.stack(
        [grid[row0, col0], grid[row0, col0 + 1], grid[row0 + 1, col0], grid[row0 + 1, col0 + 1]],
        axis=0,
    )
    weights = np.stack(
        [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy],
        axis=0,
    )
    valid = ~np.isnan(corners)
    # Exact bilinear when every corner with non-zero weight is valid (avoids 0.0 * NaN).
    all_needed_valid = (valid | (weights == 0)).all(axis=0)
    safe_corners = np.where(valid, corners, 0.0)
    exact = (safe_corners * weights).sum(axis=0)
    # When 1-3 corners are valid (e.g. on a mosaic seam or coastline), fall back to the nearest valid corner.
    d2 = np.stack(
        [fx**2 + fy**2, (1 - fx) ** 2 + fy**2, fx**2 + (1 - fy) ** 2, (1 - fx) ** 2 + (1 - fy) ** 2],
        axis=0,
    )
    nearest_idx = np.argmin(np.where(valid, d2, np.inf), axis=0)
    nearest = corners[nearest_idx, np.arange(len(cols))]
    return np.where(all_needed_valid, exact, np.where(valid.any(axis=0), nearest, np.nan))
