# Routes pipeline

The route import job (PLAN Data track D1): OSM route relations → continuous lines → walking distance → Copernicus elevation profile → `core.routes` rows and R2 objects. It's the production version of the route code in [`data-spike/`](../../data-spike/), following [`data-spike/FINDINGS.md`](../../data-spike/FINDINGS.md) §7.

## Layout

| Module | What it does |
|---|---|
| `osm_model.py` | Reads ways (with node locations) and relations from an OSM file. |
| `extract.py` | Cuts a country extract down to the run's relations with `osmium getid`. |
| `download.py` | Cached downloads, checked against the server's published md5. |
| `stitching.py` | Joins a relation's ways into walkable pieces in walking order, with holes and ferries as typed gaps. |
| `geo.py` | Geodesic distances, and a UTM projection for working in metres. |
| `dem.py` | Copernicus GLO-30 tiles: download, mosaic per resolution, bilinear height lookup. |
| `elevation.py` | The 25 m profile and the 3 m climb rule. |

## Development

Needs [uv](https://docs.astral.sh/uv/). The tests use small OSM fixtures and a synthetic DEM, so they need no downloads.

```sh
cd pipelines/routes
uv sync
uv run pytest             # tests
uv run ruff check --fix   # lint
uv run ruff format        # format
```

CI (`.github/workflows/routes-pipeline.yml`) runs `ruff check`, `ruff format --check` and `pytest` on every PR that touches `pipelines/routes/`.
