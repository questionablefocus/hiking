"""Fetch the two height datasets for the pilot routes and mosaic each one, so it can be read as one raster."""

import math
import subprocess
import urllib.error
import urllib.request
import zipfile
from collections import defaultdict
from collections.abc import Iterable
from pathlib import Path

import rasterio

from .artifacts import read_results
from .download import download
from .paths import COPERNICUS_DIR, OS_TERRAIN_50_DIR, OS_TERRAIN_50_TILES_DIR, OS_TERRAIN_50_ZIP

OS_TERRAIN_50_URL = (
    "https://api.os.uk/downloads/v1/products/Terrain50/downloads?area=GB&format=ASCII+Grid+and+GML+%28Grid%29&redirect"
)
COPERNICUS_BUCKET_URL = "https://copernicus-dem-30m.s3.amazonaws.com"


def download_dems() -> None:
    """Both DEMs for the stitched pilot routes, each as one GDAL virtual mosaic."""
    download_copernicus_tiles(result["bbox"] for result in read_results("routes"))
    download_os_terrain_50()
    build_dem_mosaics()


def build_dem_mosaics() -> None:
    # Copernicus longitude spacing depends on latitude (1" below 50 degrees N, 1.5" up to 60, 2" above), so
    # tiles are mosaicked per pixel width: mixing them would resample, and blur, one group.
    for stale in COPERNICUS_DIR.glob("copernicus-glo30*.vrt"):
        stale.unlink()
    tiles_by_width = defaultdict(list)
    for tile in sorted(COPERNICUS_DIR.glob("Copernicus_*.tif")):
        with rasterio.open(tile) as dataset:
            tiles_by_width[dataset.width].append(tile)
    for width, tiles in tiles_by_width.items():
        _build_vrt(COPERNICUS_DIR / f"copernicus-glo30-{width}px.vrt", tiles, ["-vrtnodata", "-32767"])
    # The .asc tiles carry no CRS, and all-integer tiles would otherwise be read as Int32 and skipped.
    _build_vrt(
        OS_TERRAIN_50_DIR / "os-terrain-50.vrt",
        sorted(OS_TERRAIN_50_TILES_DIR.glob("*.asc")),
        ["-a_srs", "EPSG:27700", "-oo", "DATATYPE=Float32", "-vrtnodata", "-32767"],
    )


def _build_vrt(target: Path, sources: list[Path], options: list[str]) -> None:
    file_list = target.with_suffix(".txt")
    file_list.write_text("\n".join(str(source) for source in sources))
    subprocess.run(
        ["gdalbuildvrt", "-q", "-overwrite", *options, "-input_file_list", str(file_list), str(target)], check=True
    )


def download_os_terrain_50() -> None:
    download(OS_TERRAIN_50_URL, OS_TERRAIN_50_ZIP)
    _unpack_os_terrain_50_tiles()


def download_copernicus_tiles(bboxes: Iterable[tuple[float, float, float, float]]) -> list[Path]:
    """Download the 1x1 degree GLO-30 tiles that cover the given (min_lon, min_lat, max_lon, max_lat) boxes.

    Tiles that are all sea don't exist in the bucket (it answers 403 or 404); those are skipped.
    Any other failure stops the run, so a flaky connection can't silently leave a hole in the DEM.
    """
    tiles = []
    for name in sorted({name for bbox in bboxes for name in copernicus_tile_names(bbox)}):
        target = COPERNICUS_DIR / f"{name}.tif"
        url = f"{COPERNICUS_BUCKET_URL}/{name}/{name}.tif"
        if not target.exists() and not _remote_file_exists(url):
            print(f"  no tile {name} (all sea)")
            continue
        download(url, target)
        tiles.append(target)
    return tiles


def _remote_file_exists(url: str) -> bool:
    try:
        urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=30).close()
    except urllib.error.HTTPError as error:
        if error.code in (403, 404):
            return False
        raise
    return True


def copernicus_tile_names(bbox: tuple[float, float, float, float]) -> list[str]:
    min_lon, min_lat, max_lon, max_lat = bbox
    names = []
    for lat in range(math.floor(min_lat), math.floor(max_lat) + 1):
        for lon in range(math.floor(min_lon), math.floor(max_lon) + 1):
            lat_part = f"{'N' if lat >= 0 else 'S'}{abs(lat):02d}_00"
            lon_part = f"{'E' if lon >= 0 else 'W'}{abs(lon):03d}_00"
            names.append(f"Copernicus_DSM_COG_10_{lat_part}_{lon_part}_DEM")
    return names


def _unpack_os_terrain_50_tiles() -> None:
    """The GB zip holds one zip per 100 km square, each holding 10 km .asc tiles. Flatten them into one folder."""
    OS_TERRAIN_50_TILES_DIR.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OS_TERRAIN_50_ZIP) as outer:
        for inner_name in outer.namelist():
            if not inner_name.lower().endswith(".zip"):
                continue
            with outer.open(inner_name) as inner_file, zipfile.ZipFile(inner_file) as inner:
                for tile_name in inner.namelist():
                    if tile_name.lower().endswith(".asc"):
                        target = OS_TERRAIN_50_TILES_DIR / Path(tile_name).name.lower()
                        if not target.exists():
                            target.write_bytes(inner.read(tile_name))
