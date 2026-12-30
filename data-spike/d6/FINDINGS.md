# D6 spike: the USA's long trails (PCT, AT, CDT and JMT)

Run locally on 2026-12-30 against Geofabrik's US state extracts from 2026-12-29 and Copernicus GLO-30, with the production code in `pipelines/routes` and `pipelines/places`. **Nothing was read from or written to Cloudflare** (no D1, R2 or Worker calls, local or remote). The only remote reads were public ones: the Overpass API (relation trees), Geofabrik and the Copernicus bucket (downloads), and the NPS Appalachian Trail centerline feature service (one length cross-check). The full tables are in [`output/`](./output/), and how to re-run them is [at the end](#how-to-re-run).

## Recommendations

1. **All four trails are usable from OSM.** Each joins into one line with no holes, and every configured start and end is within 0.2 km. Against published distances:
   - **PCT:** −1.3%
   - **CDT:** −0.8%. It's no longer "incompletely mapped": four state sections, created in 2024, cover it end to end.
   - **JMT:** −0.9%
   - **AT:** −4.0% against the ATC's 2,197.9 mi. The official NPS centerline is itself 1.6% shorter than that figure, and OSM is 2.5% shorter than the centerline.
2. **The trails' sections map onto stages with almost no work** (§1):
   - **PCT:** 29 guidebook sections (California A–R, Oregon B–G, Washington H–L).
   - **AT:** 12 per-state sections. Each is named just "Appalachian Trail", so they need a naming rule (use their `description`, "Appalachian Trail – Georgia").
   - **CDT:** 4 state sections, 800–1,560 km long.
   - **JMT:** its own route. 78% of it is shared with the PCT.
   - **Variants:** the CDT has 17 named alternates, which need display names. Its Columbus Route has an 83 km hole and should be left out. The PCT has no alternates in OSM.
3. **Load places by trail corridor, not by state.** Places to stay plus water within 5 km of the four trails come to **4,682 rows, 1.0 MB and about 14k rows written: one day of the places budget.**
   - Loading the 22 whole states would be 73,623 rows (6 days) for the same categories, mostly in cities far from any trail. US OSM is sparse, so whole states are affordable, but they're 16× the rows for little gain.
   - The corridor is a new scoping mode for the places import: an import filter built from the trails' OSM relations. No route IDs are stored on places (§3).
4. **Before loading US places, isolate their D1 reads.** The places lookup reads every row of a category in the route's latitude band. The US trails span 31–49° N, which covers all ~132k European D5 rows: one whole-PCT "water" lookup would read about 87k rows, the same problem that hit the read limit on 2026-12-28.
   - **Fix:** a partial index `ON places (category, lat, lon) WHERE country = 'us'`. Queries for US routes add the literal `country = 'us'`.
   - Checked in SQLite 3.51: the planner uses the partial index, and the band holds 1.7k rows instead of 87k.
   - It costs no backfill writes, because it's created before any US row exists (§3.5).
5. **Fetch Copernicus tiles along the line, not by bounding box.** Today's import downloads every tile in each route's bounding box: **510 tiles (~18 GB)** for these trails, against **94 tiles (3.9 GB)** the lines actually cross. This must change before the US routes run (§4).
6. **Download, cut and delete each state extract, and don't cache US extracts.**
   - **Downloads:** 22 states, 6.3 GB. California alone is 1.3 GB.
   - **Cutting:** `osmium extract` on a 5 km corridor polygon cuts California to 27 MB in 6 s.
   - **Caching:** a cache keyed on Geofabrik's md5s only helps same-day retries, and 6.3 GB would crowd the repo's 10 GB Actions cache (§2).
7. **The app needs changes for 4,000 km routes** (§5):
   - **Units:** miles by default on US routes.
   - **Thru-hike pace:** the current rule gives 188 days for the PCT. Proposed instead: 7.5 h of walking a day and a rest day a week, which gives ~5 months.
   - **Planning:** plan by section, and keep the 40-day limit.
   - **Places and GPX:** look these up per section. Parsing the PCT's geometry and profile alone costs ~8 ms of the 10 ms CPU limit.
   - **New "Shelters" category** for AT lean-tos (§3.1).

---

## 1. OSM relations

The spike config is [`us-long-trails.json`](./us-long-trails.json), in the `international-routes.json` format. It isn't a production config.

