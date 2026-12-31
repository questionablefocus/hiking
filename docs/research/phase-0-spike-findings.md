# Phase 0 data spike: findings

Run on 2026-12-28 against the Geofabrik `united-kingdom-latest.osm.pbf` extract (OSM data up to 2026-12-27 21:21 UTC), Copernicus GLO-30 and OS Terrain 50 (May 2026 release). The one-off `data-spike/` scripts and raw output tables (`report-tables.md`, `south-downs-way-places.md`, `published-figures.json`) have since been retired (preserved in git history) now that the production pipelines live under `pipelines/`.

## Recommendations

1. **OSM is good enough as the route source.** All 9 pilot routes are in OSM as `network=nwn` relations. 7 of 9 stitch into a single walkable line, and the other two (Cotswold Way, South Downs Way) have one break each, of 161 m and 14 m. Ferries split the South West Coast Path into 15 walkable pieces. Walking distance is within 2.3% of the official figure for 8 of 9 routes. The Pennine Way comes out 4.4% short (412 km against 431 km), but two independent guide measurements (407 km and 427 km) suggest the official figure is generous rather than the OSM line incomplete.
2. **Stitching algorithm to keep: "graph, then order, then split at ferries".** Split the member ways at shared nodes. In each connected piece, keep the longest path. Then order the pieces by walking from the official start and always joining the nearest free end. Finally, cut out `route=ferry` ways as typed gaps. Keep member-order stitching only as the tie-breaker, because it's the only one that keeps loops. Details in [§2](#2-stitching).
3. **Height data: Copernicus GLO-30. Climb: 3 m hysteresis threshold on unsmoothed 25 m samples.** Against the only source that measures all 9 routes the same way (LDWA), this has a 3.9% mean and 1.5% median absolute error with almost no bias (−0.5%), and is within 1.5% on 5 routes. OS Terrain 50 is no better once both are smoothed, and it over-counts on cliff-top paths (+13% on the South West Coast Path). Copernicus is also global, so drop OS Terrain 50. Store the profile unsmoothed and compute stage climb in the app with the same 3 m rule. Evidence in [§3](#3-elevation).
4. **OSM places data is usable for v1, but thin in places.** There are 79 places to stay within 2 km of the South Downs Way (21 campsites, 5 hostels, 14 B&Bs, 39 hotels), checked against a ground-truth list (`south-downs-way-places.md`, retired with the spike). Only 20–74% of places to stay near a route have a website tag (35% UK-wide), and 19% have no name.
5. **Pipeline: Python on GitHub Actions**, not TypeScript as PLAN 1.6 currently says. The work is PBF parsing, geometry and raster sampling, where Python's libraries (pyosmium, shapely, pyproj, rasterio/GDAL) are mature and TypeScript's aren't. The UK route and places jobs need about 3 GB of disk and under 10 minutes each on a standard runner. See [§7](#7-pipeline-recommendation). This needs your decision (open question 1).
6. **Data model:** add `slug`, `kind` (route / stage / variant), `distance_official_m`, a ferry distance and data-quality fields to `core.routes`. Replace `sac_scale_max` with a length-weighted breakdown. Store places' areas as centroids, and keep a name and position snapshot alongside any place ID a plan saves. Full list in [§7](#7-pipeline-recommendation).
7. **Sizes are small.** A real SQLite `places-gb` with every PLAN 1.5 category is 98 MB for 455,229 rows, 64% of them bus stops. All 5,594 UK route rows take 2.6 MB. All UK route geometry (10 m simplified) is 13 MB and all profiles are 42 MB in R2.
8. **Geofabrik has dropped its Great Britain extract.** The spike uses `europe/united-kingdom-latest.osm.pbf`, which includes Northern Ireland, so `places-gb` comes from one extract with no Ireland cut. PLAN 1.3 and D2 already say this, following the licence research.

---

## 1. Route identification

Relation IDs are now in [`pipelines/routes/pilot-routes.json`](../../pipelines/routes/pilot-routes.json). Four routes are `type=superroute` parents with stage sub-relations, and five are single `type=route` relations. Every route has `network=nwn` and `route=hiking`, and all 9 carry a `distance` tag, in mixed formats (`154`, `431 km`, `134.5 km`).

| Route | Relation | Structure | ref | operator | `distance` tag | `osmc:symbol` | Main ways | Way roles seen |
|---|---|---|---|---|---|---|---|---|
| West Highland Way | [16287](https://www.openstreetmap.org/relation/16287) | superroute, 10 stages | – | West Highland Way Management Group | 154 | black:brown:white_circle | 357 | `""` |
| Pennine Way | [4080347](https://www.openstreetmap.org/relation/4080347) | superroute, 11 stages | – | National Trails | 431 km | – | 1,238 | `""` |
| South West Coast Path | [2376086](https://www.openstreetmap.org/relation/2376086) | superroute, 52 stages | SWCP | National Trails | 1013 | – | 7,927 | `""`, `alternative` (108) |
| Offa's Dyke Path | [9649](https://www.openstreetmap.org/relation/9649) | single | ODP | National Trails | 285 | – | 966 | `""`, `alternate_route` (16) |
| Hadrian's Wall Path | [38791](https://www.openstreetmap.org/relation/38791) | single | – | National Trails | 134.5 km | – | 421 | `""`, `alternative` (5) |
| Cotswold Way | [65239](https://www.openstreetmap.org/relation/65239) | single | CW | National Trails | 164 | – | 743 | `""` |
| South Downs Way | [77976](https://www.openstreetmap.org/relation/77976) | single | – | National Trails | 160 km | – | 516 | `""` |
| Great Glen Way | [126572](https://www.openstreetmap.org/relation/126572) | single | – | – | 120 | – | 255 | `""` |
| Coast to Coast | [12145](https://www.openstreetmap.org/relation/12145) | superroute, 3 stages | C2C | – | 300 km | blue:white::C2C:red | 1,163 | `main`, `main:first`, `main:last`, `""`, `alternative` (56) |

**Variants and alternatives** come in three shapes, often on the same route:

| Shape | Examples |
|---|---|
| Variant ways inside the main relation, with a role | SWCP (108 `alternative` ways), Offa's Dyke (16 `alternate_route`), Hadrian's Wall (5), Coast to Coast (56) |
| Variant relations that are members of the parent, with role `alternative` | Pennine Way Bowes Loop; 4 on the SWCP (Mansands Beach, Staddon Lane, an unnamed one, Inland Diversion); Great Glen Way High and Low Routes (3) |
| Separate relations, **not linked from the main route at all** | West Highland Way alternatives (`lwn`) and High Route to Fort William; 2 Pennine Way deviations; Cotswold Way Selsley Common and Stinchcombe Hill; South Downs Way Inland Route (Alfriston); Great Glen Way via Carn na Leitire |

All 21 variant relations stitch cleanly (0.3–14.3 km each). All but one start and end exactly on the main line: the Pennine Way Cheviot deviation is an out-and-back spur that ends 1.75 km away. The unlinked ones can only be found by name, so `pilot-routes.json` lists them by hand. At UK scale (D3), find them by matching the name prefix and checking that both ends touch the main line, and keep the override list for the rest.

Other quirks: the Coast to Coast uses roles (`main:first`, `main:last`) that a naive "role is empty or `main`" check silently drops. The Pennine Way has a way tagged `sac_scale=alpine_hiking`, so `sac_scale_max` claims the whole route is alpine. The West Highland Way's parent relation is one of OSM's oldest (16287), but its 10 stage relations are brand new (IDs 19772647–19772656), so stages get reorganised: **sub-relation IDs are not stable**.

## 2. Stitching

Two ways of building pieces were compared, then ordered from the official start (`pilot-routes.json` holds the start and end points, because OSM member order says nothing about direction):

- **Member order:** follow the relation's members as listed, flipping each way to connect.
- **Graph:** split ways at shared nodes, take the longest path in each connected component.

| Route | Member order: pieces (gaps) | Graph: pieces (gaps) | Chosen | Ferries | Walking km | Official km | Diff |
|---|---|---|---|---|---|---|---|
| West Highland Way | 1 | 1 | member order | – | 153.6 | 154 | −0.3% |
| Pennine Way | 5 (185.7 km, 45.7 km, 14.0 km, 35 m) | **1** | graph | – | 411.9 | 431 | −4.4% |
| South West Coast Path | 17 (20 m, 19 m, 11 m) | **15** (20 m, 11 m) | graph | 12 crossings, 13.1 km | 1,023.0 | 1,014 | +0.9% |
| Offa's Dyke Path | 1 | 1 | member order | – | 286.3 | 285 | +0.4% |
| Hadrian's Wall Path | 1 | 1 | member order | – | 138.1 | 135 | +2.3% |
| Cotswold Way | 2 (161 m) | 2 (161 m) | member order | – | 165.2 | 164 | +0.8% |
| South Downs Way | 2 (14 m) | 2 (14 m) | member order | – | 163.6 | 160 | +2.2% |
| Great Glen Way | 3 (3.3 km, 18 m) | **1** | graph | – | 123.2 | 125 | −1.5% |
| Coast to Coast | 1 | 1 | member order | – | 303.6 | 306 | −0.8% |

"Pieces" count missing-data gaps only. Ferry crossings are also piece breaks, but expected ones.

What worked and what didn't:

- **Member order breaks on badly sorted relations.** The Pennine Way has short spur ways listed out of sequence. Member order turned each into a stray piece and "jumped" 186 km to reach one. On the Great Glen Way, a 5.6 km stretch is listed out of order. The graph strategy handled both, because it drops spurs and doesn't care about order.
- **The graph strategy loses loops.** The longest path through a loop only takes one side. No pilot route needed a loop (the Isle of Portland circuit's two ends sit 30 m apart without sharing a node, so it's a path rather than a loop to the graph), but the rule "fewest missing gaps, then least gap distance, then prefer member order" keeps member order wherever it's as good.
- **Ferries are part of the SWCP relation:** 16 `route=ferry` ways (Padstow–Rock, Helford, St Mawes, Place, Cremyll, Yealm, Salcombe, Dartmouth, Teign, Exe, Weymouth and Sandbanks, among others). Counting them as walking inflated the distance by 13.5 km. They're now cut out as typed `ferry` gaps (12 crossings, 13.1 km), which leaves the walking distance within 0.9% of the official figure. The relation also runs on across the Sandbanks ferry past the official end at South Haven Point. Ferries before the first or after the last walked piece are dropped, because they're outside the route.
- **Real data gaps are rare and small:** 161 m on the Cotswold Way at [51.8438, −2.0961](https://www.openstreetmap.org/#map=18/51.8438/-2.0961) (near Dowdeswell), and 14 m on the South Downs Way at Eastbourne, before a 0.8 km spur into the town. The SWCP's 11 m and 20 m breaks (near Newquay and Hayle) are a couple of unconnected ways. These are worth fixing in OSM.
- **Distance differences are explained by measurement, not stitching.** Hadrian's Wall (138.1 km) and the South Downs Way (163.6 km) are 2.2–2.3% over their official figures, but within 0.4% and 0.9% of LDWA's own measurements (137.6 km and 162.2 km). Official figures are rounded headline numbers.
- **10 m simplification shortens the line by 0.4–1.7%**, so `distance_m` must come from the full-resolution line (§6).

Across **all 5,594 UK hiking route relations** (graph strategy), 85% stitch with no missing-data gaps: 88% of `nwn`, 89% of `lwn` and 76% of `rwn`. Only 1.2% have 5 or more gaps, so a D3 quality report flagging the rest is manageable.

**Orientation check.** The stitched lines start and end within 0.5 km of the official start and end points in `pilot-routes.json`, with two exceptions. The South Downs Way ends 0.7 km from the configured Eastbourne point, because of the 0.8 km spur into town. The Coast to Coast starts 2.0 km from the configured St Bees point, so either that point or the OSM start needs checking.

## 3. Elevation

Each stitched line was resampled every 25 m (in British National Grid metres, with distances rescaled to the geodesic length) and sampled bilinearly from both DEMs. Climb is summed piece by piece, so jumps across gaps never count. Copernicus heights are against the EGM2008 geoid and OS Terrain 50 against Ordnance Datum Newlyn. They differ by under a metre in Great Britain, which doesn't affect climb.

**Reference figures.** Official bodies rarely publish ascent, and published figures disagree by up to 40% for the same route. The main reference is the **Long Distance Walkers Association** route profile, the only source with all 9 routes measured one way. Official and other figures were recorded in `published-figures.json` in the spike. Neither LDWA nor anyone else says how they computed ascent, so treat agreement within about 5% as a match.

Per route (Copernicus GLO-30 and OS Terrain 50; the recommended method in bold):

| Route | DEM | Raw | **3 m threshold** (ascent / descent) | 75 m moving average | Min / max m | LDWA | Diff, 3 m threshold | Other published |
|---|---|---|---|---|---|---|---|---|
| West Highland Way | Copernicus | 4,855 | **3,974** / 4,017 | 4,199 | 6 / 550 | 3,946 | +0.7% | 3,155 SGT, 4,085 Cicerone |
| | OS T50 | 4,324 | 3,567 / 3,610 | 3,810 | 6 / 551 | | −9.6% | |
| Pennine Way | Copernicus | 12,679 | **11,214** / 11,352 | 11,768 | 105 / 892 | 11,203 | +0.1% | 11,225 Cicerone |
| | OS T50 | 12,567 | 11,144 / 11,284 | 11,620 | 107 / 893 | | −0.5% | |
| South West Coast Path | Copernicus | 41,118 | **34,020** / 34,019 | 34,052 | 0 / 324 | 33,990 | +0.1% | 35,031 SWCPA |
| | OS T50 | 45,789 | 38,366 / 38,355 | 35,537 | −3 / 317 | | +12.9% | |
| Offa's Dyke Path | Copernicus | 10,238 | **9,015** / 9,038 | 9,415 | 1 / 702 | 9,085 | −0.8% | 8,100 walkingclub |
| | OS T50 | 9,634 | 8,696 / 8,713 | 9,057 | 5 / 703 | | −4.3% | |
| Hadrian's Wall Path | Copernicus | 2,860 | **2,013** / 2,021 | 2,315 | −1 / 339 | 1,780 | +13.1% | – |
| | OS T50 | 2,433 | 1,813 / 1,819 | 2,083 | −1 / 338 | | +1.9% | |
| Cotswold Way | Copernicus | 5,267 | **4,411** / 4,535 | 4,647 | 25 / 315 | 4,535 | −2.7% | 3,257 NT sections, 3,800 walkingclub |
| | OS T50 | 4,663 | 4,045 / 4,170 | 4,306 | 24 / 316 | | −10.8% | |
| South Downs Way | Copernicus | 4,553 | **3,964** / 3,940 | 4,213 | 0 / 246 | 3,905 | +1.5% | 3,800 SDNPA |
| | OS T50 | 4,242 | 3,738 / 3,711 | 3,985 | −2 / 245 | | −4.3% | |
| Great Glen Way | Copernicus | 3,564 | **2,620** / 2,605 | 2,800 | 0 / 381 | 2,948 | −11.1% | 1,835 / 1,230 SGT (high / low route) |
| | OS T50 | 2,768 | 2,083 / 2,066 | 2,319 | −2 / 380 | | −29.3% | |
| Coast to Coast | Copernicus | 9,479 | **8,099** / 8,099 | 8,580 | 5 / 782 | 8,542 | −5.2% | 8,330 Cicerone |
| | OS T50 | 9,454 | 8,231 / 8,229 | 8,449 | 7 / 782 | | −3.6% | |

Accuracy of each DEM and smoothing method across the 9 routes (selected rows; all 22 were in the spike's `report-tables.md`):

| DEM | Smoothing | Mean abs error vs LDWA | Median abs error | Mean signed error | Worst route |
|---|---|---|---|---|---|
| Copernicus | raw (no smoothing) | 21.7% | 16.6% | +21.7% | 61% |
| Copernicus | moving average 75 m | 6.8% | 5.0% | +5.7% | 30% |
| Copernicus | moving average 125 m | 6.9% | 5.4% | −3.2% | 17% |
| Copernicus | threshold 2 m | 6.2% | 3.6% | +5.4% | 23% |
| **Copernicus** | **threshold 3 m** | **3.9%** | **1.5%** | **−0.5%** | **13%** |
| Copernicus | threshold 5 m | 9.4% | 8.3% | −9.4% | 24% |
| Copernicus | 75 m average + 1 m threshold | 5.2% | 3.0% | −0.3% | 17% |
| OS Terrain 50 | raw | 14.2% | 9.6% | +12.8% | 37% |
| OS Terrain 50 | moving average 75 m | 6.5% | 3.7% | −0.4% | 21% |
| OS Terrain 50 | threshold 2 m | 8.1% | 5.3% | −0.4% | 24% |
| OS Terrain 50 | threshold 3 m | 8.6% | 4.3% | −5.3% | 29% |

Why Copernicus with a 3 m threshold:

- **Raw sums over-count by 10–55%.** At 25 m spacing, small wobbles in the DEM add up. Some smoothing is essential.
- **A hysteresis threshold beats a moving average for the same accuracy.** It keeps true highs and lows, it's one simple rule the app can reuse for stage totals, and it doesn't change the stored profile.
- **OS Terrain 50 isn't more accurate.** Its best method (75 m moving average) has a 6.5% mean error against Copernicus's 3.9%. Its 50 m grid can't resolve cliff edges, so a coast path that wiggles along a cliff top keeps crossing between cliff and sea heights (SWCP +12.9% even with a 3 m threshold). It also only covers Great Britain.
- **Copernicus is a surface model** (it includes trees and buildings), which is why its raw figures are higher in forest (Great Glen Way +17% raw) and towns (Hadrian's Wall starts on Tyneside: +61% raw, +13% with the threshold). The 3 m threshold absorbs most of this.
- **The remaining misses are probably the references.** On the Great Glen Way, LDWA's 2,948 m is far above Scotland's Great Trails' 1,835 m (high route) and 1,230 m (low route), and our 2,620 m sits between them. Our Coast to Coast line (the new National Trail) is 5.2% under LDWA and 2.8% under Cicerone.
- **Use each Copernicus tile at its native resolution.** Tiles north of 50°N have 1.5″ longitude spacing, and those south of it 1″. A first version mosaicked them together on the finer grid, which resampled the northern tiles and blurred the heights: climb came out 0.5–3.5% lower on every route. The pipeline now keeps one mosaic per resolution (all figures here are from that).
- **Coverage:** no DEM holes along any pilot route, apart from 3 SWCP samples exactly on the 50°N tile boundary. The pipeline fills holes by interpolating along the profile, warns, and counts them in `elevation.json`. Tile downloads only treat a 403/404 as "all sea"; any other failure stops the run.

Over-fitting caveat: 3 m was chosen against one reference set of 9 routes. Against the three official-body figures (WHW, SDW, CW), heavier smoothing scores better, but those three disagree with each other and with every guidebook. Re-check the threshold against a few GPS-recorded tracks once we have users.

## 4. Places coverage

Counts within 1 / 2 / 5 km of each route (straight-line distance to the nearest point of the stitched line). Categories are PLAN 1.5's. Areas such as campsites drawn as fields are counted once, at their centroid.

**Places to stay**

| Route | Campsite | Bothy | Staffed hut | Hostel | B&B | Hotel | With a website (2 km) |
|---|---|---|---|---|---|---|---|
| West Highland Way | 112 / 122 / 134 | 2 / 2 / 2 | 3 / 3 / 4 | 16 / 18 / 20 | 73 / 90 / 119 | 41 / 45 / 61 | 36% |
| Pennine Way | 33 / 42 / 209 | 7 / 7 / 8 | 1 / 1 / 2 | 14 / 23 / 31 | 44 / 55 / 110 | 24 / 27 / 52 | 57% |
| South West Coast Path | 213 / 367 / 650 | 3 / 3 / 4 | 1 / 1 / 1 | 31 / 32 / 37 | 447 / 518 / 582 | 459 / 492 / 548 | 29% |
| Offa's Dyke Path | 31 / 155 / 193 | 0 / 0 / 1 | 0 / 0 / 0 | 2 / 6 / 11 | 20 / 40 / 63 | 19 / 43 / 76 | 20% |
| Hadrian's Wall Path | 8 / 12 / 52 | 0 / 1 / 1 | 0 / 0 / 0 | 8 / 9 / 9 | 29 / 37 / 54 | 59 / 74 / 116 | 74% |
| Cotswold Way | 8 / 8 / 19 | 0 / 0 / 1 | 0 / 0 / 0 | 3 / 4 / 4 | 63 / 81 / 116 | 57 / 74 / 125 | 67% |
| South Downs Way | 9 / 21 / 35 | 0 / 0 / 0 | 0 / 0 / 0 | 4 / 5 / 7 | 6 / 14 / 45 | 14 / 39 / 88 | 43% |
| Great Glen Way | 18 / 21 / 81 | 0 / 0 / 2 | 0 / 0 / 0 | 15 / 15 / 16 | 169 / 207 / 234 | 58 / 72 / 93 | 36% |
| Coast to Coast | 106 / 114 / 151 | 2 / 2 / 4 | 2 / 3 / 8 | 16 / 17 / 25 | 71 / 99 / 163 | 43 / 62 / 105 | 42% |

**Other points of interest within 2 km**

| Route | Water | Shop | Pub | Cafe | Station | Bus stop |
|---|---|---|---|---|---|---|
| West Highland Way | 34 | 41 | 22 | 45 | 7 | 170 |
| Pennine Way | 137 | 26 | 56 | 62 | 8 | 339 |
| South West Coast Path | 149 | 572 | 762 | 1,042 | 37 | 3,756 |
| Offa's Dyke Path | 91 | 69 | 128 | 105 | 5 | 411 |
| Hadrian's Wall Path | 15 | 346 | 278 | 314 | 25 | 2,016 |
| Cotswold Way | 70 | 106 | 133 | 222 | 9 | 1,421 |
| South Downs Way | 48 | 35 | 81 | 117 | 7 | 565 |
| Great Glen Way | 11 | 57 | 43 | 73 | 5 | 534 |
| Coast to Coast | 65 | 51 | 72 | 86 | 7 | 200 |

Observations:

- Coverage tracks the landscape: Scotland and the Lakes are campsite-heavy, the Cotswolds and Great Glen B&B-heavy, the SWCP has everything. Bothies are rare (only the Pennine Way has more than 3 within 2 km), as expected in England. The Mountain Bothies Association has no open dataset (per the licence research), so OSM `tourism=wilderness_hut` is our only bothy source.
- **Over half of "campsites" are individual pitches.** PLAN 1.5 includes `tourism=camp_pitch`, and 4,584 of the UK's 8,507 campsite objects are pitches inside a site (that's why the West Highland Way shows 112 campsites within 1 km). D2 should drop `camp_pitch` or fold pitches into their site. There are also a few duplicates, the same site drawn twice.
- **Websites are patchy.** 35% of UK places to stay have a website tag, ranging from 20% (Offa's Dyke) to 74% (Hadrian's Wall). Booking out by link (Q9) will often have nothing to link to, so the UI needs a no-website state, probably with an OSM or search link.
- Some categories in 1.5 are much bigger than others: bus stops are 64% of all UK places.

## 5. South Downs Way ground-truth list

The spike generated `south-downs-way-places.md` listing the 79 places to stay within 2 km, from Winchester (km 0) to Eastbourne (km 163.6), with distance off the route, category, name, nearest settlement, website and an OSM link. Points before the start (central Winchester hotels) show as km 0. The Alfriston inland alternative isn't included.

**What we need from you:** places you know that are missing, closed or wrongly categorised. That tells us whether OSM alone is good enough for A3/A4, or whether places need a supplement.

## 6. Volume estimates for D1 sizing

**Route relations in the UK** (`type=route` or `superroute` from the `route=hiking`/`foot` filter): **5,645**. Of these, 2,590 are tagged `route=hiking` and 3,050 `route=foot`. The other 5 are members of hiking superroutes that osmium pulled in.

| network | Relations | of which superroutes | No missing gaps | Median length | Total length |
|---|---|---|---|---|---|
| `iwn` (E-paths etc.) | 35 | 20 | 82% | 215 km | 13,161 km |
| `nwn` | 266 | 12 | 88% | 27 km | 21,139 km |
| `rwn` | 826 | 68 | 76% | 20 km | 36,941 km |
| `lwn` | 3,839 | 5 | 89% | 2.2 km | 16,603 km |
| no `network` tag | 622 | 0 | – | – | – |

`nwn` counts stage relations as well as whole routes (the 4 pilot superroutes alone have 76 stages). Totals include parents and their stages, so lengths are double-counted for superroutes.

**UK places by category** (whole UK extract, including Northern Ireland):

| Category | Places | Category | Places |
|---|---|---|---|
| campsite | 8,507 | water | 6,179 |
| bothy | 268 | shop | 45,416 |
| hut | 54 | pub | 37,947 |
| hostel | 921 | cafe | 40,355 |
| guesthouse | 8,240 | station | 3,661 |
| hotel | 11,615 | bus stop | 292,066 |
| **places to stay** | **29,605** | **total** | **455,229** |

**Object sizes** (R2). Geometry is GeoJSON with 5-decimal coordinates; the profile is the seed format (12 bytes per 25 m sample as JSON).

| | Raw vertices (median) | 10 m simplified vertices | Simplified GeoJSON (median / max) | Profile (median) |
|---|---|---|---|---|
| `nwn` | 1,267 | 216 | 4.3 KB / 287 KB | 13 KB |
| `rwn` | 741 | 138 | 2.8 KB / 91 KB | 10 KB |
| `lwn` | 91 | 19 | 0.5 KB / 23 KB | 1 KB |
| Pilot routes | 3,900–58,500 | 740–9,400 | 14–182 KB (4–54 KB gzipped) | 55–474 KB (19–139 KB gzipped) |

All UK routes together: **77.7 MB raw geometry, 12.7 MB simplified (4.4 MB gzipped), 42 MB of profiles.** R2 cost and limits are a non-issue. The largest single objects (SWCP geometry 182 KB, profile 474 KB) are fine to fetch whole. For the map view of many routes, use the simplified geometry, or PMTiles later.

**Database size, measured** by loading real SQLite files with the PLAN 1.7 schemas plus indexes (`places`: primary key plus `(category, lat, lon)`; `routes`: primary key, bbox, parent and an FTS5 name index):

| Database | Rows | Size | Per row |
|---|---|---|---|
| `places-gb` (all 1.5 categories) | 455,229 | **98 MB** | 227 B |
| `places-gb` without bus stops (estimate) | 163,163 | ~37 MB | |
| `core.routes`, every UK hiking relation | 5,594 | **2.6 MB** | 496 B |

Both are far below D1's 10 GB limit. A whole-world `places` set at a similar density would be a few GB per large country, still within the per-country design. The global `core.routes` would reach a few hundred MB for every route relation worldwide.

## 7. Pipeline recommendation

### Language and libraries: Python

| Need | Python | TypeScript |
|---|---|---|
| Read a PBF with node locations | pyosmium (libosmium, C++): the pilot extract in 2 s, UK places in 35 s | JS PBF parsers exist but have nothing like libosmium's node-location index; you'd write it yourself |
| Filter the PBF | osmium-tool CLI (51 s for three filters over the UK) | same CLI |
| Geometry (simplify, distance, nearest, substring) | shapely 2 (GEOS) | turf.js (slower, no spatial index for 455k points) |
| Projections | pyproj (PROJ) | proj4js |
| DEM sampling from COGs | rasterio (GDAL) | geotiff.js (workable, more code) |

Recommendation: **Python 3.13 managed with `uv`, using osmium-tool, pyosmium, shapely, pyproj, rasterio and numpy.** It's the same stack as the spike, with a proper package layout and tests. The only logic the TypeScript app needs to share is the 3 m climb rule, which is ten lines and specified in the seed README ([`fixtures/seed/routes/README.md`](../../fixtures/seed/routes/README.md)). This contradicts PLAN 1.6 ("osmium and TypeScript import scripts"), so it's open question 1.

### Running on GitHub Actions

Measured on an M-series laptop. GitHub's standard Linux runner for a private repo has 2 vCPUs, 7 GB of RAM and about 14 GB of free disk, and is roughly 2–3× slower per core. Times below scale the laptop figures up accordingly; nothing needs more than 2 GB of RAM.

| Job | Download | Disk | Compute (laptop) | Expected on a runner |
|---|---|---|---|---|
| D1 routes (UK, all `nwn`+`rwn`, ~1,100 relations) | 2.3 GB PBF + ~2 GB Copernicus tiles for the UK | ~5 GB | extract ~20 s, stitch ~30 s (measured on all 5,594 UK relations), elevation ~2 min (scaled from the pilot) | ~10–15 min including downloads |
| D2 places (UK) | 2.3 GB PBF | ~3 GB | extract 20 s, read and categorise 35 s, D1 load | ~5–10 min |

- Cache the PBF with `actions/cache`, keyed on Geofabrik's `.md5`. Its daily updates mean a weekly job always downloads anyway, but retries on the same day don't.
- Copernicus tiles can be read in place over HTTP range requests (`/vsicurl/` COGs, no download). The West Highland Way sampled remotely in 10.7 s, against under 1 s locally, so for UK-wide runs download the tiles once per run and cache them (they never change).
- Write to D1 with batched `wrangler d1 execute --file` imports of generated SQL (or the D1 HTTP API), and to R2 with `wrangler r2 object put` or an S3 client. Use upsert-by-ID plus a delete of IDs not seen in this run (D1 "idempotent" requirement).
- Run the routes and places jobs as separate scheduled workflows, as PLAN says. Neither needs more than a standard runner.

### Stitching algorithm to keep

1. Collect the main-line ways recursively through stage sub-relations. A role is main if it's empty, `main`, `main:*`, `route`, `forward`, `backward`, `section` or `stage`; anything else is a variant. Variant relations become their own rows.
2. Build pieces with the **graph strategy**: split ways at shared nodes, take the longest path per connected component.
3. Also build pieces in **member order**. Keep whichever has the fewest missing-data gaps, then the least gap distance, preferring member order on a tie (it keeps loops).
4. **Order pieces from the official start** by nearest free end. The start comes from config for the pilot, and from the OSM `from`/`to` tags or the end nearest the first member for UK-wide runs.
5. **Cut out `route=ferry` ways** as typed `ferry` gaps, dropping any before the first or after the last walked piece.
6. Measure distance on the **full-resolution** line (geodesic). Simplify (10 m) only for the stored display geometry.
7. Quality flags per route for the D3 report: number of pieces, largest missing gap, ferry distance, difference against the OSM `distance` tag.

Stage sub-relations should also be stitched individually and stored as rows with `parent_id`, so the route page can list stages.

### ID scheme (PLAN 1.7)

- Keep **`osm:relation:<id>`** for routes and **`osm:node:<id>` / `osm:way:<id>` / `osm:relation:<id>`** for places. They're unambiguous, source-prefixed and ready for non-OSM sources.
- R2 keys can't sensibly contain colons, so use **`routes/osm-relation-<id>/geometry.geojson`** and **`…/profile.json`** (as in the seed).
- **Public URLs should use a `slug`, not the ID.** OSM relation IDs change when mappers delete and recreate a relation (the West Highland Way's 10 stage relations are all recent). Keep a small `route_aliases(old_id, new_id)` table so old links redirect.
- **Place IDs are even less stable.** A campsite redrawn from a point to an area changes from `osm:node:…` to `osm:way:…`. Plans should store the place ID **plus a snapshot** (name, category, lat/lon) so a saved plan still makes sense after the place's ID changes.

### Changes to the PLAN 1.7 data model

`core.routes`:
- add `slug` (unique, for URLs);
- add `kind`: `route` | `stage` | `variant`, alongside `parent_id`. Variants (alternatives, deviations) are their own rows pointing at the main route, just like stages;
- add `distance_official_m`, parsed from the OSM `distance` tag (present on all 9 pilots in mixed formats), shown as "official distance" and used in quality checks;
- add `ferry_m` (and state that `distance_m` is walking distance excluding ferries and gaps), plus `piece_count` and `max_gap_m` for data quality;
- replace `sac_scale_max` with `sac_scale_share` and `surface_share` (JSON, % of length per value). One mistagged way made the Pennine Way "alpine";
- store `bbox` as four REAL columns (`min_lon` …), indexed;
- `countries` as JSON text is fine. At this size there's no need for a join table.

`places-<cc>.places`:
- areas (campsites drawn as fields, hotels drawn as buildings) are stored at their centroid. That's 60% of places to stay, so centroids aren't an edge case;
- drop `tourism=camp_pitch` (or fold it into its site). 4,584 of the UK's 8,507 "campsites" are individual pitches;
- de-duplicate obvious doubles: same category and name within ~300 m (the South Downs Way list has Housedean Farm Campsite drawn twice);
- keep bus stops in a separate table, or behind a flag: they're 64% of the rows and only matter for transport features;
- `attributes` JSON is fine. Promote `website` (coalesced from `website`, `contact:website`, `url`) to a column because the UI always needs it.

Extracts: PLAN 1.3 and D2 already use `europe/united-kingdom-latest.osm.pbf`. Cutting to the country boundary is still needed, because Geofabrik extracts include a buffer across borders.

## Open questions

1. **Import job language.** PLAN 1.6 says TypeScript import scripts. The spike recommends Python (pyosmium, shapely, rasterio), keeping TypeScript for the app. OK to switch?
2. **South Downs Way list:** please check the South Downs Way places list (`south-downs-way-places.md`, retired with the spike) against what you know (missing, closed or wrong). Your answer decides whether OSM alone is enough for places to stay.
3. **Which line is "the" route when there are official options?** The Great Glen Way has high and low options on several sections. The OSM main line mixes them (three option relations hang off it, two "High Route" and one "Low Route"), while Scotland's Great Trails publishes separate figures for each (1,835 m vs 1,230 m of ascent). The spike defaults to the OSM main line and treats the options as variants. OK to keep that rule?
4. **Bus stops:** keep all 292,000 UK bus stops in `places-gb` from the start, or leave transport for later (it cuts the database by two thirds)?

Licences (Natural England, Natural Resources Wales, NatureScot, Mountain Bothies Association) were covered by the separate licence research in [docs/data-sources.md](../data-sources.md), not this spike. Elevation gaps are filled by interpolating the DEM profile, never from OSM `ele` tags (PLAN 1.12).
