# Phase 0 data spike

Proves the data approach in [PLAN.md](../PLAN.md) (sections 1.3–1.5 and 1.7, Phase 0) on the 9 pilot routes, using real data. The write-up will be in `FINDINGS.md` (the last PR in this series). This is throwaway spike code: the production import jobs (Data track D1/D2) should be rebuilt from what it learned, not grown from it.

## What's here

| Path | What it is |
|---|---|
| `pilot-routes.json` | The 9 pilot routes: OSM relation ID, known variant relations, and official start and end points (used to orient the line). |
| `published-figures.json` | Official distances and published ascent figures, with sources, used for comparison. |
| `src/hiking_spike/` | The spike code. One module per step, run by `cli.py`. |
| `tests/` | Outside-in tests: stitching on small OSM fixtures, and climb totals. |

## Running it

Needs [uv](https://docs.astral.sh/uv/), [osmium-tool](https://osmcode.org/osmium-tool/) and GDAL's command-line tools (for `gdalbuildvrt`). On macOS:

```sh
brew install osmium-tool gdal
cd data-spike
uv sync
uv run spike all          # every step, in order (about 4 minutes after the downloads)
uv run pytest             # tests
```

Downloads go to `~/.cache/hiking-data/` (override with `HIKING_DATA_CACHE`), outside the repo: about 2.3 GB of OSM data, 1 GB of Copernicus tiles and 0.7 GB of OS Terrain 50.

The steps can also be run one at a time with `uv run spike <step>`:

| Step | What it does | Time |
|---|---|---|
| `download-osm` | Geofabrik `united-kingdom-latest.osm.pbf` (2.3 GB). Geofabrik no longer publishes a separate Great Britain extract. | ~6 min |
| `extract` | osmium: the pilot relations with everything they reference, and every UK hiking/foot route relation. | 51 s |
| `stitch` | Joins each pilot route into lines with both stitching strategies and records structure, gaps, ferries, variants and distance. | 2 s |
| `download-dem` | Copernicus GLO-30 tiles covering the pilot routes (public AWS bucket, no auth) and OS Terrain 50 (OS Data Hub downloads API), then builds a GDAL virtual mosaic for each. | ~3 min |
| `elevation` | Samples every stitched line every 25 m from both DEMs and totals the climb with each smoothing method. | 9 s |

Data © OpenStreetMap contributors (ODbL). Copernicus DEM GLO-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA. OS Terrain 50 contains OS data © Crown copyright and database right 2026 (Open Government Licence).
