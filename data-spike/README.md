# Phase 0 data spike

Proves the data approach in [PLAN.md](../PLAN.md) (sections 1.3–1.5 and 1.7, Phase 0) on the 9 pilot routes, using real data. The write-up is in [FINDINGS.md](./FINDINGS.md). This is throwaway spike code: the production import jobs (Data track D1/D2) should be rebuilt from what it learned, not grown from it.

## What's here

| Path | What it is |
|---|---|
| `pilot-routes.json` | The 9 pilot routes: OSM relation ID, known variant relations, and official start and end points (used to orient the line). |
| `published-figures.json` | Official distances and published ascent figures, with sources, used for comparison. |
| `src/hiking_spike/` | The spike code. One module per step, run by `cli.py`. |
| `tests/` | Outside-in tests: stitching on small OSM fixtures, climb totals, place categories and distance along the route, and a check that the seed data matches its documented format. |
| `output/results/*.json` | Raw results from each step. |
| `output/report-tables.md` | The tables in FINDINGS.md, generated from the results. |
| `output/south-downs-way-places.md` | Places to stay within 2 km of the South Downs Way, for checking against what you know. |
| `output/seed/` | Seed data for the app track. Its format is documented in [`output/seed/README.md`](./output/seed/README.md). |

## Running it

Needs [uv](https://docs.astral.sh/uv/), [osmium-tool](https://osmcode.org/osmium-tool/) and GDAL's command-line tools (for `gdalbuildvrt`). On macOS:

```sh
brew install osmium-tool gdal
cd data-spike
uv sync
uv run spike all          # every step, in order (about 4 minutes after the downloads)
uv run pytest             # tests
uv run ruff check --fix   # lint (rules in pyproject.toml)
uv run ruff format        # format
```

CI (`.github/workflows/python.yml`) runs `ruff check`, `ruff format --check` and `pytest` on every PR that touches `data-spike/`.

Downloads go to `~/.cache/hiking-data/` (override with `HIKING_DATA_CACHE`), outside the repo: about 2.3 GB of OSM data, 1 GB of Copernicus tiles and 0.7 GB of OS Terrain 50.

The steps can also be run one at a time with `uv run spike <step>`:

| Step | What it does | Time |
|---|---|---|
| `download-osm` | Geofabrik `united-kingdom-latest.osm.pbf` (2.3 GB). Geofabrik no longer publishes a separate Great Britain extract. | ~6 min |
| `extract` | osmium: the pilot relations with everything they reference, every UK hiking/foot route relation, and every UK object in a PLAN 1.5 place category. | 51 s |
| `stitch` | Joins each pilot route into lines with both stitching strategies and records structure, gaps, ferries, variants and distance. | 2 s |
| `download-dem` | Copernicus GLO-30 tiles covering the pilot routes (public AWS bucket, no auth) and OS Terrain 50 (OS Data Hub downloads API), then builds a GDAL virtual mosaic for each. | ~3 min |
| `elevation` | Samples every stitched line every 25 m from both DEMs and totals the climb with each smoothing method. | 9 s |
| `places` | Counts places within 1, 2 and 5 km of each route, writes the South Downs Way list and the places seed sample. | 35 s |
| `seed` | Writes `output/seed/`. | 2 s |
| `volumes` | UK-wide counts, stitches every UK route relation, and measures real SQLite databases for `places-gb` and the route rows. | 30 s |
| `report` | Regenerates `output/report-tables.md`. | 3 s |

Data © OpenStreetMap contributors (ODbL). Copernicus DEM GLO-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA. OS Terrain 50 contains OS data © Crown copyright and database right 2026 (Open Government Licence).
