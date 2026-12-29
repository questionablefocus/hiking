# D5 spike: the Caminos to Santiago and the Tour du Mont Blanc

Run locally on 2026-12-29 against Geofabrik extracts from that day (OSM data up to 2026-12-28) and Copernicus GLO-30, with the production code in `pipelines/routes` and `pipelines/places`. Nothing was written to remote D1 or R2. The only remote call was one read-only `wrangler d1 list`, to count the account's databases. The full tables are in [`output/`](./output/), and how to re-run them is [at the end](#how-to-re-run).

## Recommendations

1. **The free plan's database limit rules out one places database per country.** D1's free plan allows **10 databases per account** (and 500 MB each). The account already has 8: this app's 4 (`hiking-core`, `hiking-places-gb` and their preview copies) and 4 from other projects. Five `places-<cc>` databases with preview copies would need 10 more. Two options (open question 1):
   - **Recommended: one shared places database.** Add a `country` column and move the new countries into it alongside the UK. It needs no new databases. All five countries with every category come to about 143 MB, plus `places-gb`'s 48 MB, which is well under 500 MB.
   - One `places-eu` database plus its preview copy. That uses the last 2 free slots.

   The app already handles either option: `PLACES_DATABASES` in `app/lib/places-along-route.server.ts:41-43` maps a country to a binding, and several countries can map to the same one.
