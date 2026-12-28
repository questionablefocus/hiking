import os
from pathlib import Path

SPIKE_ROOT = Path(__file__).resolve().parents[2]
CACHE_DIR = Path(os.environ.get("HIKING_DATA_CACHE", Path.home() / ".cache" / "hiking-data"))

PILOT_ROUTES_CONFIG = SPIKE_ROOT / "pilot-routes.json"
PUBLISHED_FIGURES = SPIKE_ROOT / "published-figures.json"

OUTPUT_DIR = SPIKE_ROOT / "output"
RESULTS_DIR = OUTPUT_DIR / "results"
SEED_DIR = OUTPUT_DIR / "seed"

OSM_DIR = CACHE_DIR / "osm"
UK_PBF = OSM_DIR / "united-kingdom-latest.osm.pbf"
PILOT_ROUTES_PBF = OSM_DIR / "pilot-routes.osm.pbf"
UK_ROUTE_RELATIONS_PBF = OSM_DIR / "uk-route-relations.osm.pbf"
UK_PLACES_PBF = OSM_DIR / "uk-places.osm.pbf"

COPERNICUS_DIR = CACHE_DIR / "copernicus-glo30"
OS_TERRAIN_50_DIR = CACHE_DIR / "os-terrain-50"
OS_TERRAIN_50_ZIP = OS_TERRAIN_50_DIR / "terr50_gagg_gb.zip"
OS_TERRAIN_50_TILES_DIR = OS_TERRAIN_50_DIR / "asc"

WORK_DIR = CACHE_DIR / "work"
STITCHED_ROUTES_DIR = WORK_DIR / "stitched"
PROFILES_DIR = WORK_DIR / "profiles"
