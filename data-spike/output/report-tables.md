## Route identification

| Route | Relation | Type | Structure | network | ref | operator | distance tag | osmc:symbol | Main ways | Way roles |
|---|---|---|---|---|---|---|---|---|---|---|
| West Highland Way | [16287](https://www.openstreetmap.org/relation/16287) | superroute | 10 stages | nwn |  | West Highland Way Management Group | 154 | black:brown:white_circle | 357 | `(empty)` 357 |
| Pennine Way | [4080347](https://www.openstreetmap.org/relation/4080347) | superroute | 11 stages | nwn |  | National Trails | 431 km |  | 1238 | `(empty)` 1238 |
| South West Coast Path | [2376086](https://www.openstreetmap.org/relation/2376086) | superroute | 52 stages | nwn | SWCP | National Trails | 1013 |  | 7927 | `(empty)` 7928, `alternative` 108 |
| Offa's Dyke Path | [9649](https://www.openstreetmap.org/relation/9649) | route | single | nwn | ODP | National Trails | 285 |  | 966 | `(empty)` 966, `alternate_route` 16 |
| Hadrian's Wall Path | [38791](https://www.openstreetmap.org/relation/38791) | route | single | nwn |  | National Trails | 134.5 km |  | 421 | `(empty)` 421, `alternative` 5 |
| Cotswold Way | [65239](https://www.openstreetmap.org/relation/65239) | route | single | nwn | CW | National Trails | 164 |  | 743 | `(empty)` 743 |
| South Downs Way | [77976](https://www.openstreetmap.org/relation/77976) | route | single | nwn |  | National Trails | 160 km |  | 516 | `(empty)` 516 |
| Great Glen Way | [126572](https://www.openstreetmap.org/relation/126572) | route | single | nwn |  |  | 120 |  | 255 | `(empty)` 255 |
| Coast to Coast (Wainwright's) | [12145](https://www.openstreetmap.org/relation/12145) | superroute | 3 stages | nwn | C2C |  | 300 km | blue:white::C2C:red | 1163 | `main:first` 2, `main` 1051, `(empty)` 106, `alternative` 56, `main:last` 4 |

## Stitching

| Route | Strategy | Chosen | Pieces | Missing-data gaps | Ferries | Walking km | Official km | Diff |
|---|---|---|---|---|---|---|---|---|
| West Highland Way | member-order | **yes** | 1 | none |  | 153.6 | 154 | -0.3% |
|  | graph |  | 1 | none |  | 153.6 | 154 | -0.3% |
| Pennine Way | member-order |  | 5 | 185,680 m, 45,703 m, 14,017 m, 35 m |  | 412.1 | 431 | -4.4% |
|  | graph | **yes** | 1 | none |  | 411.9 | 431 | -4.4% |
| South West Coast Path | member-order |  | 17 | 20 m, 19 m, 11 m | 13 (13.1 km) | 1023.7 | 1014 | +1.0% |
|  | graph | **yes** | 15 | 20 m, 11 m | 12 (13.1 km) | 1023.0 | 1014 | +0.9% |
| Offa's Dyke Path | member-order | **yes** | 1 | none |  | 286.3 | 285 | +0.4% |
|  | graph |  | 1 | none |  | 286.3 | 285 | +0.4% |
| Hadrian's Wall Path | member-order | **yes** | 1 | none |  | 138.1 | 135 | +2.3% |
|  | graph |  | 1 | none |  | 138.1 | 135 | +2.3% |
| Cotswold Way | member-order | **yes** | 2 | 161 m |  | 165.2 | 164 | +0.8% |
|  | graph |  | 2 | 161 m |  | 165.2 | 164 | +0.8% |
| South Downs Way | member-order | **yes** | 2 | 14 m |  | 163.6 | 160 | +2.2% |
|  | graph |  | 2 | 14 m |  | 163.6 | 160 | +2.2% |
| Great Glen Way | member-order |  | 3 | 3,281 m, 18 m |  | 123.2 | 125 | -1.4% |
|  | graph | **yes** | 1 | none |  | 123.2 | 125 | -1.5% |
| Coast to Coast (Wainwright's) | member-order | **yes** | 1 | none |  | 303.6 | 306 | -0.8% |
|  | graph |  | 1 | none |  | 303.6 | 306 | -0.8% |

## Variants and alternatives

| Route | Relation | Name | network | Linked how | Length / joins main line |
|---|---|---|---|---|---|
| West Highland Way | [18238803](https://www.openstreetmap.org/relation/18238803) | West Highland Way - altenatives | lwn | separate relation | 8.6 km, ends 0/0 m from main line |
| West Highland Way | [20822599](https://www.openstreetmap.org/relation/20822599) | West Highland Way (High Route to Fort William) | nwn | separate relation | 2.9 km, ends 0/0 m from main line |
| Pennine Way | [10411149](https://www.openstreetmap.org/relation/10411149) | Pennine Way - Bowes Loop | lwn | member of parent | 14.3 km, ends 0/0 m from main line |
| Pennine Way | [10411102](https://www.openstreetmap.org/relation/10411102) | Pennine Way (Tan Hill to Kirk Yetholm) - deviation | lwn | separate relation | 5.5 km, ends 0/0 m from main line |
| Pennine Way | [10411148](https://www.openstreetmap.org/relation/10411148) | Pennine Way (Tan Hill to Yetholm) - deviation to The Cheviot via Scotsman's Cairn | nwn | separate relation | 2.0 km, ends 0/1752 m from main line |
| South West Coast Path | variant ways inside the route | `alternative` 108 |  |  |  |
| South West Coast Path | [14086280](https://www.openstreetmap.org/relation/14086280) | South West Coast Path (Avoiding Mansands Beach) | nwn | member of parent | 0.8 km, ends 0/0 m from main line |
| South West Coast Path | [13540888](https://www.openstreetmap.org/relation/13540888) | South West Coast Path (Staddon Lane Alternative Route) | nwn | member of parent | 0.8 km, ends 0/0 m from main line |
| South West Coast Path | [15701056](https://www.openstreetmap.org/relation/15701056) | South West Coast Path (alternative route) | nwn | member of parent | 0.9 km, ends 0/0 m from main line |
| South West Coast Path | [16145054](https://www.openstreetmap.org/relation/16145054) | South West Coast Path (Inland Diversion) |  | member of parent | 2.3 km, ends 0/0 m from main line |
| Offa's Dyke Path | variant ways inside the route | `alternate_route` 16 |  |  |  |
| Hadrian's Wall Path | variant ways inside the route | `alternative` 5 |  |  |  |
| Cotswold Way | [8483542](https://www.openstreetmap.org/relation/8483542) | Cotswold Way (Selsley Common route) | nwn | separate relation | 5.4 km, ends 0/0 m from main line |
| Cotswold Way | [9486318](https://www.openstreetmap.org/relation/9486318) | Cotswold Way (Stinchcombe Hill by pass) | nwn | separate relation | 0.3 km, ends 0/0 m from main line |
| South Downs Way | [5321850](https://www.openstreetmap.org/relation/5321850) | South Downs Way (Inland Route) | nwn | separate relation | 12.8 km, ends 0/0 m from main line |
| Great Glen Way | [11698144](https://www.openstreetmap.org/relation/11698144) | Great Glen Way High Route | nwn | member of parent | 8.1 km, ends 0/0 m from main line |
| Great Glen Way | [19426549](https://www.openstreetmap.org/relation/19426549) | Great Glen Way Low Route | nwn | member of parent | 9.9 km, ends 0/0 m from main line |
| Great Glen Way | [19426550](https://www.openstreetmap.org/relation/19426550) | Great Glen Way High Route | nwn | member of parent | 7.6 km, ends 0/0 m from main line |
| Great Glen Way | [19426689](https://www.openstreetmap.org/relation/19426689) | Great Glen Way - alternative via Carn na Leitire | nwn | separate relation | 4.1 km, ends 0/0 m from main line |
| Coast to Coast (Wainwright's) | variant ways inside the route | `alternative` 56 |  |  |  |

## Elevation per route

| Route | DEM | Ascent raw | Ascent / descent, threshold 3 m | Ascent, moving average 75 m | Min / max | LDWA ascent | Diff (threshold 3 m) |
|---|---|---|---|---|---|---|---|
| West Highland Way | Copernicus GLO-30 | 4,855 | **3,974** / 4,017 | 4,199 | 6 / 550 | 3,946 | +0.7% |
|  | OS Terrain 50 | 4,324 | **3,567** / 3,610 | 3,810 | 6 / 551 |  | -9.6% |
| Pennine Way | Copernicus GLO-30 | 12,679 | **11,214** / 11,352 | 11,768 | 105 / 892 | 11,203 | +0.1% |
|  | OS Terrain 50 | 12,567 | **11,144** / 11,284 | 11,620 | 107 / 893 |  | -0.5% |
| South West Coast Path | Copernicus GLO-30 | 41,118 | **34,020** / 34,019 | 34,052 | -0 / 324 | 33,990 | +0.1% |
|  | OS Terrain 50 | 45,789 | **38,366** / 38,355 | 35,537 | -3 / 317 |  | +12.9% |
| Offa's Dyke Path | Copernicus GLO-30 | 10,238 | **9,015** / 9,038 | 9,415 | 1 / 702 | 9,085 | -0.8% |
|  | OS Terrain 50 | 9,634 | **8,696** / 8,713 | 9,057 | 5 / 703 |  | -4.3% |
| Hadrian's Wall Path | Copernicus GLO-30 | 2,860 | **2,013** / 2,021 | 2,315 | -1 / 339 | 1,780 | +13.1% |
|  | OS Terrain 50 | 2,433 | **1,813** / 1,819 | 2,083 | -1 / 338 |  | +1.9% |
| Cotswold Way | Copernicus GLO-30 | 5,267 | **4,411** / 4,535 | 4,647 | 25 / 315 | 4,535 | -2.7% |
|  | OS Terrain 50 | 4,663 | **4,045** / 4,170 | 4,306 | 24 / 316 |  | -10.8% |
| South Downs Way | Copernicus GLO-30 | 4,553 | **3,964** / 3,940 | 4,213 | 0 / 246 | 3,905 | +1.5% |
|  | OS Terrain 50 | 4,242 | **3,738** / 3,711 | 3,985 | -2 / 245 |  | -4.3% |
| Great Glen Way | Copernicus GLO-30 | 3,564 | **2,620** / 2,605 | 2,800 | 0 / 381 | 2,948 | -11.1% |
|  | OS Terrain 50 | 2,768 | **2,083** / 2,066 | 2,319 | -2 / 380 |  | -29.3% |
| Coast to Coast (Wainwright's) | Copernicus GLO-30 | 9,479 | **8,099** / 8,099 | 8,580 | 5 / 782 | 8,542 | -5.2% |
|  | OS Terrain 50 | 9,454 | **8,231** / 8,229 | 8,449 | 7 / 782 |  | -3.6% |

## Ascent accuracy by DEM and smoothing

| DEM | Smoothing | Mean abs error vs LDWA (9 routes) | Median abs error | Mean signed error | Worst route | Mean abs error vs official (cotswold-way, south-downs-way, west-highland-way) |
|---|---|---|---|---|---|---|
| Copernicus GLO-30 | raw | 21.7% | 16.6% | +21.7% | 61% | 45.1% |
| Copernicus GLO-30 | moving average 75 m | 6.8% | 5.0% | +5.7% | 30% | 28.9% |
| Copernicus GLO-30 | moving average 125 m | 6.9% | 5.4% | -3.2% | 17% | 19.0% |
| Copernicus GLO-30 | moving average 225 m | 13.5% | 13.3% | -13.5% | 29% | 10.2% |
| Copernicus GLO-30 | threshold 1 m | 13.6% | 9.9% | +13.6% | 41% | 37.1% |
| Copernicus GLO-30 | threshold 2 m | 6.2% | 3.6% | +5.4% | 23% | 28.7% |
| Copernicus GLO-30 | threshold 3 m | 3.9% | 1.5% | -0.5% | 13% | 21.9% |
| Copernicus GLO-30 | threshold 5 m | 9.4% | 8.3% | -9.4% | 24% | 13.2% |
| Copernicus GLO-30 | threshold 10 m | 22.1% | 21.4% | -22.1% | 37% | 7.9% |
| Copernicus GLO-30 | moving average 75 m + threshold 1 m | 5.2% | 3.0% | -0.3% | 17% | 22.5% |
| Copernicus GLO-30 | moving average 125 m + threshold 2 m | 11.5% | 11.9% | -11.5% | 28% | 11.5% |
| OS Terrain 50 | raw | 14.2% | 9.6% | +12.8% | 37% | 30.6% |
| OS Terrain 50 | moving average 75 m | 6.5% | 3.7% | -0.4% | 21% | 19.3% |
| OS Terrain 50 | moving average 125 m | 8.7% | 7.7% | -7.8% | 29% | 12.7% |
| OS Terrain 50 | moving average 225 m | 16.1% | 14.6% | -16.1% | 35% | 8.4% |
| OS Terrain 50 | threshold 1 m | 10.0% | 5.3% | +6.2% | 29% | 23.5% |
| OS Terrain 50 | threshold 2 m | 8.1% | 5.3% | -0.4% | 24% | 16.6% |
| OS Terrain 50 | threshold 3 m | 8.6% | 4.3% | -5.3% | 29% | 13.0% |
| OS Terrain 50 | threshold 5 m | 13.2% | 10.7% | -13.2% | 38% | 9.4% |
| OS Terrain 50 | threshold 10 m | 24.4% | 21.3% | -24.4% | 45% | 9.4% |
| OS Terrain 50 | moving average 75 m + threshold 1 m | 6.9% | 5.2% | -5.7% | 28% | 13.8% |
| OS Terrain 50 | moving average 125 m + threshold 2 m | 15.2% | 13.6% | -15.2% | 36% | 8.7% |

## Places to stay within 1 / 2 / 5 km

| Route | campsite | bothy | hut | hostel | guesthouse | hotel | Stays with a website (2 km) |
|---|---|---|---|---|---|---|---|
| west-highland-way | 112 / 122 / 134 | 2 / 2 / 2 | 3 / 3 / 4 | 16 / 18 / 20 | 73 / 90 / 119 | 41 / 45 / 61 | 36.4% |
| pennine-way | 33 / 42 / 209 | 7 / 7 / 8 | 1 / 1 / 2 | 14 / 23 / 31 | 44 / 55 / 110 | 24 / 27 / 52 | 57.4% |
| south-west-coast-path | 213 / 367 / 650 | 3 / 3 / 4 | 1 / 1 / 1 | 31 / 32 / 37 | 447 / 518 / 582 | 459 / 492 / 548 | 28.9% |
| offas-dyke-path | 31 / 155 / 193 | 0 / 0 / 1 | 0 / 0 / 0 | 2 / 6 / 11 | 20 / 40 / 63 | 19 / 43 / 76 | 20.1% |
| hadrians-wall-path | 8 / 12 / 52 | 0 / 1 / 1 | 0 / 0 / 0 | 8 / 9 / 9 | 29 / 37 / 54 | 59 / 74 / 116 | 74.4% |
| cotswold-way | 8 / 8 / 19 | 0 / 0 / 1 | 0 / 0 / 0 | 3 / 4 / 4 | 63 / 81 / 116 | 57 / 74 / 125 | 66.5% |
| south-downs-way | 9 / 21 / 35 | 0 / 0 / 0 | 0 / 0 / 0 | 4 / 5 / 7 | 6 / 14 / 45 | 14 / 39 / 88 | 43.0% |
| great-glen-way | 18 / 21 / 81 | 0 / 0 / 2 | 0 / 0 / 0 | 15 / 15 / 16 | 169 / 207 / 234 | 58 / 72 / 93 | 35.6% |
| coast-to-coast | 106 / 114 / 151 | 2 / 2 / 4 | 2 / 3 / 8 | 16 / 17 / 25 | 71 / 99 / 163 | 43 / 62 / 105 | 42.4% |

## Other points of interest within 2 km

| Route | water | shop | pub | cafe | station | bus_stop |
|---|---|---|---|---|---|---|
| west-highland-way | 34 | 41 | 22 | 45 | 7 | 170 |
| pennine-way | 137 | 26 | 56 | 62 | 8 | 339 |
| south-west-coast-path | 149 | 572 | 762 | 1042 | 37 | 3756 |
| offas-dyke-path | 91 | 69 | 128 | 105 | 5 | 411 |
| hadrians-wall-path | 15 | 346 | 278 | 314 | 25 | 2016 |
| cotswold-way | 70 | 106 | 133 | 222 | 9 | 1421 |
| south-downs-way | 48 | 35 | 81 | 117 | 7 | 565 |
| great-glen-way | 11 | 57 | 43 | 73 | 5 | 534 |
| coast-to-coast | 65 | 51 | 72 | 86 | 7 | 200 |

## Pilot geometry and profile sizes

| Route | Vertices raw | Vertices 10 m | Length change | Raw coords KB | Geometry KB | Geometry gzip KB | Profile KB | Profile gzip KB |
|---|---|---|---|---|---|---|---|---|
| West Highland Way | 6,937 | 1,118 | -1.07% | 156 | 22 | 7 | 71 | 25 |
| Pennine Way | 16,081 | 2,746 | -0.96% | 373 | 53 | 16 | 205 | 62 |
| South West Coast Path | 58,508 | 9,418 | -1.74% | 1358 | 182 | 54 | 474 | 139 |
| Offa's Dyke Path | 9,659 | 1,995 | -0.83% | 224 | 39 | 12 | 139 | 44 |
| Hadrian's Wall Path | 3,884 | 736 | -0.67% | 90 | 14 | 4 | 62 | 21 |
| Cotswold Way | 6,070 | 1,170 | -0.89% | 140 | 23 | 7 | 79 | 25 |
| South Downs Way | 4,143 | 852 | -0.43% | 94 | 16 | 5 | 77 | 25 |
| Great Glen Way | 4,343 | 852 | -0.88% | 101 | 17 | 5 | 55 | 20 |
| Coast to Coast (Wainwright's) | 13,641 | 2,181 | -1.13% | 316 | 42 | 13 | 147 | 46 |

## UK volumes

Hiking/foot route relations in the UK extract: **5,645** ({'route': 5539, 'superroute': 106}).

| network | Relations | type=route | type=superroute |
|---|---|---|---|
| rwn | 826 | 758 | 68 |
| lwn | 3839 | 3834 | 5 |
| none | 622 | 622 | 0 |
| nwn | 266 | 254 | 12 |
| other (lcn) | 32 | 32 | 0 |
| iwn | 35 | 15 | 20 |

How well every UK route relation stitches (graph strategy, ferries allowed):

| network | Stitched | No missing gaps | 1-4 gaps | 5+ gaps | Median km | Total km |
|---|---|---|---|---|---|---|
| iwn | 34 | 82.4% | 11.8% | 5.9% | 214.6 | 13,161 |
| nwn | 258 | 87.6% | 11.2% | 1.2% | 26.9 | 21,139 |
| rwn | 824 | 76.1% | 21.2% | 2.7% | 20.3 | 36,941 |
| lwn | 3820 | 88.7% | 10.7% | 0.7% | 2.2 | 16,603 |
| all | 5594 | 85.5% | 13.3% | 1.2% | 2.8 | 91,270 |

Object sizes (profile at 25 m, 12.1 bytes per sample as JSON):

| network | Median vertices raw | Median vertices 10 m | Median raw KB | Median 10 m KB | Max 10 m KB | Total raw MB | Total 10 m MB | Total 10 m gzip MB | Median profile KB | Total profiles MB |
|---|---|---|---|---|---|---|---|---|---|---|
| iwn | 7520 | 1393 | 174.8 | 27.1 | 184.2 | 10.6 | 1.6 | 0.5 | 101.4 | 6.1 |
| nwn | 1267 | 216 | 28.7 | 4.3 | 286.8 | 19.3 | 2.8 | 0.9 | 12.7 | 9.8 |
| rwn | 741 | 138 | 17.3 | 2.8 | 90.9 | 29.1 | 4.6 | 1.5 | 9.6 | 17.1 |
| lwn | 91 | 19 | 2.3 | 0.5 | 23.3 | 15.7 | 3.0 | 1.3 | 1.0 | 7.7 |
| all | 116 | 23 | 2.9 | 0.6 | 286.8 | 77.7 | 12.7 | 4.4 | 1.3 | 42.2 |

UK places by category (whole UK extract, including Northern Ireland):

| Category | Places |
|---|---|
| campsite | 8,507 |
| bothy | 268 |
| hut | 54 |
| hostel | 921 |
| guesthouse | 8,240 |
| hotel | 11,615 |
| water | 6,179 |
| shop | 45,416 |
| pub | 37,947 |
| cafe | 40,355 |
| station | 3,661 |
| bus_stop | 292,066 |

Measured SQLite databases (same schema as PLAN 1.7, with indexes, after VACUUM):

| Database | Rows | Size MB | Bytes per row |
|---|---|---|---|
| places_gb | 455,229 | 96.1 | 221 |
| core_routes_gb | 5,594 | 2.9 | 552 |
