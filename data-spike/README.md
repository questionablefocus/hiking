# Phase 0 data spike

Proves the data approach in [PLAN.md](../PLAN.md) (sections 1.3–1.5 and 1.7, Phase 0) on the 9 pilot routes, using real data. The write-up will be in `FINDINGS.md` (the last PR in this series). This is throwaway spike code: the production import jobs (Data track D1/D2) should be rebuilt from what it learned, not grown from it.

## What's here

| Path | What it is |
|---|---|
| `pilot-routes.json` | The 9 pilot routes: OSM relation ID, known variant relations, and official start and end points (used to orient the line). |
| `published-figures.json` | Official distances and published ascent figures, with sources, used for comparison. |
| `src/hiking_spike/` | The spike code. One module per step, run by `cli.py`. |
| `tests/` | Outside-in tests: stitching on small OSM fixtures. |

## Running it

Needs [uv](https://docs.astral.sh/uv/) and [osmium-tool](https://osmcode.org/osmium-tool/). On macOS:

```sh
brew install osmium-tool
cd data-spike
uv sync
uv run spike all          # every step, in order
uv run pytest             # tests
```

Downloads go to `~/.cache/hiking-data/` (override with `HIKING_DATA_CACHE`), outside the repo: about 2.3 GB of OSM data.

The steps can also be run one at a time with `uv run spike <step>`:

| Step | What it does | Time |
|---|---|---|
| `download-osm` | Geofabrik `united-kingdom-latest.osm.pbf` (2.3 GB). Geofabrik no longer publishes a separate Great Britain extract. | ~6 min |
| `extract` | osmium: the pilot relations with everything they reference, and every UK hiking/foot route relation. | 51 s |
| `stitch` | Joins each pilot route into lines with both stitching strategies and records structure, gaps, ferries, variants and distance. | 2 s |

Data © OpenStreetMap contributors (ODbL).