| Trail | Relation | Structure | network | Tags worth noting | Verdict |
|---|---|---|---|---|---|
| Pacific Crest Trail | [1225378](https://www.openstreetmap.org/relation/1225378) | superroute of 29 sections, "PCT - California Section A" … "PCT - Washington Section L", each with `from`/`to` (e.g. Campo → Warner Springs). Oregon starts at B (California R is the guidebooks' Oregon A) | `nwn`, ref `PCT` | operator PCTA, `to=Manning Park, British Columbia` | well mapped |
| Appalachian Trail | [156553](https://www.openstreetmap.org/relation/156553) | superroute of 12 per-state routes, all named "Appalachian Trail"; NC & TN and NJ & NY are combined. Each has `description` "Appalachian Trail – Georgia" etc. The superroute also holds one `approach` way | `nwn`, ref `AT`, `network:type=US:NST` | operator ATC | well mapped; Kennebec River ferry breaks it into 2 pieces |
| Continental Divide Trail | [921198](https://www.openstreetmap.org/relation/921198) | superroute of 4 state sections ([19113148](https://www.openstreetmap.org/relation/19113148) New Mexico, [19113150](https://www.openstreetmap.org/relation/19113150) Colorado, [19113147](https://www.openstreetmap.org/relation/19113147) Wyoming, [19113149](https://www.openstreetmap.org/relation/19113149) Idaho & Montana) | `nwn`, ref `CDT` | `distance=4988` | well mapped (sections created in 2024) |
| John Muir Trail | [1244828](https://www.openstreetmap.org/relation/1244828) | single route, 94 ways | `rwn`, ref `JMT` | `distance=343.9 km` | well mapped |

**Alternates and side trails:**
- **PCT: none in OSM.** No Eagle Creek alternate, no Whitney side trail, and no fire-closure detours. Closures change every season and come from PCTA, not OSM. Treat them as a later info item: link to PCTA's closures page.
- **AT:**
  - The Approach Trail from Amicalola Falls is its own relation, [20655392](https://www.openstreetmap.org/relation/20655392) (no network, 13.3 km). It joins cleanly as a variant.
  - Other side trails (Blue Blazes) aren't route relations.
  - [7727779](https://www.openstreetmap.org/relation/7727779) "Appalachian Trail Connector" is a local link.
- **CDT: 17 named alternates**, grouped in a bag of bags, [8065438](https://www.openstreetmap.org/relation/8065438) "Continental Divide Trail Alternate Routes" (`rwn`). Don't import the bags themselves.
  - **Names:** they follow Jonathan Ley's map codes, e.g. "CDT jn-GR Gila River Route" or "CDT ij- Sliverthorn Route" (sic), so they need config display names.
  - **Joins:** 14 join into one piece or have holes under 0.5 km.
  - **Holes:** Cirque of the Towers (7.5 km) and Knapsack Col (3.8 km) have holes where they meet the main line.
  - **Columbus Route to Mexico** ([7937701](https://www.openstreetmap.org/relation/7937701)) has an **83 km hole**. Leave it out.
  - **Old routes:** "Old route" and "Misc Old Route Alternates" relations exist and shouldn't be imported.
- **JMT:** none.

**Stages:**
- **PCT:** 29 sections, 66–288 km each (a week or so at the app's pace). The names are fine as they are. They could be shown as "California Section A: Campo – Warner Springs" from `from`/`to`.
- **AT:** 12 stages, 29–858 km. Virginia alone is 858 km. The production `display_name` gives each stage its OSM name, so all 12 would read "Appalachian Trail". **Rule:** when a stage's name equals its route's, use its `description`.
- **CDT:** 4 stages, 810–1,564 km. These are too long to plan in one go but fine as stages. Finer sections (Ley's or the CDTC's) aren't in OSM.
- **JMT:** a route of its own, not a PCT stage or variant.
  - 263 of its 337 km (78%) lie within 30 m of the PCT. It leaves the PCT to start at Happy Isles in Yosemite Valley and to finish on Mount Whitney's summit.
  - In OSM it's a separate `rwn` relation that isn't a member of the PCT.
  - The route-families name rule doesn't match it, so it stays a main route, as it should.

**Slugs:** `pacific-crest-trail`, `appalachian-trail`, `continental-divide-trail` and `john-muir-trail`. No clash with the UK or D5 rows.

## 2. Joining quality

From the production `routes-import` code (plan, cut, stitch, measure), configured routes only. [`output/routes.md`](./output/routes.md) has every stage and variant, and [`output/gaps.md`](./output/gaps.md) every hole.

| Trail | Walked km | Pieces | Holes | Ends vs configured | Published | Diff |
|---|---|---|---|---|---|---|
| Pacific Crest Trail (Campo → Monument 78) | 4,209.9 | 1 | 0 | 0.0 / 0.1 km | 2,650 mi = 4,265 km (PCTA) | **−1.3%** |
| Appalachian Trail (Springer → Katahdin) | 3,394.6 | 2 (Kennebec ferry) | 0 | 0.0 / 0.0 km | 2,197.9 mi = 3,537 km (ATC, 2026); NPS official centerline 3,481 km (measured here) | **−4.0%** / −2.5% |
| Continental Divide Trail (Crazy Cook → Waterton Lake) | 4,833.4 | 1 | 0 | 0.0 / 0.2 km | ~3,028 mi = 4,873 km (CDTC, via Wikipedia); OSM `distance` 4,988 km | **−0.8%** / −3.1% |
| John Muir Trail (Happy Isles → Whitney) | 336.6 | 1 | 0 | 0.1 / 0.0 km | 211 mi = 340 km; OSM `distance` 343.9 km | **−0.9%** / −2.1% |

**The AT is 4% short:**
- **The ATC's figure runs above its own centerline.** The NPS "Appalachian National Scenic Trail – Official Centerline – 03-15-2023" (3,027 segments) measures 3,481 km geodesic, 1.6% below the ATC's 3,537 km. The ATC's figure probably includes measuring-wheel and slope distance.
- **OSM is 2.5% shorter than that centerline.** OSM's AT is smoother in places: the shortfall is largest in New Hampshire and Maine, where 235.7 km of New Hampshire compares with the 161 mi (259 km) the press quotes.
- **It's still usable.** It's in line with the UK pilot (within 2.3% for 8 of 9). Show the official distance next to ours, as the route page already does when they differ (from the OSM `distance` tag; the AT has none, so add it to the config).

**Configured ends:**
- **PCT:** OSM's Section L runs on to Manning Park in Canada, but those ways aren't in the Washington extract. The line ends at the border monument either way. Keep `cut_at_ends` so it still ends there if Geofabrik's buffer ever includes the Canadian ways.
- **CDT:** the main line starts at Crazy Cook Monument. The Antelope Wells Route to Mexico (51.5 km) is the other official southern terminus, and makes a good variant.

**Rows:** 67 rows (4 routes, 45 stages, 18 variants), so a first load is about **540 D1 rows written**. R2 gets 134 objects, about 21 MB (§5.4).

## 3. Places along the trails

From the production categories on the 22 state extracts, plus tags the production rules don't cover yet. The full summary is in [`output/places-along-trails.json`](./output/places-along-trails.json). A place counts once even where two state extracts overlap.

### 3.1 How they're tagged (within 2 km of each trail)

| | PCT | AT | CDT | JMT |
|---|---|---|---|---|
| Campsites (`tourism=camp_site`) | 648 | 553 | 262 | 28 |
| … with `backcountry=yes` | 326 (50%) | 169 (31%) | 172 (66%) | 12 |
| … named | 323 | 260 | 131 | 17 |
| `amenity=shelter` | 20 | **436** | 19 | 2 |
| … `shelter_type=lean_to` | 0 | 164 | 0 | 0 |
| … named "… Shelter" or "… Lean-to" | 8 | 294 | 0 | 2 |
| Water: `natural=spring` | 510 | 218 | 163 | 29 |
| Water: `amenity=drinking_water` | 105 | 57 | 25 | 32 |
| Water: `man_made=water_tap` / `amenity=water_point` | 79 / 5 | 28 / 1 | 0 / 0 | 2 / 0 |
| Huts (`alpine_hut` / `wilderness_hut`) | 11 / 10 | 16 / 9 | 2 / 8 | 2 / 0 |

- **AT shelters are well mapped, but only half say what they are.**
  - Within 1 km of the AT, `shelter_type` is `lean_to` on 165 shelters and missing on 155. 138 of those 155 are named "… Shelter" or "… Lean-to": Cherry Gap Shelter, Roan High Knob Shelter, and so on.
  - The ATC counts more than 250 shelters, and OSM has about that many once border duplicates are merged.
  - Trail clubs are the operators (Green Mountain Club, MATC, PATC, AMC), and `capacity` is common (6 or 8).
  - **Rule for a new `shelter` category:** `amenity=shelter`, except these `shelter_type`s:
    - `basic_hut`: stays a bothy
    - `picnic_shelter`, `gazebo`, `pavilion`, `public_transport`, `sun_shelter`, `field_shelter`, `changing_rooms`

    Within 1 km of the AT that keeps 325 of 385 shelters (before merging border duplicates). Label it **"Shelters"**, or "Shelters (lean-tos)".
- **Backcountry campsites** are `tourism=camp_site` + `backcountry=yes`. `backcountry` is already a stored attribute. Keep them in the campsite category and show a "Backcountry" badge. Many unmarked ones are named "… Camp", so a separate category would miss half of them. Also: `reservation=required` on 29 CDT sites (Glacier and Rocky Mountain National Parks) and `access=permit` on 13 PCT sites. Show both.
- **Water** is mostly springs. `drinking_water=no/untreated` and `intermittent=yes` appear on a few. Add `man_made=water_tap` and `amenity=water_point` to the water category, and show `drinking_water`, `seasonal` and `intermittent`.
- **Resupply** isn't one tag. Within 20 km of the trails:
  - shops (`shop=convenience|supermarket`): 2,943
  - `shop=general|outdoor|sports`: 515
  - **post offices** (`amenity=post_office`, for mail drops): 1,097
  - towns and villages (`place=*`): 5,297

  Resupply towns can be 10–30 km off trail (Bishop, Mammoth Lakes, Lone Pine), so a 5 km corridor misses them. Proposal: a second, 20 km corridor for shops and post offices only, as a follow-up (§3.4).

### 3.2 Counts: corridor or whole states

Places to stay plus water (production categories), in the union of the four trails' corridors. "Size" is SQLite with the real `migrations/places-gb` schema after `VACUUM`, which was within 3% of live D1 in D5. Rows written use the places job's 3 per insert.

| Load | Rows | Size | First load, rows written | Days at 40k/day |
|---|---|---|---|---|
| 1 km corridor | 2,184 | 0.5 MB | 6.6k | 1 |
| 2 km corridor | 2,872 | 0.6 MB | 8.6k | 1 |
| **5 km corridor** | **4,682** | **1.0 MB** | **14.0k** | **1** |
| 10 km corridor | 7,398 | 1.6 MB | 22.2k | 1 |
| 20 km corridor | 12,037 | 2.7 MB | 36.1k | 1 |
| 20 km corridor, plus shops | 14,980 | 3.5 MB | 44.9k | 2 |
| 22 whole states | 73,623 | 17.7 MB | 221k | 6 |
| 22 whole states, every production category | 177,872 | 47.3 MB | 534k | 14 |

Per trail at 5 km (every category, including the extras): PCT 2,633, AT 3,740, CDT 1,145, JMT 184. The AT's corridor holds more towns, shops and shelters. The PCT's and CDT's are campsites and springs.

**Recommendation: a 5 km corridor for places to stay, shelters and water.**
- Add the new `shelter` category (about 500 in the 5 km corridor) and taps and water points (110).
- That's about **5.3k rows and ~16k rows written at 3 per row, or ~21k at 4** (with the partial index in §3.5): **one day**.
- A 20 km resupply corridor (shops and post offices, about 4k more rows) can follow.
- The whole-state numbers show the budget isn't the binding reason: US OSM is sparse, and the 22 states hold fewer places to stay plus water (74k) than Spain alone (84k). The corridor is still 16× fewer rows, ~17 MB less, and keeps the read cost (§3.5) and the runner's work down.

### 3.3 A corridor scoping mode for the places import

Today a "country" in `pipelines/places/countries.py` is a list of Geofabrik regions, optionally clipped to the national boundary. Add a corridor to it:

- `Country("us", regions=(22 states), categories=…, corridor=Corridor(relation_ids=(1225378, 156553, 921198, 1244828), radius_m=5000))`.
- **The places import builds the corridor itself from OSM, in the same run.** It cuts the configured route relations out of each state extract (`osmium getid --add-referenced`), buffers their ways by the radius, then cuts the extract to that polygon (`osmium extract -p`) before reading places.
  - It reads no routes-import output and nothing from `core`, so the two jobs stay independent and run on their own schedules.
  - The corridor follows reroutes automatically.
  - A spike-built corridor (every trail way, 5 km, simplified to 500 m) is a 4,000-vertex polygon of 94,000 km² (167 KB).
- **Places stay independent of routes.** No route ID is stored on a place. The corridor only filters what's imported, like the boundary clip does. A place appears once however many trails pass it, and the places-near-route query is unchanged.
- **Diff scope:** the run owns every `country = 'us'` row. When a trail is rerouted, places that fall outside the new corridor are deleted, which is what we want. Adding a trail adds its corridor's places on the next run.
- **The extract cut is fast** (spike timings, osmium 1.19 on a laptop):

| State | Extract | 5 km corridor | 20 km corridor |
|---|---|---|---|
| California | 1,343 MB | 27 MB in 6.3 s | 119 MB in 7.7 s |
| Colorado | 392 MB | 14 MB in 4.4 s | 46 MB in 3.9 s |
| Pennsylvania | 353 MB | 7 MB in 2.1 s | 38 MB in 3.1 s |

### 3.4 Places runner and schedule

- **Its own run, not part of the GB/EU run.** `--country us` gets its own workflow job (or matrix entry), so the European extracts and the US ones are never on one runner together:
  - each state: download, cut to the corridor, delete
  - peak disk: about 1.4 GB (California plus its cut)
- **Downloads:** 6.3 GB took 22 minutes here at four parallel streams. GitHub runners usually fetch Geofabrik faster, so expect 5–15 minutes. The places filter itself takes 1–36 s per state.
- **Weekly once loaded**, on a day the other imports don't use. The US is one daily catch-up run, then weekly with only changes written.

### 3.5 D1 reads: keep US lookups off European rows

`places-along-route.server.ts` groups the route's chunks into latitude bands and queries each band on the `(category, lat, lon)` index. That index narrows by latitude only, so D1 counts every row of the category in the band, worldwide.
- **Today:** UK routes (50–60° N) never overlap the D5 rows (41–47° N).
- **US trails:** their bands run 31–49° N. A whole-route lookup for any of the three long trails reads every European row of that category: about **85k rows for water**, plus 1.7k US rows.
- **Fix: a partial index.**
  - Migration: `CREATE INDEX places_us_category_lat_lon ON places (category, lat, lon) WHERE country = 'us'`.
  - App: for a route whose countries are all `us`, add `AND country = 'us'` to the band query.
  - **The query must repeat the index's condition.** SQLite only uses a partial index when the query's WHERE implies the index's.
  - **Checked locally (SQLite 3.51, with 85k European and 1.7k US water rows):**
    - with `country = 'us'`, and also with `country = ?` bound to `'us'`: `SEARCH places USING INDEX places_us_category_lat_lon (category=? AND lat>? AND lat<?)`
    - without a country condition: the global index
  - **D1's SQLite version may plan bound parameters differently.** Writing the literal is the safe choice (it's a fixed allow-list value), and the Worker test should assert `meta.rows_read`.
  - **Write cost:**
    - creating the index before US rows exist: ~0 rows written
    - each US insert: 4 rows written instead of 3
  - Confirm `meta.rows_read` in the Worker tests (A3.1's budget tests) when it's built.
- **Alternatives:**
  - **A separate `hiking-places-us` database:** the 9th of the free plan's 10. Previews could share the existing preview places database.
  - **The grid-square lookup** in PLAN 1.14 (fix 3).

  Both are bigger changes than one partial index. The same partial index pattern can later isolate Europe from the US the other way round, if US places ever grow.

## 4. Elevation

- **Tiles:** the lines cross **94 Copernicus tiles, 3.9 GB** (all at 1″ spacing, south of 50° N, so one mosaic).
  - **The problem:** the production `prepare_copernicus_mosaics` takes each route's **bounding box**, and the boxes of the three long trails cover **510 tiles (~18 GB)**: the AT's box alone is 12 × 17 tiles.
  - **Fix:** request the tiles of small boxes along the line (the spike uses one box per 200 vertices: `line_chunk_boxes` in [`trails_report.py`](./trails_report.py)), or the tiles the line's vertices fall in plus their neighbours.
  - The first run spent 942 s downloading them on a home connection, partly one at a time and partly six at a time. Copernicus tiles never change, so they stay in the Actions cache: 3.9 GB beside the existing UK and D5 tile set (build plan step 5).
- **Time to sample:**
  - **Measure step (heights every 25 m and rows) for all 67 rows:** 469 s on a laptop, for ~26,000 km of lines. Stages repeat their route's line, and the CDT's variants add ~1,000 km. That's about 18 s per 1,000 km of line, similar to D5's rate.
  - **Runner:** expect 10–15 minutes on a 2-vCPU runner.
  - **Memory:** peak 1.6 GB.
  - Sampling only the route and slicing the stages' profiles out of it would halve this, but isn't needed yet.
- **Climb against published totals** (3 m threshold; [`output/climb.md`](./output/climb.md) also has 2, 5, 8 and 10 m):

| Trail | 3 m (ours) | 5 m | Published | Ours (3 m) vs published |
|---|---|---|---|---|
| PCT | 156,852 m | 143,164 m | 489,418 ft = 149,175 m (Halfmile 2014, the figure everyone quotes) | **+5.1%** |
| AT | 148,227 m | 139,813 m | 464,500 ft = 141,580 m (ATC) | **+4.7%** |
| CDT | 142,275 m | 134,329 m | ~457,000 ft = 139,300 m (guidebook figure, not official) | +2.1% |
| JMT | 15,035 m | 14,410 m | ~47,000 ft = 14,300 m (common figure) | +4.9% |

The 3 m rule lands within about 5% on every US trail. That's between its UK result (1.5% median against LDWA) and the TMB's +8%, and far better than the Caminos' +20–35%. The US trails are open terrain on a surface model, like the TMB. **Keep the 3 m rule.**

## 5. What the app needs

### 5.1 Units

- **Today:** `DEFAULT_DISTANCE_UNITS = "km"`, overridden by the choice stored in localStorage (`hiking:distance-units`). Server rendering uses the default, and pages are cached at the edge by URL with no per-user state.
- **Proposal: a route's default unit follows its countries.**
  - **US routes:** render in miles and feet unless the visitor has chosen a unit.
  - **Why:** it's deterministic per URL, so it's safe for the page cache and server-renders without a flash.
  - **Stored choice:** it still wins after hydration.
  - **Home page and the UK and EU routes:** stay km.
- **The alternative:** defaulting by browser locale (en-US → miles) can't be server-rendered without per-user state. It would flash from km to miles on every US visit.
- **Distances in miles** also need the planner's per-day inputs and the official distance ("2,650 mi") to follow the unit. Most already do, through `distance-units.ts`.

### 5.2 Recommended days: a thru-hike pace

Tobler hours over each trail's profile, with the app's own function ([`output/walking.md`](./output/walking.md)):

| Trail | Walking hours | Days at today's 5.5 h | 7 h + 1 rest day per 7 | **7.5 h + 1 rest day per 7** | 8 h + 1 rest day per 7 | Typical thru-hike |
|---|---|---|---|---|---|---|
| PCT | 1,031 | 188 (6.2 months, no rest days) | 169 (5.6 months) | **157 (5.2 months)** | 147 (4.8 months) | about 5 months |
| AT | 864 | 158 (5.2 months) | 141 (4.6 months) | **132 (4.3 months)** | 123 (4.0 months) | 5–7 months, average a little under 6 (ATC) |
| CDT | 1,102 | 201 (6.6 months) | 180 (5.9 months) | **168 (5.5 months)** | 157 (5.2 months) | 5–6 months (commonly quoted) |
| JMT | 85 | **16** | | | | 2–3 weeks |

- **Today's rule isn't absurd.** It's 20–25% long for the PCT and CDT, and it counts no rest days.
- **Why it's long:** thru-hikers on the graded western trails walk 8–10 hours a day, and Tobler's pace (about 4 km/h on all three) is about right.
- **The AT is slower in reality than Tobler predicts.** Rocks and roots don't show on a slope-only function. It comes out fast under any thru-hike rule.
- **Proposal:**
  - Routes that need more than the planner's 40 walking days at 5.5 h a day show **"Thru-hike: about 5 months (138 walking days)"**, using **7.5 h a day with a rest day after every 7 walking days**, calibrated on the PCT.
  - Shorter routes keep today's rule. The JMT's 16 days is right.
  - Whether the AT needs its own allowance is open question 3.

### 5.3 The planner's 40-day limit

At any pace the long trails need 120–200 days. Raising the limit means:
- an itinerary of 150 days, each with mini profiles, on a phone
- 150 nights of places lookups (one per night and place type)
- plans near the 300-starred-places cap

**Proposal: keep 40 walking days, and plan a section at a time.**
- The planner already takes a start and an end point.
- Add **"Plan this section"** to each stage, which opens the planner on that stage's stretch of the main route.
- A whole-trail page shows the thru-hike estimate (5.2) and the sections, without a day-by-day plan.

Of the stages, every PCT and AT section fits within 40 days at 5.5 h (the longest, Virginia, needs 39). Of the CDT's, only Wyoming does (33 days); New Mexico, Colorado and Idaho & Montana (51–67 days) need splitting by start and end points.

### 5.4 Very long lines: R2 size, overview, profile and CPU

| Trail | Profile samples | Geometry (10 m), raw (gzip) | Profile, raw (gzip) | Overview line (50 m), raw (gzip) |
|---|---|---|---|---|
| PCT | 168,523 | 1,002 KB (266 KB) | 2,467 KB (638 KB) | 254 KB (65 KB) |
| AT | 136,042 | 709 KB (201 KB) | 1,898 KB (511 KB) | 183 KB (50 KB) |
| CDT | 193,442 | 853 KB (234 KB) | 2,857 KB (720 KB) | 235 KB (62 KB) |
| JMT | 13,465 | 85 KB (23 KB) | 184 KB (58 KB) | 18 KB (5 KB) |

- **R2:** about 10 MB for the four routes' objects, plus about the same for their stages and ~1 MB for the CDT variants: **~21 MB** of R2's 10 GB.
- **The browsing overview** grows by ~180 KB gzipped (the four lines). It's fetched once per visit and kept by browsers. Acceptable, but it's the biggest single addition so far.
- **The route page** fetches the geometry and profile in the browser (~900 KB gzipped for the PCT). The profile chart already thins to the chart's pixel width, so drawing is fine. Server rendering doesn't read either file.
- **Server CPU is the risk.** Three endpoints parse the whole geometry and profile:
  - places along a route (`places-along-route.server.ts`)
  - GPX (`api.route-gpx.ts`)
  - saved plans (`saved-plans.server.ts`)

  Parsing PCT-sized objects alone takes **4.9 ms (profile) + 3.3 ms (geometry)** warm in Node on a laptop, before chunking 4,210 km into 561 chunks or writing a 46k-point GPX. That's over the free plan's 10 ms.
- **Proposals:**
  - Places on the route page of a route with stages: look them up **per stage**, using the stage's own, smaller files, or by the planner's `near` windows as today. Don't do whole-route lookups for routes over ~1,000 km.
  - **GPX of a long route:** serve each stage's GPX, or write the whole route's GPX to R2 at import, so no Worker parses it.
  - **Saved plans:** a plan covers at most 40 days of one section, so it could read the stage's profile instead of the route's.
  - Measure these in `wrangler dev` with local D1/R2 in the build phase.

### 5.5 Labels

- **"Shelters"**, for the new `shelter` category: AT lean-tos.
- **Campsites:** the chip stays "Campsites", with a **"Backcountry"** badge from `backcountry=yes`. Show `reservation=required` and `access=permit`.
- **Bothies:** outside the UK, the `bothy` chip is already "Bivouacs and basic huts" (D5). That fits US `wilderness_hut` too.
- **Hostels:** "Hostels and albergues" is Camino-specific. Show plain "Hostels" for US routes, or label by route country.

### 5.6 Permits (later, don't build)

The PCT long-distance permit (PCTA, for 500+ miles), Mount Whitney Zone permits, Yosemite and Inyo wilderness permits for the JMT, Glacier and Rocky Mountain National Park backcountry permits on the CDT, and Baxter State Park's AT thru-hiker card. Later, a per-route "Permits" info line with links.

## 6. Licensing

- **OSM is enough**, with the same obligations as today (PLAN 1.12). **Copernicus GLO-30** covers the US under the same licence.
- **Public-domain or federal data, for cross-checks only** (never mixed into our properties, PLAN 1.12):
  - **NPS "Appalachian National Scenic Trail – Official Centerline"** (ArcGIS feature service, 2023): used here for one length comparison.
    - Its copyright line reads "National Park Service Appalachian National Scenic Trail & Appalachian Trail Conservancy, 2023", and its description says it may be used on maps or downloaded.
    - NPS works are public domain (17 U.S.C. § 105), but the ATC is co-credited. Confirm the terms before relying on it for more than totals.
  - **USFS:** the Forest Service manages the PCT and CDT, and USFS EDW trail datasets are federal works.
  - **USGS National Digital Trails:** the USGS trails data.

  The USFS and USGS pages answered 403 or nothing to automated fetches, so their terms are unconfirmed.
- **Restricted or unclear: don't use as data.**
  - **PCTA centerline and mile markers:**
    - PCTA publishes them on pcta.org ("PCT data"), updated each year.
    - Its ArcGIS service credits "Pacific Crest Trail Association and USFS data", and says it was built from Halfmile's 2018 release.
    - PCTA's terms page refused automated fetches.
    - Treat it as non-commercial and don't use it.
  - **CDTC:**
    - Its map set is "a free public resource". Its GPX is sold in its store, and no reuse licence is published.
    - The 3,028-mile figure is a published fact we can quote. The data itself we don't use.
  - **ATC:** published mileage figures only.
- **Published figures we quote** (distances, climb, typical durations) are facts used for comparison, like Gronze in D5. Credit them in the findings, not the app.

---

## Build plan (Phase 2, after the user confirms)

Small PRs, in order. Pipeline changes go in their own modules with small hooks, because other workers are changing the planner, the route page, the UK config (A8) and book pages (book-map).

**Routes pipeline**
1. **Copernicus tiles along the line.** `dem.py` takes boxes along each line, not one bounding box per route, with tests that a long diagonal line asks for the tiles it crosses only. This also helps future long routes.
2. **Stage names from `description`.** When a stage's own name equals its route's (all 12 AT stages), use its `description`. Then fall back to `from`–`to`, then to the existing rule.
3. **Per-extract cut, then delete** (for big multi-extract runs):
   - download an extract
   - keep its hiking and foot route relations with everything they reference (`osmium tags-filter r/route=hiking,foot`, which also keeps their ways and nodes)
   - delete the extract
   - plan and cut from the small files

   Peak disk drops from 6.3 GB of extracts to about 1.4 GB. The D5 run benefits too.
4. **`us-trails.json` config:**
   - **The 22 state extracts.** `country` is `us`, so the run owns only US routes.
   - **PCT, AT, CDT and JMT** with their ends. `cut_at_ends` on the PCT.
   - **Variants:** the AT Approach Trail and 16 CDT alternates, with config display names for the alternates (needs a small `variant_names` override, like `display_name`).
   - **Excluded:** the Columbus Route, the alternates bag and the "Old route" relations.
   - **Official distances:** the AT has no `distance` tag, so add `distance_official_m` to the config, used when OSM has none.
5. **Workflow:**
   - **Schedule:** `routes-pipeline.yml` gets the config as a third choice, on its own weekday (Wednesdays).
   - **Extract cache:** none for the US. Geofabrik's md5s change daily, and 6.3 GB crowds the 10 GB repo cache. Also consider dropping the D5 extract cache for the same reason.
   - **Tile cache:** kept, with its own key for the US tiles (3.9 GB). Watch the repo cache total (`gh cache list`).

**Places pipeline**

6. **Corridor scoping** (§3.3):
   - **Code:** `Country.corridor`, a corridor builder from relation IDs (osmium getid, then shapely buffer, then a GeoJSON polygon), and `osmium extract -p` per region before the places filter.
   - **The region loop:** download, cut, delete each region in turn.
   - **Tests:** a fixture with places inside and outside a corridor.
7. **US categories:**
   - a `shelter` category with its `shelter_type` exclusions
   - `man_made=water_tap` and `amenity=water_point` in water
   - **Scope:** add both only to the US's category set (`Country.categories`), so the UK and EU runs aren't suddenly loaded with picnic shelters and taps
   - **Attributes:** add `intermittent` and `shelter_type` to the stored ones
8. **Partial index migration** (`places_us_category_lat_lon … WHERE country = 'us'`), merged and applied before any US place is loaded. Also update the importer's rows-written estimate to 4 per change for US rows.
9. **Workflow:** a US job in `places-pipeline.yml` (`--country us`), separate from the GB/EU job, daily while catching up and weekly after.

**App**

10. **Places along a route:** `country = 'us'` literal in the band query for US-only routes, with a Worker test that a PCT-like route's lookup reads only US rows (`meta.rows_read` budget). Also map `us` in `PLACES_DATABASES`.
11. **Units:** a route's default unit follows its country (miles for `us`), and the stored choice still wins. Page and e2e tests on a seeded US route.
12. **Thru-hike estimate:** routes needing over 40 walking days show months and walking days at 7.5 h a day plus a rest day a week. Shorter routes are unchanged.
13. **"Plan this section"** from each stage. Places and GPX per stage on routes over ~1,000 km, with no whole-route lookup.
14. **Labels:** "Shelters", the "Backcountry" campsite badge, "Hostels" for US routes, and reservation and permit attributes.
15. **Seed and fixtures:** a small US route (the JMT) in `fixtures/seed/routes/` for tests and previews. README and `docs/schema.md` updates.

## Rollout budget

Everything is account-wide (PLAN 1.14), so remote runs are sequential, never on the same day as another first load, and each starts with a `--dry-run`.

| Step | D1 rows written | Days | Other |
|---|---|---|---|
| Partial index migration (before any US place) | ~0 | with the app deploy | |
| Routes: first US run (67 rows, FTS and indexes) | ~540 | 1 | R2: 134 objects, ~21 MB; overview +180 KB |
| Places: first US run, 5 km corridor (stay + shelter + water, ~5.3k rows at 4 per insert) | ~21k | 1 | within the 40k places budget |
| Places: 20 km resupply corridor (shops and post offices, ~4k rows), later | ~16k | 1 | |
| Weekly after: routes (changes only) | < 100 | | |
| Weekly after: places (changes only) | ~1–3k | | |
| **Total first load** | **~22k** | **2–3 days** | |

**D1 reads:** with the partial index, a whole-route lookup on a US trail reads US rows of one category in its band (~1–2k). A planner night window reads tens of rows. Without the index, it's ~85k per whole-route water lookup.

**Runner:** each US routes run downloads 6.3 GB, plus 3.9 GB of tiles on a cache miss. Expect 30–45 minutes within the 90-minute timeout, and ~7 GB peak disk once cut-then-delete is in. Places runs download the same 6.3 GB and take 15–25 minutes.

**Database size:** +1–2 MB in places, +~0.1 MB in `core`. The shared places database is ~191 MB of its 500 MB.

## Open questions for the user

1. **Trail set (Q37):** PCT, AT, CDT and JMT as defaults? All four join cleanly.
   - Should the JMT be its own route (recommended: it starts and ends off the PCT and is walked on its own) or a PCT variant?
   - Which CDT alternates should we import? The default is 16 named ones (Gila River, Ghost Ranch, Cebolla, Silver City, Antelope Wells, Silverthorne, Cirque of the Towers, Knapsack Col, Lake of the Woods, Sweetwater River, Riverview Road, Sublette, Sheridan–Two Ocean, Chief Mountain, Spotted Bear, Anaconda Cutoff). The Columbus Route is left out until OSM fills its 83 km hole.
2. **Places scope:** a 5 km corridor for places to stay, the new "Shelters" category and water (recommended; one day of budget), rather than whole states (6 days)?
   - And a 20 km corridor for resupply (shops and post offices) as a follow-up?
3. **Thru-hike pace:** show routes beyond 40 planner days as "about 5 months" at 7.5 h a day plus a weekly rest day, calibrated on the PCT?
   - The AT then comes out at 4.3 months against the ATC's 5–7. Accept that, or add a slower allowance for the AT?
4. **Units:** miles by default on US routes (server-rendered, per route), rather than by browser locale?
5. **Planner:** keep the 40-day limit and plan thru-trails a section at a time, with "Plan this section" from each stage?
6. **D1 reads:** a partial index for US places in the shared database (recommended, no new database), or a separate `hiking-places-us` database (the 9th of 10)?

## How to re-run

The scripts reuse the production pipelines; `pipelines/routes` and `pipelines/places` must be synced with `uv sync`. Downloads go to `~/.cache/hiking-data/`: 6.3 GB of state extracts and 3.9 GB of Copernicus tiles.

```sh
# The 22 state extracts (Geofabrik keeps US states in folders: north-america/us/<state>/<state>-latest.osm.pbf)
for state in $(jq -r '.extracts[].url' data-spike/d6/us-long-trails.json); do
  curl -fL -o ~/.cache/hiking-data/osm/"${state##*/}" "$state"
done

# §1, §2, §4, §5: join, climb, sizes, walking hours (about 15 minutes after downloads; Copernicus tiles download on the first run)
cd pipelines/routes
uv run python -I ../../data-spike/d6/trails_report.py ../../data-spike/d6/us-long-trails.json /tmp/d6-report

# §3: places by corridor and whole state
cd ../places
uv run --with pyproj python -I ../../data-spike/d6/places_along_trails.py /tmp/d6-report/lines.geojson /tmp/d6-places \
  $(jq -r '.extracts[].url | split("/") | last | "'"$HOME"'/.cache/hiking-data/osm/" + .' ../../data-spike/d6/us-long-trails.json)
```

Data © OpenStreetMap contributors (ODbL). Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA. AT centerline length from the National Park Service and Appalachian Trail Conservancy's official centerline (2023), for comparison only. Published figures from the PCTA, the ATC, the CDTC (via Wikipedia), Halfmile and others, used for comparison only.