2. **Before any remote run, scope both diffs to the run's countries.** The routes import (`pipelines/routes/src/hiking_routes/d1_diff.py:55` and `:112`) treats every live row that isn't in the run as removed. A run of the international config would delete every UK route. The places import does the same within a database, so a shared database needs the same fix. Scope each diff to rows whose `countries` (or `country`) overlap the run's countries.
3. **Use regional extracts, cut per extract, and merge only the cuts.** This is built and merged in [#100](https://github.com/questionablefocus/hiking/pull/100).
   - **Routes:** 12 extracts, 2.9 GB, compared with 9.9 GB for the five whole countries. A full run of all 8 routes takes 61 s on a laptop with 2.1 GB peak memory, with downloads cached. It also needs 23 Copernicus tiles (743 MB). That's about 3.7 GB of runner disk and roughly 5 minutes, including downloads.
   - **Places:** these need whole countries, one at a time.
4. **Six of the eight routes are well mapped; the coastal Portugués isn't.**
   - **Join into one line with no holes, within 0–2% of published distances:** the Francés, Inglés, Fisterra–Muxía, Primitivo (to Melide) and TMB.
   - **Norte:** joins too, apart from ferries.
   - **Coastal Portugués:** badly mapped. Its main relation is mis-tagged `type=public_transport`, and it has a 23.5 km hole.
   - **Overrides needed:**
     - cut a route at its configured start (the Norte starts in Bayonne, the central Portugués about 115 km south of Porto)
     - start a loop at its configured start (the TMB)
     - drop "all the alternatives in one relation" variants
     - decide how to finish the Norte and the Primitivo, which end where they join the Francés
5. **Ascent is 20–35% above Gronze's figures on the Caminos, and 8% above the official figure on the TMB.** This uses Copernicus with the 3 m threshold. A 10 m threshold would match Gronze within ±5%, but it would under-count the UK pilot against LDWA. Don't change the threshold yet. Check it against GPS tracks (open question 5).
6. **No new place category.** Albergues are plain `tourism=hostel`. The tags `hostel=albergue`, `pilgrims=*` and `albergue=*` don't appear on any hostel near any route. Name them "Hostels and albergues" in the UI. Public albergues can only be told apart by `operator` ("Municipal", "Xunta de Galicia", parish), which we already store. TMB refuges are well covered by `hut` (`tourism=alpine_hut`). Rename "Bothies" for outside the UK (open question 3).
7. **Load the regions the routes touch first, with places to stay plus water.**
   - **Regions the routes touch:** 132k rows, about **10 days** at the places budget of 40k rows written a day.
   - **The five whole countries:** 332k rows, about **25 days**.
   - **Every category:** 584k rows, about **44 days**.
   - **Water** is 63% of the "stay plus water" rows outside the UK (Italy alone has 79k drinking-water points, the UK 6k). Starting with places to stay only would take 4 days for the regions.
8. **The boundary clip fails for Spain and France.** Spain's boundary relation has maritime ways outside Geofabrik's extract, and France's covers its overseas territories, so neither builds into a polygon and the places import stops. Where clipping works, it removes under 0.5% of places, so skip the clip with a warning when the boundary is incomplete.

---

## 1. OSM relations

The draft config is [`pipelines/routes/international-routes.json`](../../pipelines/routes/international-routes.json), in the same format as `pilot-routes.json` with its official start and end points. It is safe only with `--target seed` or `--target local` until recommendation 2 is done.

| Route | Relation | Structure | network | `name` (local) | English | Verdict |
|---|---|---|---|---|---|---|
| Camino Francés | [2163573](https://www.openstreetmap.org/relation/2163573) | superroute, 6 stages (numbered 01, 03, 04, 06, 07, 08; no 02 or 05, but no holes either) | `iwn` | Camiño Francés (gl); `name:es` Camino Francés | none (`name:en` missing) | well mapped |
| Camino del Norte | [19001007](https://www.openstreetmap.org/relation/19001007) | superroute, 5 regional stages (Euskal Herria, Cantabria, Asturias, Galicia, and a branch to Oviedo), with 19 variants | `iwn` (stages `nwn`) | Camino del Norte | Northern Route | well mapped; starts in Bayonne |
| Camino Primitivo | [19298101](https://www.openstreetmap.org/relation/19298101) | superroute, 11 stages ("Etapa 1"…"Etapa 11"), 3 variants (Hospitales, Burón, Porta de Santiago); northern alternative [4147228](https://www.openstreetmap.org/relation/4147228) is separate | `nwn` | Camino Primitivo; `name:ast`, `name:gl` | Primitive Way | well mapped; ends at Melide |
| Camino Inglés | [1102966](https://www.openstreetmap.org/relation/1102966) | single route from Ferrol; the A Coruña branch is only in a "rutas alternativas" bag ([10464208](https://www.openstreetmap.org/relation/10464208)) | `iwn` | Camiño Inglés (gl) | English Way | well mapped (main line) |
| Fisterra–Muxía | [385098](https://www.openstreetmap.org/relation/385098) | single route that branches (Santiago → Hospital → Fisterra and → Muxía, plus Fisterra–Muxía) | `nwn` | Camiño de Fisterra-Muxía (gl) | none | well mapped; the line takes Santiago → Muxía → Fisterra |
| Camino Portugués (central) | [12786090](https://www.openstreetmap.org/relation/12786090) | single route from south of Porto (km 115 is Porto) to Santiago | `nwn`, ref `CP` | Caminho Português de Santiago (pt) | Portuguese Way of St. James | well mapped; needs cutting at Porto |
| Camino Portugués (coastal) | [21994264](https://www.openstreetmap.org/relation/21994264) | a route of two routes: [6100606](https://www.openstreetmap.org/relation/6100606) "Caminho Português da Costa" (Porto–Caminha) and [12786089](https://www.openstreetmap.org/relation/12786089) (A Guarda–Redondela) | `nwn` | none (only `name:en`) | Camino Portugués Coastal Route | **badly mapped** |
| Tour du Mont Blanc | [124456](https://www.openstreetmap.org/relation/124456) | superroute: one main itinerary ([9678362](https://www.openstreetmap.org/relation/9678362), 742 ways) and 7 named variants | `rwn`, ref `TMB` | Tour du Mont Blanc | (same) | well mapped |

All the Caminos are children of the network relation [153968](https://www.openstreetmap.org/relation/153968) "Chemin de Saint-Jacques-de-Compostelle" (`type=network`, 51 members, roles `primary`/`secondary`/`main`). A future "all Caminos" import could start from it.

**Variants:**
- **TMB, all 7 official variants as their own relations:** Col de Tricot, Col des Fours, Tête Bernarda, Fenêtre d'Arpette, Les Grands, Vallorcine and Le Tour. Each joins into one piece, 6–14 km.
- **Norte:** 19 variant relations. They're unnamed, so they show as "Camino del Norte (variant 19032521)". Each has `from`/`to` tags, which could name them.
- **Francés:** its only variant, [1844694](https://www.openstreetmap.org/relation/1844694) "Rutas alternativas", is one relation holding 26 unconnected alternatives (296 km, 25 holes totalling 584 km). Drop it, or split it into one relation per alternative in OSM.
- **Inglés:** the same problem with [10464208](https://www.openstreetmap.org/relation/10464208) (15 pieces). It's left out of the draft config.
- **TMB, a second model:** [6436417](https://www.openstreetmap.org/relation/6436417) "Tour du Mont-Blanc CCW" is a competing relation of 11 unnamed stages with nested alternates. Our join keeps only half its loop (82.6 km), so use 124456.

**OSM problems worth fixing upstream** (open question 2):
- **[6100606](https://www.openstreetmap.org/relation/6100606), the coastal Portugués, has the wrong tags.** It is tagged `type=public_transport` + `public_transport=stop_area` instead of `type=route` + `route=hiking`. That's version 282, edited 2026-12-08, and looks like an editing mistake. It still comes in through its parent, but a `route=hiking` filter can't see it.
- **The coastal route has a hole.** There's a 23.5 km gap around [41.963, −8.749](https://www.openstreetmap.org/#map=13/41.9626/-8.7488) (Caminha–A Guarda, which includes the ferry over the Minho).
- **The coastal route is longer than published.** It walks 214 km, against Gronze's 187 km from Porto to Redondela, which suggests parallel variants inside the main relation.
- **Norte: a 0 m break.** The Vizcaya transporter bridge at Portugalete ([43.3097, −3.0074](https://www.openstreetmap.org/#map=17/43.3097/-3.0074)) breaks the line. The ways don't share a node.

## 2. Extracts

**Routes: 12 regional extracts, 2.9 GB in total.**

| Extract | Size | Routes |
|---|---|---|
| `europe/portugal` | 432 MB | Portugués central and coastal |
| `europe/spain/galicia` | 113 MB | every Camino |
| `europe/spain/asturias` | 37 MB | Norte, Primitivo |
| `europe/spain/cantabria` | 36 MB | Norte |
| `europe/spain/pais-vasco` | 70 MB | Norte |
| `europe/spain/navarra` | 38 MB | Francés |
| `europe/spain/la-rioja` | 15 MB | Francés |
| `europe/spain/castilla-y-leon` | 180 MB | Francés |
| `europe/france/aquitaine` | 298 MB | Francés (Saint-Jean-Pied-de-Port), Norte (Bayonne–Hendaye) |
| `europe/france/rhone-alpes` | 537 MB | TMB |
| `europe/italy/nord-ovest` | 599 MB | TMB (Valle d'Aosta) |
| `europe/switzerland` | 554 MB | TMB (Valais) |
| **Total** | **2,909 MB** | against 9,913 MB for the five whole countries (`spain` 1,517, `portugal` 432, `france` 5,144, `italy` 2,266, `switzerland` 554) |

Geofabrik still uses the old French regions (`aquitaine`, `rhone-alpes`), and has no smaller Swiss or Aosta extract.

**Merge or process per extract:** process per extract, and merge only the cuts. [#100](https://github.com/questionablefocus/hiking/pull/100) (merged) does exactly that:
1. Find the route relations in each extract (`osmium tags-filter`, a few seconds each).
2. Plan the run over all of them.
3. Cut the planned relations out of each extract (`osmium getid --add-referenced`).
4. `osmium merge` the cuts, a few MB.

Merging the whole extracts first would mean rewriting 2.9 GB for nothing. A row's `countries` come from the extracts its ways were found in.

**Runner estimate for routes:**

| What | Size or time |
|---|---|
| Extracts | 2.9 GB |
| Copernicus tiles (23 tiles, 1″ spacing below 50° N) | 743 MB |
| Work files | about 50 MB |
| **Total disk** | about **3.7 GB** |
| Compute with downloads cached (a laptop) | 61 s, 2.1 GB peak memory |
| Downloads on a runner | 1–2 minutes, probably |

The weekly workflow's extract cache only knows one extract (it now fails loudly if a config lists more). D5 needs a cache keyed on every extract's md5, or no extract cache at all.

**Places:** whole countries, one at a time. Extraction takes:

| Country | Extract | Extraction |
|---|---|---|
| ES | 1.5 GB | 33 s |
| PT | 0.4 GB | 8 s |
| FR | 5.1 GB | 89 s |
| IT | 2.3 GB | 50 s |
| CH | 0.55 GB | 9 s |

Each peaks at 1.7–2.4 GB of memory. France is the largest download. Deleting each extract once it's filtered keeps a runner under about 6 GB of disk.

## 3. Joining quality

From the production `routes-import` code, configured routes only ([`output/routes.md`](./output/routes.md) has every stage and variant, and [`output/gaps.md`](./output/gaps.md) every hole).

| Route | Walked km | Pieces | Holes | Ends vs configured | Published km | Diff | Countries |
|---|---|---|---|---|---|---|---|
| Camino Francés (SJPP → Santiago) | 769.2 | 1 | 0 | 0.1 / 0.1 km | 763.7 Gronze, 784 Cicerone | +0.7% / −1.9% | es, fr |
| Camino del Norte (Bayonne → Arzúa) | 837.5 | 5 | 1 (0 m, Portugalete) + 3 ferries (0.1, 0.6, 5.2 km) | starts 30.4 km out (Bayonne), ends 31.8 km out (Arzúa) | Irún → Arzúa 782.2 Gronze | from Irún: 795.3 km, +1.7% | es, fr |
| Camino Primitivo (Oviedo → Melide) | 260.1 | 1 | 0 | 0.0 / 43.4 km (Melide) | 257.7 Gronze (via Pola de Allande) | +0.9% | es |
| Camino Inglés (Ferrol → Santiago) | 112.8 | 1 | 0 | 0.6 / 0.1 km | 111.5 Gronze, 112.4 Xunta, 113.4 FEAACS | +1.2% / +0.4% / −0.5% | es |
| Fisterra–Muxía (Santiago → Muxía → Fisterra) | 119.9 | 1 | 0 | 0.1 / 0.1 km | 119.9 Xunta (same loop) | 0.0% | es |
| Camino Portugués central | 360.4 | 1 | 0 | starts 94 km out (south of Porto) | Porto → Santiago 241.4 Gronze, 243 Cicerone | from Porto: 245.3 km, +1.6% / +0.9% | es, pt |
| Camino Portugués coastal (Porto → Redondela) | 214.9 | 2 | 1 (23.5 km) | 0.3 / 0.2 km | 187.0 Gronze | +15% | es, pt |
| Tour du Mont Blanc (loop) | 166.2 | 1 | 0 | starts and ends 10.5 km from Les Houches (near Argentière) | 170 official, 170 Cicerone | −2.2% | ch, fr, it |

The Norte and the coastal Portugués had to be cut to their official starts to compare against Gronze; the cut points are 177 m and 28 m from Irún and Porto.

**Ascent** (Copernicus GLO-30 at 25 m, threshold of 3 m; [`output/climb.md`](./output/climb.md) also has 2, 5, 8 and 10 m):

| Route | 3 m (ours) | 10 m | Published | Ours vs published |
|---|---|---|---|---|
| Camino Francés | 13,433 | 10,666 | 10,941 (sum of Gronze's stages) | +23% |
| Camino del Norte (from Bayonne) | 20,718 | 15,530 | 15,452 Irún → Arzúa (Gronze) | +34% (includes the extra ~42 km from Bayonne) |
| Camino Primitivo | 8,141 | 6,818 | 6,836 (Gronze, Pola de Allande) | +19% |
| Camino Inglés | 2,693 | 1,908 | 2,013 (Gronze) | +34% |
| Fisterra–Muxía | 2,921 | 2,192 | 2,166 (Gronze, Santiago → Muxía + Muxía → Fisterra) | +35% |
| Tour du Mont Blanc | 10,778 | 9,797 | 10,000 official, 10,080 Cicerone | +8% / +7% |

Our 3 m threshold matched LDWA within 1.5% (median) on the UK pilot (`data-spike/FINDINGS.md` §3). Here it runs well above Gronze on the Caminos, which pass through towns, eucalyptus and oak (Copernicus is a surface model and counts trees and buildings). On the open Alpine TMB, it's within 8% of the official figure. Gronze doesn't say how it measures ascent, and its stage figures may be smoothed. A 10 m threshold matches Gronze within ±5% on four of the five comparable Caminos, but that is fitting to one source again. The UK showed that 5 m already under-counts by 9.4% against LDWA. Hold the threshold until we can test it against recorded GPS tracks.

**Routes that need overrides** (none are built yet):

| Override | Routes | How |
|---|---|---|
| Cut the line at the configured start or end | Norte (starts in Bayonne; official start Irún), Portugués central (starts about 115 km south of Porto) | a config flag that trims the stitched line to the points nearest `start` and `end` |
| Rotate a loop to begin at the configured start | TMB (begins near Argentière) | when `roundtrip=yes` or start equals end, rotate the closed line |
| Drop a variant relation | Francés 1844694, Inglés 10464208 ("bags" of alternatives) | `exclude` currently only drops routes, not children; make it apply to variants too |
| Finish where the route really ends | Norte (ends at Arzúa), Primitivo (ends at Melide); both continue on the Francés to Santiago | either leave them as in OSM and say "joins the Camino Francés at …" in the app, or append the Francés's last stretch (open question 4) |
| Display name | Francés and Inglés use Galician `name` ("Camiño"); the central Portugués uses Portuguese | prefer the config `name` for configured routes, or index `name:en`/`name:es` for search (FTS already folds accents, so "camino frances" finds "Camiño Francés", but "English Way" finds nothing) |
| A one-stage superroute | TMB: its only stage is the whole main itinerary | don't make a stage row when a route has a single main child |

**Rows and objects:**
- 64 rows (8 routes, 25 stages, 31 variants), so a first load costs about 512 D1 rows written.
- 128 R2 objects totalling 3.8 MB: geometry 1.0 MB and profiles 2.9 MB.
- That's trivial against the 20k-a-day routes budget.

## 4. Places along each route (within 2 km)

From the production categories, on the 12 regional extracts. The full summary, with tag counts, is in [`output/places-along-routes.json`](./output/places-along-routes.json).

| Route | Campsite | Bothy | Hut | Hostel | Guesthouse | Hotel | Places to stay | With a website | With a phone | Water | Shop | Pub | Cafe |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Camino Francés | 25 | 4 | 0 | 659 | 202 | 403 | 1,293 | 57% | 75% | 1,934 | 853 | 732 | 1,073 |
| Camino del Norte | 128 | 2 | 2 | 309 | 216 | 799 | 1,456 | 49% | 49% | 2,729 | 1,408 | 1,550 | 1,574 |
| Camino Primitivo | 1 | 0 | 2 | 92 | 27 | 86 | 208 | 49% | 68% | 256 | 219 | 302 | 381 |
| Camino Inglés | 7 | 0 | 0 | 62 | 53 | 102 | 224 | 47% | 49% | 371 | 206 | 247 | 462 |
| Fisterra–Muxía | 2 | 1 | 1 | 95 | 46 | 88 | 233 | 61% | 64% | 299 | 102 | 145 | 232 |
| Portugués central (from south of Porto) | 2 | 1 | 0 | 266 | 271 | 391 | 931 | 42% | 43% | 725 | 711 | 254 | 1,597 |
| Portugués coastal | 20 | 0 | 0 | 186 | 232 | 357 | 795 | 42% | 43% | 490 | 549 | 131 | 1,246 |
| Tour du Mont Blanc | 35 | 10 | 30 | 9 | 15 | 108 | 207 | 64% | 44% | 149 | 22 | 7 | 18 |

For comparison, 35% of UK places to stay have a website. Phones are better covered than websites on the Caminos.

### Camino albergues

- **Albergues are `tourism=hostel` with nothing else that marks them.** Across the 1,669 hostels within 2 km of the seven Caminos (hostels near two routes count twice):
  - **Pilgrim tags:** `hostel=albergue`, `pilgrims=*`, `pilgrim=*`, `albergue=*` and `hostel:type` appear **0 times**.
  - **`guest_house=albergue`:** 67 times (a misuse of the `guest_house` key).
- **The name is the main signal.** 454 of the Francés's 659 hostels (69%) are named "Albergue…". Others are "Casa…", "Pensión…", "Hostel…". Only 13 albergue-named places on the Francés are in another category: 5 guesthouses, 6 hotels and 2 shops.
- **Public albergues** show only in `operator` and the name. On the Francés, 94 hostels have a public, parish or association operator or name: `operator` is "Municipal" on 44 and "Xunta de Galicia" on 14. Gronze counted 102 public albergues in 2013. `operator:type` is mostly `private` (295) and almost never `government` (2), so it doesn't separate them.
- **The details are good** on the Francés:
  - `beds`: 490 of 659 (74%)
  - a phone (`contact:phone` or `phone`): 563 (85%)
  - a website: 360 (55%)
  - `opening_hours`: 342
  - `contact:email`: 460

  `beds`, `phone`, `contact:phone`, `contact:email`, `operator` and `opening_hours` are already in the stored attributes.
- **Counts against published ones:**
  - Gronze counted 272 pilgrim albergues on the Francés in 2013, 102 of them public.
  - Cicerone says "over 500 pilgrim hostels".
  - We have 659 hostels within 2 km, 454 of them named "Albergue…".

**Recommendation: no new `albergue` category, and no derived flag yet.**
- The `hostel` category already holds them, and OSM gives no reliable way to separate pilgrim-only albergues from backpacker hostels.
- Label the chip "Hostels and albergues" (or by country).
- Show `operator` and `beds` in the place detail.
- A name-based "pilgrim albergue" badge is possible, but it would be a guess. Open question 3.

### TMB refuges

- **40 huts within 2 km of the TMB:**
  - 30 `tourism=alpine_hut`
  - 6 `tourism=wilderness_hut`
  - 4 `amenity=shelter` + `shelter_type=basic_hut` (bivouacs)
- **Every main refuge is there:** Croix du Bonhomme, Mottets, Elisabetta, Bonatti, Bertone, Elena, Lac Blanc, Nant Borrant, Le Peuty, Col de Balme, Miage, Truc, Bellachat and Flégère.
- **Capacity and booking tags are thin:**
  - `capacity` or `beds` on 14 of 40
  - `reservation` on 5 (all `yes`)
  - a website on 28
  - a phone on 20
  - `opening_hours` on 2, and `seasonal` on 1
  - `operator` on 7 (CAF and CAI sections)
- **Gîtes d'étape are scattered** over `hostel`, `guest_house` and `hotel`, with names like "Gîte…" and "Auberge…".
- **The official TMB site lists 68 huts, lodges and hotels.** We have 207 places to stay within 2 km, because Chamonix, Courmayeur and Champex hotels count too.

**Recommendation:**
- Keep `hut` for `alpine_hut`, which covers the refuges well.
- Show `capacity`/`beds`, `reservation`, `seasonal` and `opening_hours` when present. Most refuges are seasonal and need booking, so the UI should say "check before you go" when the tags are missing.
- Outside the UK, call the "Bothies" category "Bivouacs and basic huts" (bivacchi, cabanes).

### Other categories

- **`pub` only matches `amenity=pub`.** In Spain, the pilgrim's bar is usually `amenity=bar`: about 30k in Spain, as many as its pubs (23k) or cafés (31k). Add `amenity=bar` to the pub category ("Pubs and bars") when the shops, cafés and pubs categories are loaded.
- **Leave restaurants out.** Spain has about 117k `amenity=restaurant`, which would nearly double its rows.

## 5. Places volume per country

Production extraction (categories, centroids, boundary clip and duplicate merge) on whole-country extracts. Size is the SQLite file with the real `migrations/places-gb` schema after `VACUUM`. That method gives 46.5 MB for the UK, against 47.7 MB for the live `hiking-places-gb` (158,003 rows extracted, against 157,977 live), so it's within 3%. "Rows written" uses the places job's estimate of 3 per insert (the row, its primary key and its `(category, lat, lon)` index entry), which matched Miniflare.

| Country | Clipped | Places to stay | Water | Stay + water rows | Size | Days at 40k/day | All rows | Size | Days at 40k/day |
|---|---|---|---|---|---|---|---|---|---|
| ES | no (boundary incomplete) | 23,985 | 59,847 | 83,832 | 18.9 MB | 7 | 155,877 | 35.9 MB | 12 |
| PT | yes (−186) | 6,507 | 7,121 | 13,628 | 3.2 MB | 2 | 36,768 | 8.9 MB | 3 |
| FR (metropolitan) | no (boundary incomplete) | 41,544 | 46,529 | 88,073 | 21.5 MB | 7 | 151,981 | 40.6 MB | 12 |
| IT | yes (−481) | 45,009 | 79,048 | 124,057 | 28.2 MB | 10 | 202,719 | 48.0 MB | 16 |
| CH | yes (−253) | 6,885 | 15,640 | 22,525 | 5.1 MB | 2 | 36,363 | 9.3 MB | 3 |
| **Five countries** | | **123,930** | **208,185** | **332,115** | **77 MB** | **25** | **583,708** | **143 MB** | **44** |
| GB (for comparison) | yes | 24,834 | 6,166 | 31,000 | 8.5 MB | 3 | 158,003 | 46.5 MB (47.7 live) | 12 |

"Days" assumes the whole 40k places budget goes to one load at a time, using `ceil(rows × 3 / 40,000)`. The budget is account-wide, so the UK's weekly places run (about 1k rows written) and the routes job share the same day.

**Storage:**
- **Against the 5 GB account total:** every category for all five countries is about 143 MB, beside 48 MB for `places-gb` and 1 MB for `core`. Storage isn't the constraint.
- **Against the 500 MB per-database cap:** a single shared places database (UK plus five countries, every category) would be about 190 MB.
- **The binding constraint is the 10-database limit** (recommendation 1).

**Whole countries or the regions the routes touch:** start with the regions. On the same 12 regional extracts as the routes (unclipped, so a little overlap at their edges):

| Load | Rows | Rows written | Days at 40k/day |
|---|---|---|---|
| Regions the routes touch, places to stay only | 40,729 | 122k | 4 |
| Regions the routes touch, places to stay plus water | 132,417 | 397k | 10 |
| Five whole countries, places to stay plus water | 332,115 | 996k | 25 |
| Five whole countries, every category | 583,708 | 1.75M | 44 |

`italy/nord-ovest` is a third of the regional rows (40,824 stay plus water), because it includes Lombardy and Piedmont. Places stay independent of routes this way: a region is a Geofabrik extract, not a corridor around a route.

**The boundary clip** (`pipelines/places/src/hiking_places/extract.py:15-20`) needs the country's `admin_level=2` relation to build into a polygon:
- **Spain fails.** 13 of its member ways are maritime territorial-water lines (`maritime=yes`) outside Geofabrik's Spain polygon.
- **France fails.** Its relation includes the overseas territories, which aren't in `europe/france`.
- **Regional extracts never have a complete national boundary.**
- **Where the clip works, it removes little:** 186 places in PT, 253 in CH, 481 in IT and 28 in GB, all under 0.5%.

Recommendation: when the boundary is incomplete, skip the clip and warn instead of stopping. With a shared database, the same OSM ID from two overlapping extracts is one row, so the only cost is deciding which run owns it. Give each row the region or country of the run that wrote it first, and don't move rows between runs.

## 6. UK-specific assumptions to change

**Pipelines**

| Where | Assumes | Change |
|---|---|---|
| `pipelines/routes/src/hiking_routes/d1_diff.py:55`, `:112` | one run owns every row in `routes`, and deletes what it didn't build | scope the diff to the run's countries **before any remote D5 run** (recommendation 2). `publish.py` reads the live state; another worker is changing it now |
| `pipelines/routes/src/hiking_routes/slugs.py:36-53` | slug clashes are only checked within a run | once runs are scoped, a new country's route could want a slug held by another country's row. The planner would then park that row's slug (`d1_diff.py` `_free_slug_for`). Pass other runs' slugs in as taken |
| `pipelines/routes/src/hiking_routes/slugs.py:31-33` | NFKD then drop non-ASCII | fine for Spanish, Portuguese, French and Italian (é, ñ, ç, ã, ê); no D5 slug lost a letter. Letters that don't decompose (œ, ß, ø, æ, ł) are dropped: "cœur" → "cur". Add a small transliteration table before Germany or Scandinavia |
| `pipelines/routes/src/hiking_routes/route_rows.py` `countries` | the run's one country | **fixed in #100**: the countries of the extracts the ways are in. Near borders this picks up the neighbour inside Geofabrik's buffer (the A Guarda–Redondela stage gets `pt`, the TMB's Le Tour variant `ch`). That's harmless for queries |
| `.github/workflows/routes-pipeline.yml` "Look up the extract's checksum" and its cache keys `routes-osm-united-kingdom-*` | one UK extract | cache every extract (key on all md5s), or one workflow job per config |
| `pipelines/routes/pilot-routes.json`, workflow `--config pilot-routes.json` | one config | run `international-routes.json` as a second, country-scoped run |
| `pipelines/places/src/hiking_places/countries.py:16-19` | only `gb` | add `es`, `pt`, `fr`, `it`, `ch` with their Geofabrik regions |
| `pipelines/places/src/hiking_places/extract.py:15-20` | the country boundary always builds | skip the clip when it doesn't (§5) |
| `pipelines/places/src/hiking_places/d1.py:74-82` | one database per country, `places-<cc>` | map countries to the shared database (recommendation 1) |
| `pipelines/places/src/hiking_places/categories.py` | UK categories | `amenity=bar` with pubs; maybe rename "bothy" (§4) |
| `.github/workflows/places-pipeline.yml` (job "Import UK places", `--country gb`, `places-osm-united-kingdom-*` cache) | the UK | a matrix of countries, run one after another within the write budget |
| `pipelines/places/tests/sqlite_database.py:8`, `migrations/places-gb/`, `wrangler.jsonc:37-41` and `:58-62` | the `places-gb` name | a neutral `places` migrations folder if the database is shared |
| DEM (`pipelines/routes/src/hiking_routes/dem.py`) | nothing UK-specific | Copernicus tiles and the per-resolution mosaics work anywhere; the D5 set is 23 tiles at 1″ spacing (all south of 50° N). No British National Grid anywhere: `geo.py` picks a UTM zone per line |

**App**

| Where | Assumes | Change |
|---|---|---|
| `app/lib/places-along-route.server.ts:41-43` | `PLACES_DATABASES = { gb: … }` | add the new countries (all to one binding if shared). Line 181 already queries one database per entry in `route.countries` and merges by place ID; with a shared database, de-duplicate the bindings first so it isn't queried twice |
| `app/lib/import-runs.server.ts:9` | `places: () => env.PLACES_GB_DB` | the places cache key and the `/data` page only follow the UK import; make them per database |
| `app/lib/hiking-map.client.ts:19`, `:55` | `GREAT_BRITAIN_VIEW` as the default map view | a Western Europe view, or one fitted to the routes |
| `app/lib/format.ts:8`, `:42`, `:66`, `app/root.tsx:20` | `en-GB` number and date formats, `lang="en-GB"` | fine while the site is in English |
| `app/lib/distance-units.ts:27` | km by default | fine |
| `migrations/core/0002_routes.sql:46` | FTS5 default tokenizer (`unicode61`, `remove_diacritics 1`) | accents already fold ("frances" finds "Francés", "camino" finds "Camiño"). Index English and Spanish names too (§3) |
| `app/lib/routes.server.ts` `ORDER BY routes.name` | binary collation | names starting with an accented letter ("Écrins…") sort after Z; sort on a folded key |
| `scripts/seed-fixtures.ts:52`, `:111`, `test/env.d.ts:5`, `vitest.config.ts:29`, `test/support/places.ts` | the `PLACES_GB_DB` binding | follow the database decision |
| `scripts/basemap/refresh-basemap.ts` (UK and Ireland bounds) | the self-hosted basemap covers only the UK and Ireland | PR previews use it, so a preview of a Camino shows no basemap. Production's OpenFreeMap is global |
| Place categories: `app/lib/place-data.ts`, `app/components/PlaceKindChips.tsx` | "Bothies" and "Pubs" labels | §4. The `hut` chip already exists |
| `README.md` ("starts with the UK", the bindings table), `pipelines/places/README.md`, `docs/schema.md` | the UK | update with the D5 implementation |

Nothing else is UK-specific: no time zone, currency or phone formatting, and the meta and Open Graph text doesn't mention the UK.

## Open questions for the user

1. **Places databases.** The free plan allows 10 D1 databases; 8 are in use (4 by other projects). Shall the new countries go into the existing places database with a `country` column? That's recommended and needs 0 new databases. The alternative is a `places-eu` database plus its preview copy (the last 2 slots).
2. **OSM fixes.** The coastal Portugués relation [6100606](https://www.openstreetmap.org/relation/6100606) is tagged `type=public_transport`, and the route has a 23.5 km hole near Caminha. Do you want to fix these in OSM yourself, or should we leave the coastal route out of the first D5 load? We don't edit OSM on your behalf.
3. **Albergues and refuges:** is "Hostels and albergues" on the existing hostel category enough, or do you want a name-based "pilgrim albergue" badge (69% of hostels on the Francés are named "Albergue…")? And should "Bothies" become "Bivouacs and basic huts" outside the UK?
4. **The Norte and the Primitivo** end in OSM where they join the Francés (at Arzúa and Melide, 39 and 53 km from Santiago). Show them as in OSM, with "joins the Camino Francés at …", or append the Francés's last stretch so the distance runs to Santiago?
5. **Ascent outside the UK** comes out 20–35% above Gronze on the Caminos. Keep the 3 m rule, which matched LDWA in the UK, and show the figure as approximate, or look for GPS tracks to recalibrate?
6. **Variants:** import the Norte's 19 unnamed variants (named from their `from`/`to` tags), or only named ones? And which Caminos have official variants you care about (Francés: Valcarlos, Samos; Primitivo: Hospitales)?

## How to re-run

The scripts reuse the production pipelines: `pipelines/routes` and `pipelines/places` must be synced with `uv sync`.

```sh
# Downloads go to ~/.cache/hiking-data/osm/. A seed run fetches the routes' extracts and Copernicus tiles:
cd pipelines/routes
uv run routes-import --config international-routes.json --target seed --seed-dir /tmp/d5-seed

# §1 and §3: relation trees, the join report (routes.md, gaps.md, climb.md, lines.geojson)
uv run python -I ../../data-spike/d5/relations.py tree 124456 ~/.cache/hiking-data/work/route-relations-*.osm.pbf
uv run python -I ../../data-spike/d5/routes_report.py international-routes.json /tmp/d5-report

# §4: places within 2 km of each route, from the regional extracts
cd ../places
uv run --with pyproj python -I ../../data-spike/d5/places_along_routes.py /tmp/d5-report/lines.geojson /tmp/d5-places \
  ~/.cache/hiking-data/osm/{portugal,galicia,asturias,cantabria,pais-vasco,navarra,la-rioja,castilla-y-leon,aquitaine,rhone-alpes,nord-ovest,switzerland}-latest.osm.pbf

# §5: one whole country (download europe/<country>/<country>-latest.osm.pbf first)
uv run python -I ../../data-spike/d5/places_volume.py es europe/spain ~/.cache/hiking-data/osm/spain-latest.osm.pbf /tmp/es.json
```

Data © OpenStreetMap contributors (ODbL). Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA. Published figures from gronze.com, caminodesantiago.gal (Xunta de Galicia), the FEAACS, Cicerone and autourdumontblanc.com, used for comparison only.
