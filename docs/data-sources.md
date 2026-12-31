# Data sources, licences and platform facts

What each external data source and Cloudflare feature in [PLAN.md](../PLAN.md) allows us to do, and what it requires of us. Everything here was checked against primary sources (licence texts, publishers' own pages, live endpoints and current Cloudflare docs) on **2026-12-28**. Quotes are verbatim. Anything we couldn't confirm from a primary source is marked **⚠ Unverified**, and the [last section](#unverified-and-open-items) collects them all.

This is not legal advice. Where a licence is ambiguous, the doc says so and suggests the cautious reading.

## Contents

- [Summary](#summary)
- [OpenStreetMap (ODbL) via Geofabrik](#openstreetmap-odbl-via-geofabrik)
- [Copernicus GLO-30 DEM](#copernicus-glo-30-dem)
- [OS Terrain 50](#os-terrain-50)
- [National Trails route data (England and Wales)](#national-trails-route-data-england-and-wales)
- [Scotland's Great Trails (NatureScot)](#scotlands-great-trails-naturescot)
- [Mountain Bothies Association](#mountain-bothies-association)
- [Basemaps](#basemaps)
- [Terrain tiles for hillshade](#terrain-tiles-for-hillshade)
- [Open-Meteo](#open-meteo)
- [Cloudflare facts](#cloudflare-facts)
- [What this means for Hiking](#what-this-means-for-hiking)
- [Attribution snippets](#attribution-snippets)
- [Unverified and open items](#unverified-and-open-items)

## Summary

| Source | Licence | Attribution text | What we can do | Caveats |
|---|---|---|---|---|
| **OpenStreetMap** (Geofabrik extracts) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | "© OpenStreetMap contributors", linked to <https://www.openstreetmap.org/copyright> | Import, process and store routes and places. Show them publicly. Offer GPX downloads. Commercial use allowed. | Our D1 data is a Derivative Database, and showing it publicly triggers share-alike. We must offer the derived data or the method that produced it (the import scripts). GPX files must carry ODbL notices. |
| **Copernicus GLO-30 DEM** | Copernicus WorldDEM-30 licence (free, worldwide, commercial use allowed) | "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved", plus a liability disclaimer | Compute and publish elevation profiles and totals, and include elevations in GPX. | It's a surface model (it includes trees and buildings), so ascent can come out high. The AWS copy is the 2021 release. |
| **OS Terrain 50** | [OGL v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) | "Contains OS data © Crown copyright and database right 2026" | The same as Copernicus, for Great Britain. | Great Britain only (no Northern Ireland). 50 m grid. |
| **National Trails, England** (Natural England) | OGL v3 | "© Natural England copyright. Contains Ordnance Survey data © Crown copyright and database right [year]." | Cross-check geometry and distances, and show it on the public map. | England dataset, but includes the cross-border Offa's Dyke Path. Do **not** use the GPX files on nationaltrail.co.uk (non-commercial, no data mining). |
| **National Trails, Wales** (Natural Resources Wales) | OGL | "Contains Natural Resources Wales information © Natural Resources Wales and Database Right. All rights Reserved. Contains Ordnance Survey Data. Ordnance Survey Licence number AC0000849444. Crown Copyright and Database Right." | The same as England. | 3 trails. Offa's Dyke appears in both datasets. |
| **Scotland's Great Trails** (NatureScot) | No open dataset found | n/a | Cross-check against published distances only. | Only the John Muir Way is published, and its two records give conflicting licences. |
| **Mountain Bothies Association** | "© Copyright Mountain Bothies Association", with no reuse terms | n/a | Link to MBA bothy pages. | No open dataset. Use OSM `tourism=wilderness_hut` only. |
| **OpenFreeMap** basemap | Free service, MIT code. Tiles are OSM (ODbL) in the OpenMapTiles schema. | "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" (added automatically by the style) | Online basemap with no key and no limits, commercial use OK. Offline only in small downloads the user starts themselves. | Offline is capped at 3,000 tiles and 50 MB per download. Data stops at z14. No SLA. |
| **Protomaps** daily build (self-hosted) | Tiles ODbL (a Produced Work), map design CC0, code BSD-3 | "Protomaps © OpenStreetMap" (crediting Protomaps is optional, OSM is required) | Self-host on R2 and serve any number of tiles, including bulk offline downloads. | The planet file is about 141 GB, so extract a region. The hosted API is non-commercial only. |
| **Mapterhorn** terrain tiles | No licence of its own. Each source keeps its licence (Copernicus, OGL LiDAR for GB). | "© Mapterhorn" linked to <https://mapterhorn.com/attribution>, plus the source notices | Hillshade in MapLibre (`raster-dem`, Terrarium). Self-hosting the PMTiles is allowed. | No published terms or SLA. |
| **AWS Terrain Tiles** (Terrarium) | Per-source licences, listed in the Tilezen attribution doc | A multi-line list. For the UK it includes "© Environment Agency copyright and/or database right 2015. All rights reserved" | Hillshade fallback. | Frozen since 2017. |
| **Open-Meteo** (later) | Data under CC BY 4.0. API terms split use into non-commercial and commercial. | "Weather data by Open-Meteo.com", linked to <https://open-meteo.com/>, next to the data | Free tier while the site has no ads and no subscriptions. Donations are fine. | Showing ads would mean a paid plan and its API endpoint. |

---

## OpenStreetMap (ODbL) via Geofabrik

**Primary sources**
- ODbL 1.0 text: <https://opendatacommons.org/licenses/odbl/1-0/>
- OSM copyright page: <https://www.openstreetmap.org/copyright>
- OSMF Attribution Guidelines (adopted 2021-06-25): <https://osmfoundation.org/wiki/Licence/Attribution_Guidelines>
- OSMF Community Guidelines index: <https://osmfoundation.org/wiki/Licence/Community_Guidelines>
  - [Produced Work](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Produced_Work_-_Guideline)
  - [Substantial](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Substantial_-_Guideline)
  - [Horizontal Map Layers](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Horizontal_Map_Layers_-_Guideline)
  - [Collective Database](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Collective_Database_Guideline_Guideline)
  - [Trivial Transformations](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Trivial_Transformations_-_Guideline)
- OSMF Licence and Legal FAQ: <https://osmfoundation.org/wiki/Licence/Licence_and_Legal_FAQ>
- Geofabrik:
  - [download page](https://www.geofabrik.de/data/download.html)
  - [technical info](https://download.geofabrik.de/technical.html)
  - ["Download responsibly!" (2025-09-10)](https://blog.geofabrik.de/index.php/2025/09/10/download-responsibly/)
  - [housekeeping post (2026-11-19)](https://blog.geofabrik.de/index.php/2026/11/19/download-server-housekeeping/)

### Licence and access

- **Licence:** Geofabrik says: "All OpenStreetMap derived data on the download server is licensed under the Open Database License 1.0. You may use the data for any purpose, but you have to acknowledge OpenStreetMap as the data source. Derived databases have to retain the same license." Commercial use is allowed.
- **Personal data:** the public extracts "do not contain the user names, user IDs and changeset IDs".
- **Updates:** "Once a day, around 21:00 CET". Daily `.osc.gz` diffs are available for osmosis, osmupdate and pyosmium-up-to-date.
- **Usage limits:** no numeric limits are published. The "Download responsibly!" post asks people to:
  - use `pyosmium-up-to-date` for frequent updates ("saves something like 98% of network traffic")
  - "monitor what your script is doing… so that you don't end up downloading the same file 1000 times"

  It also warns that abusive IP ranges get blocked. A weekly download of each extract is well within reason.
- **URL changes:** `-latest` files are now served as "a HTTP redirect to the specific latest version", so follow redirects. Overview pages moved from `place.html` to `place/index.html` on 2026-11-19, and the old URLs redirect.
  - The Great Britain file is now at `https://download.geofabrik.de/europe/great-britain/great-britain-latest.osm.pbf`. The old `europe/great-britain-latest.osm.pbf` redirects there. On 2026-12-28 it resolved to `great-britain-261227.osm.pbf`, 2,221,367,232 bytes.
- **There is a `united-kingdom` extract that includes Northern Ireland.** Its [region page](https://download.geofabrik.de/europe/united-kingdom/index.html) says: "This includes Great Britain and Northern Ireland, but not the Isle of Man or Channel Islands." The file is `europe/united-kingdom/united-kingdom-latest.osm.pbf`, 2,307,527,497 bytes on 2026-12-28.
  - PLAN 1.3 currently plans to use the GB extract and cut Northern Ireland out of `ireland-and-northern-ireland`. This one file replaces both, and it matches our `gb` country code.
  - The places import still needs the country-boundary cut described in PLAN 1.7, but no longer needs to merge two extracts.

### Attribution on the interactive map

- **Wording:** "Attribution must be to 'OpenStreetMap'". "The historical forms of attribution '© OpenStreetMap contributors' or '© OpenStreetMap' are acceptable." (Attribution Guidelines)
- **Licence link:** we must make clear the data is under the ODbL, which "may be done by making the text 'OpenStreetMap' a link to openstreetmap.org/copyright". That page also carries the third-party credits OSM itself must pass on, such as "Contains Ordnance Survey data © Crown copyright and database right 2010-2023" for the UK. Linking to it covers those too.
- **Placement:** "the credit should typically appear in a corner of the map… any corner of the map is acceptable. Alternatively… adjacent to the map or on a splash screen or pop-up."
- **Visibility:** "The attribution format should not require individuals to interact with the map or produced work to see the attribution." It must be legible, "taking into consideration the font, size, colour, contrast, positioning and amount of time that it is visible".
- **Collapsing, which matters on mobile:** the guidelines allow the credit to collapse "automatically on map interaction such as panning, clicking, or zooming", "automatically after five seconds", or when dismissed. After that, "the user must still be able to find the licence information… from an '(i)' button". There is no separate rule for mobile.
- **Basemap credit vs our overlay:** no guideline covers this directly. Our route lines and place markers are our own Produced Work from our own Derivative Database, so we should show "© OpenStreetMap" ourselves rather than rely on the basemap style to include it. "The text may appear at the same time as, or next to, other attributions." MapLibre removes duplicate strings, so the screen won't show it twice.
- **⚠ Unverified:** MapLibre's compact attribution control (used on narrow screens) should start expanded and collapse on first interaction, which would meet the rules above. Check this in a real browser during Phase 1.

### Is our D1 database a Derivative Database?

**Yes.** ODbL defines a Derivative Database as including "any translation, adaptation, arrangement, modification… This includes… Extracting or Re-utilising the whole or a Substantial part of the Contents in a new Database." Our `core.routes` and `places-<cc>` tables qualify.

Three situations need care:

- **Processing OSM data on its own is a "trivial transformation".** That means there are no extra changes to publish beyond pointing to the source data. The Trivial Transformations guideline lists:
  - "saved it… to a MySQL database format"
  - "a partial extract… based on a filter"
  - "Other applications of geometric and graph algorithms on OSM data (Voronoi diagrams, travelling distances etc.) if they are driven by OSM data only"

  So joining ways into lines, measuring distance and filtering places by tag all qualify, "provided that no other source of data is involved". ⚠ That guideline page still says "This is at the proposal stage… it may change", although the index lists it among the guidelines "endorsed by the OSMF board".
- **Adding Copernicus or OS elevation keeps the elevation outside share-alike, if we do it right.** The Collective Database guideline treats this as a Collective Database, with no share-alike on the elevation values, when "a non-OSM database replaces or adds a property of a primary feature, and uses either all OSM data or no OSM data for that property… within the same regional cut". Linking by key is fine: "Technically a reference… by a database key". **The condition is that we never mix OSM `ele` tags into the elevation values.**
- **Adding a non-OSM places list (for example, bothies) is where it goes wrong.** The guideline's warning example is complementing a list with OSM data while "removing any duplicate objects", which "would not be covered". The Horizontal Map Layers guideline says the same: "you include only those restaurants not present in the OpenStreetMap layer… must be shared." If we ever add a non-OSM source for a category, either:
  - take that whole category from the non-OSM source in that country, or
  - accept that the merged data becomes ODbL.

### What triggers share-alike, and what we must offer

- **Public display counts.** "A Derivative Database is Publicly Used and so must comply with Section 4.4. if a Produced Work created from the Derivative Database is Publicly Used" (ODbL 4.4c). "Publicly" means "to Persons other than You or under Your control". Our public map and route pages therefore trigger it. Only purely internal use would not (4.5c).
- **Showing data on the website is not "Conveying".** "Conveying does not include interaction with a user through a computer network… where no transfer of a copy… occurs". So the website alone doesn't need the in-database notices of 4.2. Attribution (4.3) and the offer of access (4.6) do apply.
- **What we must offer (4.6):** "offer to recipients of the Derivative Database or Produced Work a copy in a machine readable form of:
  - a. The entire Derivative Database; or
  - b. A file containing all of the alterations made to the Database or the method of making the alterations to the Database (such as an algorithm), including any additional Contents"

  It must be "free of charge if distributed over the internet".
- **To whom, and when:** to recipients, meaning our users. The OSMF FAQ reads this as "upon request", and adds: "If you haven't made changes to the OSM data, you can simply refer users back to openstreetmap.org as the data source." The Trivial Transformations guideline asks us to "clearly inform the users… where they can get the equivalent OpenStreetMap data… or one of its mirrors".
- **How we meet it:** publish a `/data` page that:
  - names the source (the Geofabrik extract and its date)
  - says our routes and places data is an ODbL Derivative Database
  - links to the import scripts as the "method of making the alterations"
  - offers a dump on request

  The repo is currently private, so see [open items](#unverified-and-open-items).

### GPX downloads: Produced Work or database extract?

- **No OSMF page mentions GPX.** The nearest test, from the Produced Work guideline, is: "If the published result of your project is intended for the extraction of the original data, then it is a database and not a Produced Work." Its examples of Produced Works are images and print ("PNG, JPG, .PDF, SVG… printed work").
- **A GPX track is machine-readable vector data meant to be reused, so the cautious reading is that each GPX file is a database extract.** Offering it for download is "Conveying" a database, because a copy is transferred.
- **What that means:** each file must be offered under the ODbL with notices intact:
  - ODbL 4.2b: a copy of the licence or "its Uniform Resource Identifier (URI)"
  - Attribution Guidelines: "You must include attribution to OpenStreetMap and either the text of the ODbL or a link to it… such as a readme file, or within the data or metadata"
  - copyright page: "If you are distributing OSM in data form, please name and link directly to the license(s)"

  GPX 1.1 has a `<metadata><copyright>` element, "Information about the copyright holder and any license governing use of this file" ([GPX 1.1 schema](https://www.topografix.com/GPX/1/1/gpx.xsd)). See the [GPX snippet](#gpx-metadata).
- **"Insubstantial" doesn't get us out of this.** The Substantial guideline sets the threshold at "Less than 100 Features", or an area "of up to 1,000 inhabitants", and only "provided that the extraction is one-off and not repeated". It warns: "we regard repeated small extractions as one big extraction!" A Feature is a way, and long trail relations have hundreds of ways. Offering a GPX for every route is systematic, so we treat every GPX as substantial.

---

## Copernicus GLO-30 DEM

**Primary sources**
- Licence PDF (issued 21/02/2025), section "Licence for the use of the Copernicus WorldDEM-30": <https://dataspace.copernicus.eu/sites/default/files/media/files/2025-06/copernicus_contributing_mission_data_access_v2_cop_dem_licenses.pdf>. Articles 4 and 6 were also checked by hand against the PDF.
- COP-DEM collection page: <https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM>
- AWS registry: <https://registry.opendata.aws/copernicus-dem/>, and the bucket readme: <https://copernicus-dem-30m.s3.amazonaws.com/readme.html>

**Licence**
- "The rights granted under this Licence are worldwide and without limitation in time."
- Rights granted: "(a) reproduction; (b) distribution; (c) communication to the General Public; (d) adaptation, modification and combination with other data and information", "free of charge to the User".
- There is no non-commercial clause. The collection page: "The GLO-30 and GLO-90 datasets are available worldwide with a free license."

**Attribution (Article 6, verbatim; "all rights reserved" is part of the required text)**
- **(a) Unmodified data:** "© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved."
- **(b) Adapted or modified data:** "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved". **Resampled, smoothed profiles and ascent totals are adapted data, so we use this form.** The README currently uses form (a); it should switch to (b).
- **(c) Liability sentence:** this must appear "in a licence or any legal warning or notice covering their distribution or communication to the General Public": "The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30".
- **(d) No implied endorsement:** we must not suggest Copernicus or ESA endorse the app.
- **(e) Passing data on:** anyone we pass the data on to must be bound by the same obligations. This is why the GPX metadata carries the notice and the disclaimer.

**Access**
- Bucket `s3://copernicus-dem-30m` in `eu-central-1`, Cloud Optimized GeoTIFF, not requester-pays (unsigned requests work).
- Tiles are 1°×1° and named like `Copernicus_DSM_COG_10_N51_00_W002_00_DEM/Copernicus_DSM_COG_10_N51_00_W002_00_DEM.tif`. The index is `tileList.txt`.

**Caveats**
- **It's a surface model:** it "represents the surface of the Earth including buildings, infrastructure and vegetation". Forest canopy and towns will add false climb. Phase 0's smoothing and its comparison with published ascent figures need to account for this.
- **The AWS copy is older:** it "comes from Copernicus DEM 2021 release" with "limited worldwide coverage" (some Caucasus tiles are missing). Great Britain and Ireland are covered.

---

## OS Terrain 50

**Primary sources**
- OGL v3: <https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/>
- OS copyright acknowledgements: <https://www.ordnancesurvey.co.uk/customers/public-sector/public-sector-licensing/copyright-acknowledgments>
- OS product support FAQ: <https://www.ordnancesurvey.co.uk/products/product-support>
- OS Terrain 50 overview: <https://docs.os.uk/os-downloads/products/land-and-terrain-portfolio/os-terrain-50/os-terrain-50-overview>
- Downloads API: <https://api.os.uk/downloads/v1/products/Terrain50/downloads>

**Licence:** OGL v3. The `licence.txt` inside the download points to `www.ordnancesurvey.co.uk/opendata/licence`, which redirects to OGL v3. OGL lets us "copy, publish, distribute and transmit", "adapt", and "exploit the Information commercially and non-commercially". We must "acknowledge the source… by including or linking to any attribution statement… and, where possible, provide a link to this licence".

**Attribution:** "Contains OS data © Crown copyright and database right 2026". OS: "you just need to include this attribution statement: Contains OS data © Crown copyright [and database right] [year]". "The same acknowledgement should be included in any sub-licences", and this applies "including creating derived data". Use the release year of the version we import.

**Download**
- `GET https://api.os.uk/downloads/v1/products/Terrain50/downloads` needs no API key. It redirects to a time-limited blob URL.
- Current version `2026-07`, "updated annually in July".
- For elevation lookups use the ASCII grid `terr50_gagg_gb.zip` (about 162 MB). The GeoPackage, Shapefile and MBTiles downloads (about 1–1.2 GB each) contain **contours only**.
- 50 m post spacing, "verified to be 4m RMSE".

**Caveat:** Great Britain only. Northern Ireland routes would need Copernicus regardless.

---

## National Trails route data (England and Wales)

### England: Natural England "National Trails (England)"

**Primary sources**
- <https://www.data.gov.uk/dataset/national-trails-england3> ("Last updated: 15 May 2026")
- ArcGIS Feature Service: <https://services.arcgis.com/JJzESW51TqeY9uat/arcgis/rest/services/National_Trails_England/FeatureServer>
- England Coast Path (separate dataset): <https://www.data.gov.uk/dataset/king-charles-iii-england-coast-path-route>

**Licence:** Open Government Licence v3. The data.gov.uk metadata adds: "There are no public access constraints to this data. Use of this data is subject to the licence identified."

**Attribution:** "© Natural England copyright. Contains Ordnance Survey data © Crown copyright and database right [year]."

**Formats**
- Downloads: Shapefile, GeoPackage, GeoJSON and File Geodatabase.
- Services: WFS, WMS and OGC API Features (`environment.data.gov.uk/spatialdata/national-trails-england/…`), plus the ArcGIS Feature Service (JSON, GeoJSON or PBF).
- Fields include `Name`, `Length_Km`, `Length_Mil`, `Opened` and `Updated`.

**Coverage:** a live query returned **14 trails**:
- Pennine Way
- Offa's Dyke Path (292 km, including its Welsh sections)
- South Downs Way
- The Ridgeway
- North Downs Way
- Yorkshire Wolds Way
- Peddars Way and Norfolk Coast Path
- Thames Path
- Hadrian's Wall Path
- Cotswold Way
- Pennine Bridleway
- Cleveland Way
- South West Coast Path
- Coast to Coast (opened around March 2026)

The dataset's own summary text ("15 National Trails", England Coast Path complete "in 2020") is out of date. The King Charles III England Coast Path is a separate OGL dataset with the same attribution.

### Wales: Natural Resources Wales "National Trails"

**Primary sources:** <https://datamap.gov.wales/layers/inspire-nrw:NRW_NATIONAL_TRAIL> and the metadata record <https://metadata.naturalresources.wales/geonetwork/srv/api/records/NRW_DS99415> (published 27 July 2026).

**Licence:** Open Government Licence. "Data may be re-used under the terms of the Open Government Licence".

**Attribution:** "Contains Natural Resources Wales information © Natural Resources Wales and Database Right. All rights Reserved. Contains Ordnance Survey Data. Ordnance Survey Licence number AC0000849444. Crown Copyright and Database Right."

**Formats and coverage:** CSV, GeoJSON, GeoPackage, Shapefile, GML, WMS and WFS. **3 trails:** Pembrokeshire Coast Path, Offa's Dyke Path and Glyndŵr's Way.

### What we can do with them

- **Cross-checking geometry and distances, which is the PLAN's use:** yes. This keeps no non-OSM data in the database, so ODbL isn't affected.
- **Showing them on the public map:** yes, commercially or not, with the attribution above and a link to OGL v3. Both publishers release the OS-derived lines under OGL themselves, and we found no extra OS condition beyond the credit.
- **Storing `Length_Km` as an "official distance" field:** fine as a Collective Database addition, as long as that field always comes from the official datasets and never from OSM. Credit them where it's shown.
- **Offa's Dyke is in both datasets.** Pick one as the reference. The England dataset's 292 km figure covers the whole trail.
- **Do not use nationaltrail.co.uk GPX files.** Its [legal page](https://www.nationaltrail.co.uk/en_GB/legal/) says: "You must not use any part of the content on our site for commercial purposes", "We only provide our site for domestic and private use", and "You shall not conduct… any text or data mining or web scraping".

---

## Scotland's Great Trails (NatureScot)

**What we checked**
- All 127 items on the NatureScot Open Data Hub (<https://opendata.nature.scot>)
- NatureScot's WFS capabilities
- data.gov.uk ("great trails": 0 results)
- spatialdata.gov.scot

**Finding: there is no open dataset of Scotland's Great Trails.** The only route published is the **John Muir Way**, and its two records disagree:
- The Open Data Hub says "Available under the Open Government Licence", with attribution "© SNH , © CSGN , Contains Ordnance Survey data © Crown copyright and database right (2020)".
- [spatialdata.gov.scot](https://spatialdata.gov.scot/geonetwork/srv/api/records/4e8b4f67-3a34-472e-8e59-c7f6a5ce3218) says "Public Sector (Scotland) End User Licence".

scotlandsgreattrails.com is a brand site ("Site content © Rucksack Readers & licensors 2026") with no downloads.

**⚠ Unverified:** nature.scot pages returned 403 (a bot challenge), including the Great Trails map page and an FOI response titled "SIR176141 - Scotland's Great Trails". A dataset could exist that we couldn't see.

**For Hiking:** for the West Highland Way and Great Glen Way, cross-check against the officially published distances only. Optionally, email NatureScot (data_supply@nature.scot) to ask for the Great Trails lines under OGL.

---

## Mountain Bothies Association

**Primary sources:** <https://www.mountainbothies.org.uk/bothies/location-map/>, an example bothy page <https://www.mountainbothies.org.uk/bothies/wales/nant-rhys/>, and the OSM import guidelines <https://wiki.openstreetmap.org/wiki/Import/Guidelines>.

**Findings**
- **No open dataset.** There's no download (GPX, KML or CSV). The MBA's location maps are "provided under licence by the OS at no cost to the Association".
- **Locations are public, but not reusable.** Bothy pages show grid references (e.g. "Grid Ref: LR135: SN 837 793"). The only rights statement is "© Copyright Mountain Bothies Association…", and there is no terms-of-use page.
- **Bothy Code:** bothies are "available by courtesy of the owners. Please respect this privilege".
- **OSM side:** the OSM wiki lists "Mountain Bothies Association" as an example `operator` value for `tourism=wilderness_hut`. No MBA import into OSM is documented. The import guidelines would require written permission ("you must obtain explicit, written permission").
- **⚠ Unverified:** the MBA's change of policy on publishing locations (reported around 2009) is described only by secondary sources. We found no MBA statement about third-party apps.

**Recommendation:**
- Show bothies from **OSM only**: `tourism=wilderness_hut`, plus `amenity=shelter` with `shelter_type=basic_hut`.
- Optionally badge the ones tagged `operator=Mountain Bothies Association`, and link to the MBA's page for each bothy.
- Don't copy MBA data in bulk without written permission. Drop PLAN task D5, or turn it into "ask the MBA for permission".

---

## Basemaps

### OpenFreeMap

**Primary sources:** <https://openfreemap.org/> (FAQ), <https://openfreemap.org/tos/>, <https://github.com/hyperknot/openfreemap>, and the OpenMapTiles [README and licence](https://github.com/openmaptiles/openmaptiles).

**Terms**
- **No key and no limits:** "There's no registration, no user database, no API keys, and no cookies." "There are no limits on the number of map views or requests."
- **Commercial use:** "Is commercial usage allowed?" "Yes."
- **No guarantees:** it "may discontinue it at any time without notice".

**Attribution:** "OpenFreeMap © OpenMapTiles Data from OpenStreetMap". It's added automatically from the style's TileJSON. "The OpenMapTiles and OpenStreetMap parts are required by their licenses. The OpenFreeMap part is optional." The OpenMapTiles schema licence says: "Products or services using maps derived from OpenMapTiles schema need to visibly credit 'OpenMapTiles.org' or reference 'OpenMapTiles' with a link to https://openmaptiles.org/."

**Offline and bulk (from the terms):**
- "Your app may let users download areas for offline use if each download is":
  - "at most 3,000 tiles and at most 50 MB"
  - "made with at most 4 parallel requests"
  - "sent with a unique User-Agent identifying your app". Web apps are exempt: "browsers send a Referer automatically, which is enough".
- "Larger areas or long routes can be saved as several separate downloads… each started by the user and each within these limits."
- Any other automated collection is not allowed.

**Self-hosting:** "weekly full planet downloads in Btrfs, MBTiles and PMTiles formats". The code is MIT. **Tiles stop at z14**, so anything closer is overzoomed.

### Protomaps

**Primary sources**
- <https://github.com/protomaps/basemaps> (licensing section)
- <https://docs.protomaps.com/basemaps/downloads>
- <https://docs.protomaps.com/pmtiles/cli#extract>
- <https://docs.protomaps.com/deploy/cloudflare>
- <https://protomaps.com/api>
- <https://github.com/protomaps/PMTiles>
- Build metadata: <https://build-metadata.protomaps.dev/builds.json>

**Licence:** "All code is BSD-3 / Map design is CC0 / Tilesets are ODbL, attribute OSM". The daily build is "distributed as an Open Database License Produced Work (OpenStreetMap attribution required)". Other data in it is "also ODbL" (OSM-derived land and water) or public domain (Natural Earth). The PMTiles reference code is BSD-3, and the spec is public domain or CC0.

**Attribution:** "Web maps and native apps that use this Produced Work must visibly attribute © OpenStreetMap". Crediting Protomaps is optional: "you are not required to do so". The suggested text is "Protomaps © OpenStreetMap".

**The daily planet build**
- The 2026-12-28 build is 140,628,144,500 bytes (about 141 GB), z0–z15. The docs' "roughly 120 gigabytes" is out of date.
- "hotlinking to these downloads are discouraged. Instead, you should copy the tileset to your own Cloud Storage."
- Extract a region with `pmtiles extract <planet-url> gb.pmtiles --bbox=… --maxzoom=15`, or `--region=gb.geojson`. The source "may be local or remote".
- **Measured (A5):** the UK and Ireland (bbox `-11.0,49.8,2.0,61.0`), z0–z15, from the 2026-12-28 build is 3,161,480,644 bytes (about 3.2 GB, 980,575 tile entries). `pmtiles extract` took under 2 minutes and transferred 3.3 GB. `scripts/basemap/refresh-basemap.ts` rebuilds it monthly.

**Hosted API:** api.protomaps.com "requires an API key" and "is free for non-commercial use. For commercial use, become a GitHub Sponsor". It has a "soft limit of 1,000,000 tile requests per month". It isn't suitable for us.

**Naming rule:** "If you… provide a tiles API based on them, you must name your product or service something different from Protomaps." This only matters if we ever offer a public tile API.

**Fonts and sprites:** from [protomaps/basemaps-assets](https://github.com/protomaps/basemaps-assets). The fonts (Noto Sans) are under the SIL Open Font License, and the sprites are derived from MIT-licensed icons. Self-hosting is supported, so we can put them on R2 and cache them for offline use. Keep `OFL.txt` and the MIT notice alongside them.

### OSMF tile server, for contrast

`tile.openstreetmap.org` is ruled out ([tile usage policy](https://operations.osmfoundation.org/policies/tiles/)): "Prohibited: bulk downloading ('scraping') and offline use".

### Recommendation for offline mode (PLAN A5)

**Self-host a Protomaps extract on R2 and serve it from our Worker** (see [R2 + PMTiles](#r2--pmtiles-serving-pattern) for how). It is the only option that legally lets us pre-download corridor tiles in bulk to a user's device without per-download caps. It reaches z15, which matches the "up to zoom 15" corridor in A5. The only obligation is that "© OpenStreetMap" stays visible, offline too.

Notes:
- **OpenFreeMap is fine for Phase 1 online use.** Its offline allowance (3,000 tiles, 50 MB, only up to z14) could even cover short trips. Rough estimate: a 6 km corridor at z15 is around 1,000 tiles per 100 km, so long routes would need splitting into several downloads.
- **Switching schemas costs a restyle.** OpenFreeMap uses the OpenMapTiles schema and Protomaps uses its own, so styles don't carry over. Moving straight to self-hosted Protomaps once the skeleton is up avoids building the style twice. This is a judgement call for the coordinator; a GB extract plus a small Worker route is not much work.
- **Limit and pace corridor downloads.** Each one costs Worker requests, plus R2 reads on cache misses. A later option is to build one small `.pmtiles` file per trip in a background job, which a client can then fetch in a few requests.

---

## Terrain tiles for hillshade

### Mapterhorn (exists, actively maintained)

**Primary sources:** <https://mapterhorn.com>, <https://mapterhorn.com/faq/>, <https://mapterhorn.com/data-access/>, <https://download.mapterhorn.com/attribution.json>, and <https://tiles.mapterhorn.com/tilejson.json>.

**Who runs it:** "currently maintained by Oliver Wipfli", with admin access shared with Brandon Liu and Sascha Brawer, and funded by the NLnet NGI0 Core Fund. It's hosted on Cloudflare: "Cloudflare is generously supporting Mapterhorn with R2 Object Storage, Workers, and bandwidth." Last release 0.0.13, updated 2026-12-17.

**Licence:**
- Code: BSD-3.
- Data: "Mapterhorn does not add its own license to the aggregated dataset." Each source keeps its own licence, and they "aim to only include source datasets that are licensed similar to CC-BY or are less restrictive".
- GB sources are Environment Agency LiDAR DTM 1 m (England), Scottish Government LiDAR, and Welsh Government and NRW LiDAR, all OGL, plus Copernicus GLO-30 globally.

**Format:** "Terrarium-encoded terrain rgb tiles as lossless webp images with 512 pixel width", "bundled into multiple PMTiles archives". `planet.pmtiles` covers z0–z12, and regional archives go to z17.
- Endpoint: `https://tiles.mapterhorn.com/{z}/{x}/{y}.webp`
- TileJSON: `https://tiles.mapterhorn.com/tilejson.json`
- It works with MapLibre `raster-dem` (`encoding: terrarium`). Mapterhorn publishes a MapLibre hillshade example.

**Usage:**
- "Currently it does not have rate-limiting."
- The endpoint may be used "for commercial and non-commercial purposes".
- "Yes, you can download the PMTiles archives and self-host them."
- "offline storage and caching is in accordance with the source data licenses".

**Attribution:** "You can link to https://mapterhorn.com/attribution for a full list". The default TileJSON credit is "© Mapterhorn" linking there. The Copernicus licence requires its own notice to be shown, so we print the Copernicus credit in full as well as the link (see [snippets](#attribution-snippets)).

**Caveats:** no published terms of service or SLA. For production, self-host the GB regional archive on R2 next to the basemap.

### AWS Terrain Tiles (Mapzen / Tilezen joerd)

**Primary sources:** <https://registry.opendata.aws/terrain-tiles/>, <https://github.com/tilezen/joerd/blob/master/docs/attribution.md>, and <https://github.com/tilezen/joerd/blob/master/docs/formats.md>.

**Details**
- Bucket `s3://elevation-tiles-prod` (us-east-1), with an EU replica `elevation-tiles-prod-eu`. Not requester-pays.
- Formats: `terrarium` PNG, `normal` PNG, `geotiff` and `skadi`, at z0–z15.
- Licence: per source, listed in attribution.md, which warns that "you are responsible for researching each project to follow their license terms".
- Sources seen for GB tiles: UK LiDAR, EU-DEM, SRTM, GMTED and ETOPO1. The required lines include:
  - "United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved;"
  - "Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers;"
  - "…SRTM terrain data courtesy of the U.S. Geological Survey."
  - "Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration"
- **Frozen:** sample tiles are dated November 2017, and the code was last pushed in March 2021. No usage limits are published.

**Recommendation:** use **Mapterhorn** for hillshade. It's newer, higher resolution (EA LiDAR to z17 in England), comes as PMTiles we can self-host, and is easier to credit. Keep AWS Terrain Tiles only as a fallback.

---

## Open-Meteo

**Primary sources:** <https://open-meteo.com/en/terms>, <https://open-meteo.com/en/pricing>, and <https://open-meteo.com/en/licence>.

**Free tier:** "Less than 10'000 API calls per day, 5'000 per hour and 600 per minute", and 300,000 per month. "Rate limits are applied by IP addresses and application". A call with more than 10 variables or more than two weeks of data counts as several calls.

**Non-commercial vs commercial (from the terms):**
- Non-commercial includes "Private or non-profit websites or apps that do not have subscriptions or advertising". "Voluntary donations, including contributions through a tip jar, are permitted."
- Commercial is "Websites or apps that have subscriptions or display advertisements".

**Paid plans:** "A subscription grants a commercial use licence and an API key for the dedicated customer endpoint at customer-api.open-meteo.com… only the domain and key parameter differ". Tiers are Standard (1M calls a month), Professional (5M) and Enterprise. ⚠ Prices load in a JavaScript widget and weren't captured.

**Data licence:** CC BY 4.0. "You must include a link next to any location Open-Meteo data are displayed", e.g. `<a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>`.

**Caveat:** Open-Meteo lists "UK Met Office (CC-BY-SA Licence)" as an upstream source, but presents all its output as CC BY 4.0. ⚠ Whether share-alike carries through is not stated.

**For Hiking:** the free API is fine while the app is free with no ads or subscriptions. Calls come from Worker IPs, so cache forecasts per grid cell in KV to stay under the per-IP limits.

---

## Cloudflare facts

All checked on 2026-12-28 against developers.cloudflare.com. Dates in brackets are each page's `dateModified`.

### D1

Sources: [Limits](https://developers.cloudflare.com/d1/platform/limits/) (2026-12-23), [SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/) (2026-12-08), [Import and export](https://developers.cloudflare.com/d1/best-practices/import-export-data/) (2026-12-08), [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/), [Read replication](https://developers.cloudflare.com/d1/best-practices/read-replication/), and the [virtual table export changelog](https://developers.cloudflare.com/changelog/post/2026-11-12-d1-export-virtual-tables/).

| Fact (Workers Paid) | Value |
|---|---|
| Max database size | **10 GB**. "the 10 GB limit of a D1 database cannot be further increased." |
| Max storage per account | 1 TB (can be raised on request) |
| Databases per account | **1,000,000**. "The first 100,000 databases are included. Each database above 100,000 costs $0.10 per month." |
| D1 bindings per Worker | **About 5,000** (the 1 MB script-metadata limit, about 150 bytes per binding) |
| Max SQL statement length | 100 KB |
| Max bound parameters per query | **100** |
| Max string, BLOB or row size | 2 MB |
| Max columns per table | 100 |
| Max query duration | 30 s (also applies to a whole `batch()` call) |
| Queries per Worker invocation | 10,000 by default, configurable up to 10 million. A `db.batch()` counts as one. |
| Max query result size | **50 MB** (enforced from 2026-11-04) |
| Simultaneous D1 connections per invocation | 6 |
| `LIKE`/`GLOB` pattern | 50 bytes max |
| Compound `SELECT` terms | 5 max |
| Batch limits | Per-statement limits apply to each statement inside `db.batch()`. A batch is one transaction: "If a statement fails or D1 cannot commit the transaction, none of the changes in the batch take effect" ([D1 Worker API](https://developers.cloudflare.com/d1/worker-api/d1-database/)). D1 rejects `BEGIN`/`COMMIT`. |
| FTS5 | **Yes.** "FTS5 module for full-text search (including `fts5vocab`)." |
| JSON and math functions | Yes |
| R*Tree | **⚠ Not on the D1 reference pages.** A Cloudflare changelog entry (2026-11-12) talks about exporting databases with "spatial index tables using the `R*Tree` module", which implies it's enabled. Test `CREATE VIRTUAL TABLE … USING rtree` before relying on it. |
| Time Travel | Restore to any minute within 30 days, always on, no extra cost |
| Each database | "inherently single-threaded". One Durable Object per database. Read replicas need the Sessions API (⚠ GA status unclear). |

**Bulk loading**
- `wrangler d1 execute <db> --remote --file=dump.sql` and the REST `/import` endpoint ("Init upload… Upload to R2… Start ingestion… Poll until complete") both accept files **up to 5 GiB**, "matching the R2 upload limit".
- The 100 KB-per-statement limit still applies during import. Split big multi-row `INSERT`s, or you get "Statement too long".
- Remove `BEGIN TRANSACTION`/`COMMIT` from the dump. Raw `.sqlite3` files can't be imported, so convert them to SQL first.

**Export with virtual tables:** the docs page still says export "is not supported for virtual tables". The 2026-11-12 changelog adds `--compatibility sqlite3_cli_only` (`dump_options.compatibility` in the API), which can export them, but "You cannot import it back into D1". So a database with FTS5 tables can't be round-tripped by export. Rely on Time Travel, and on rebuilding from the import job, for recovery.

### Workers: previews and versions

Sources:
- [Version URLs](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/) (2026-12-16; the old `/workers/configuration/previews/` URL redirects here)
- [Previews](https://developers.cloudflare.com/workers/previews/) (2026-11-30)
- [Previews resources and isolation](https://developers.cloudflare.com/workers/previews/resources/)
- [Workers Builds branch builds](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/) (2026-12-09)
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) (2026-12-22)

**Version URLs (formerly "preview URLs") do share production's bindings.** "A Version URL runs one uploaded version against your production resources". "An aliased Version URL runs against your production resources". "For branches and pull requests, use Previews instead."

Version URL details:
- Aliases come from `wrangler versions upload --preview-alias <alias>`, giving `<alias>-<worker>.<subdomain>.workers.dev`.
- Alias rules: lowercase letters, numbers and dashes, starting with a letter. The alias and Worker name together must not exceed 63 characters.
- Only workers.dev. Retained for 30 days. Not available for Workers with Durable Objects. No Workers Logs.

**The current way to get per-PR previews is Workers Previews**, a separate product:
- "Each Preview is configured with its own variables, secrets, and bindings, served on its own URL".
- `npx wrangler preview [--name pr-42]` needs **Wrangler 4.135.0 or later**.
- "Previews do not inherit production settings. Define them in the `previews` block". Secrets are the exception within a Preview: each `wrangler preview` upload keeps the secrets of that Preview's latest deployment (wrangler 4.177, `assemblePreviewDeploymentSettings`), and a new Preview starts with the Preview base config's secrets; wrangler doesn't read production's Worker secrets for a Preview. D1, R2 and KV are isolated by binding each Preview to separate resources ("Two Previews sharing the same `database_id` share rows").
- URLs: `<preview>-<worker>.<subdomain>.workers.dev`, or `<preview>.app.example.com` on a custom domain with `previews_enabled`. Only the workers.dev URL gets `X-Robots-Tag: noindex`.
- Limits: 500 Previews per Worker and 100 deployments per Preview (oldest deleted automatically). Clean up with `wrangler preview delete --name <name>`.
- Limitations: "Routes and Cron Triggers target production". Service bindings call the deployed Worker. Queue consumers can't target a Preview.
- Workers Builds now uses Previews by default and comments the URL on the PR. We deploy from GitHub Actions instead, so we run `wrangler preview --name pr-<n>` there.
- ⚠ Preview naming rules aren't documented.

**Workers runtime:** 128 MB memory per isolate. CPU time 30 s by default, configurable up to 5 minutes. Worker size 64 MiB.

### Cloudflare Access (for `/admin`)

Sources:
- [Zero Trust plans](https://www.cloudflare.com/plans/zero-trust-services/)
- [Workers + Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
- [Application paths](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)
- [Validating the JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)

**Free plan:** "Free Plan Best for teams under 50 users… $0 forever… 50 user limit". Pay-as-you-go is $7 per user per month. ⚠ The 50 figure is on the marketing page only, not in the developer docs.

**Protecting `/admin`**
- Create a self-hosted application with the domain `hiking.questionablefocus.com/admin`, with no trailing `/*`, because `example.com/alpha/*` "does not cover `example.com/alpha`". Sub-paths inherit the policy.
- Access is deny-by-default.

**Checking the user in the Worker:** the new `ctx.access` has a catch: "Workers with Static Assets execute behind an internal router Worker… the router does not pass `ctx.access` to the user Worker". Our React Router app uses static assets, so **validate the `Cf-Access-Jwt-Assertion` header ourselves**:
- Use `jose` `createRemoteJWKSet` and `jwtVerify`, with issuer `https://<team>.cloudflareaccess.com` and audience set to the application's AUD tag.
- Keys rotate every 6 weeks.
- Don't rely on the edge rule alone.

### R2 + PMTiles serving pattern

Sources:
- [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) (2026-12-08)
- [R2 limits](https://developers.cloudflare.com/r2/platform/limits/) (2026-12-15)
- [R2 pricing](https://developers.cloudflare.com/r2/pricing/) (2026-12-15)
- [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/) (2026-12-04)
- [Workers Cache](https://developers.cloudflare.com/workers/cache/) (2026-11-28)
- [Protomaps Cloudflare guide](https://docs.protomaps.com/deploy/cloudflare)
- [PMTiles serverless Worker source](https://github.com/protomaps/PMTiles/blob/main/serverless/cloudflare/src/index.ts)

**The pattern:** the Worker turns `/{name}/{z}/{x}/{y}.mvt` into byte-range reads of one `.pmtiles` object in R2. It calls `bucket.get(key, { range: { offset, length } })`, keeps the archive header and directories cached in memory, and stores each finished tile response (a 200) in `caches.default`. The Protomaps guide sets `CACHE_CONTROL` to `public, max-age=86400` by default and needs `ALLOWED_ORIGINS` for CORS.

**Caveats**
- **Single ranges only:** "R2 supports a single byte range… specifies multiple ranges, R2 reads the full object."
- **Big uploads must be multipart:** max object 5 TiB, but single-part uploads stop at 5 GiB. Use rclone or the S3 API. The dashboard upload is limited to 300 MB.
- **Cache API:**
  - `cache.put` throws on a `206 Partial Content` response, so cache whole tile responses, never the raw ranges.
  - The cache is per data centre ("not compatible with tiered caching").
  - Protomaps says "the worker must be assigned a zone on your own domain, not `workers.dev`" for caching to work. ⚠ The Cache API page no longer says this explicitly, so assume a custom domain is needed.
- **The new Workers Cache doesn't suit raw archives:** it "strips the `Range` header before invoking your Worker" and caches responses up to 512 MB at launch. Use it only for per-tile responses, if at all.
- **Purging is zone-wide.** Protomaps recommends a dedicated zone. Versioned archive names (e.g. `gb-20270101.pmtiles`) avoid purges altogether.
- **Latency:** "Cloudflare R2 is known to have higher latency (500ms or higher)" on cache misses.
- **Cost:**
  - Class B (`GetObject`) is $0.36 per million, with 10M free per month. ⚠ That a ranged GET counts as one Class B operation is assumed, not documented.
  - No egress fees.
  - **Storage goes from $0.015 to $0.0185 per GB-month for new subscriptions from 1 Jan 2027.** The full planet would cost about $2.60 a month.

### Cloudflare Containers

Sources: [Limits and instance types](https://developers.cloudflare.com/containers/platform/limits/) (2026-12-21) and [Pricing](https://developers.cloudflare.com/containers/platform/pricing/) (2026-12-07). Containers became generally available on 2026-04-13.

| Instance type | vCPU | Memory | Disk |
|---|---|---|---|
| lite | 1/16 | 256 MiB | 2 GB |
| basic | 1/4 | 1 GiB | 4 GB |
| standard-1 | 1/2 | 4 GiB | 8 GB |
| standard-2 | 1 | 6 GiB | 12 GB |
| standard-3 | 2 | 8 GiB | 16 GB |
| standard-4 | 4 | 12 GiB | 20 GB |

- Custom instance types can go up to **8 vCPU, 24 GiB memory and 40 GB disk** per instance (raised on 2026-12-17). The image size limit equals the disk size. Total image storage is 50 GB per account.
- Billed per 10 ms. CPU is charged on active use only.
- **For the import jobs:** the UK extract is about 2.3 GB of PBF, and osmium needs working space. `standard-4`, or a custom type with more disk, would fit the GB jobs.
- Workflows (to orchestrate them): up to 25,000 steps, up to 5 minutes of CPU per step, unlimited wall-clock time per step, and 1 MiB per step result ([limits](https://developers.cloudflare.com/workflows/reference/limits/)).

---

## What this means for Hiking

### Concrete obligations

1. **Show "© OpenStreetMap" on every map, always**, linked to <https://www.openstreetmap.org/copyright>.
   - Put it on our own route and places sources, not only through the basemap style.
   - Visible without interaction. It may collapse to an (i) after the user interacts or after five seconds.
   - The same applies in offline mode.
2. **Credit the basemap as its style requires.** For OpenFreeMap that's "OpenFreeMap © OpenMapTiles Data from OpenStreetMap", where the OpenMapTiles credit is required. For self-hosted Protomaps it's "Protomaps © OpenStreetMap", where the Protomaps credit is optional but kind.
3. **Credit the elevation source** on `/data` and in GPX files, with the "produced using Copernicus WorldDEM-30…" notice and its liability sentence. Map pages link to `/data` from the map's attribution ("Sources and licences"), and pages without a map name Copernicus in their footer line (the user's decision on 2026-12-30, to keep the pages' credits short). If we choose OS Terrain 50 for Great Britain, use "Contains OS data © Crown copyright and database right 2026" with a link to OGL v3 instead.
4. **Publish a `/data` (licences) page**, linked from every map's attribution and every other page's footer, that:
   - lists every source and its full notice
   - says our routes and places data is an ODbL Derivative Database built from the named Geofabrik extract and date
   - links to the method (the import scripts) or offers the data on request (ODbL 4.6)
5. **Put licence notices inside every GPX file** (see [snippet](#gpx-metadata)). Treat GPX downloads as ODbL database extracts.
6. **Don't mix sources within a property or category:**
   - Never fill elevation with OSM `ele` tags.
   - Never merge a non-OSM bothy list with OSM bothies.
   - Keep official distances (Natural England) in their own field.
7. **When weather arrives:** show "Weather data by Open-Meteo.com" next to the forecast, and stay ad-free, or move to a paid plan.
8. **Hillshade (later):** show "© Mapterhorn" linked to <https://mapterhorn.com/attribution>, plus the Copernicus and OGL LiDAR notices.

### Risks

- **The ODbL 4.6 offer against a private repo.** If the import scripts stay private, we must be ready to send the derived database, or a description of the method, to anyone who asks. Publishing the import scripts (or the whole repo) is the simplest way to comply. This is the user's call; see [open items](#unverified-and-open-items).
- **GPX classification.** It's ambiguous whether GPX is a database extract. We take the cautious reading, which costs only a metadata block.
- **Copernicus is a surface model.** Ascent may come out high in wooded or built-up stretches. Phase 0 should compare it against OS Terrain 50 and published figures, as planned.
- **Free services without an SLA.** OpenFreeMap ("may discontinue it at any time") and Mapterhorn (no terms). Self-hosting both on R2 removes the dependency.
- **Scotland has no official geometry to cross-check against.** Use published distances only.
- **Platform details to test before depending on them:** D1 R*Tree, the Cache API on workers.dev, and the D1 read replication status.

### Recommended choices, and changes for PLAN.md

- **PLAN 1.10, preview gotcha (needs updating).** The concern is correct for Version URLs and `--preview-alias`, but Cloudflare now has **Workers Previews**, where each preview has its own bindings. We can bind every PR preview to a shared `hiking-preview` D1, R2 and KV through the `previews` block, under the same Worker. That replaces the plan for a separate `hiking-preview` Worker. It needs Wrangler 4.135.0 or later. Cron Triggers don't run on previews, which doesn't matter because our imports run on GitHub Actions.
- **PLAN 1.6 and A6, Access.** The free plan covers up to 50 users. Validate the Access JWT in the Worker, because `ctx.access` isn't passed to Workers that use static assets.
- **PLAN 1.6 basemap.** OpenFreeMap is legally fine for Phase 1. Consider going to self-hosted Protomaps on R2 early, so the map style is built once. Self-hosted Protomaps is required for A5 offline.
- **PLAN A5 offline.** Serve corridor tiles from our own Protomaps extract (z15) on R2, through the Worker, on the custom domain so caching works. Self-host the fonts and sprites in the same bucket.
- **PLAN 1.5 and D5 bothies.** Use OSM only. Replace D5 with "ask the MBA for permission", or drop it.
- **PLAN 1.3 and D2 source extract.** Use Geofabrik's `united-kingdom-latest.osm.pbf` (Great Britain plus Northern Ireland, 2.3 GB) instead of the GB extract plus a Northern Ireland cut from the Ireland extract.
- **PLAN 1.3 cross-check sources.** England: Natural England "National Trails (England)" (OGL). Wales: NRW "National Trails" (OGL). Scotland: no open dataset, so use published distances.
- **PLAN 1.4 elevation.** Either source works legally. OS Terrain 50 is Great Britain only, so Northern Ireland routes need Copernicus regardless.
- **PLAN 1.6 and 1.7 D1.** The numbers hold: 10 GB per database, about 5,000 bindings, FTS5 supported. Two things to design for:
  - 100 bound parameters per query: chunk bulk inserts accordingly.
  - The 50 MB result limit.

  For bulk loads from GitHub Actions, generate SQL files of up to 5 GiB, with each statement under 100 KB, and load them with `wrangler d1 execute --remote --file`.
- **README attribution.** Switch the Copernicus line to the "produced using…" form. (Not changed in this PR. The coordinator owns README and PLAN edits.)

---

## Attribution snippets

These are the canonical strings to copy into the app. The sections above quote the sources as evidence. The OS and Natural England strings contain a year: use the release year of the data we import, and update it when an import moves to a newer release.

### App footer / `/data` page

Map pages credit the data in the map's attribution alone: "© OpenStreetMap" (linked to its copyright page), the basemap's credit, and a link to the full page:

```html
<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a>
<a href="/data">Sources and licences</a>
```

Pages without a map end with one short footer line, which links to the full page:

```html
<footer aria-label="Data credits">
  <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · Elevation: Copernicus ·
  <a href="/data">Sources and licences</a>
</footer>
```

Full notices for the `/data` page. Copy them verbatim, and remove the lines for sources we don't use:

```html
<section id="data-licences">
  <h2>Data sources and licences</h2>

  <h3>Routes and places</h3>
  <p>
    Route and place data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>,
    available under the <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License (ODbL) 1.0</a>.
    Hiking's routes and places database is a Derivative Database of OpenStreetMap, built from the
    <a href="https://download.geofabrik.de/">Geofabrik</a> extract dated {EXTRACT_DATE}.
    The method used to produce it is published at {IMPORT_SCRIPTS_URL}. A copy of the derived data is available on request.
  </p>

  <h3>Elevation</h3>
  <p>
    Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018
    provided under COPERNICUS by the European Union and ESA; all rights reserved.
    The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability
    for any use of the Copernicus WorldDEM-30.
  </p>
  <!-- If OS Terrain 50 is used for Great Britain: -->
  <p>
    Contains OS data © Crown copyright and database right 2026, licensed under the
    <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>.
  </p>

  <h3>Basemap</h3>
  <!-- Phase 1 (OpenFreeMap): -->
  <p>
    <a href="https://openfreemap.org/">OpenFreeMap</a> © <a href="https://openmaptiles.org/">OpenMapTiles</a>
    Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>.
  </p>
  <!-- Self-hosted Protomaps: -->
  <p>
    <a href="https://github.com/protomaps/basemaps">Protomaps</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>.
    Fonts: Noto Sans, SIL Open Font License.
  </p>

  <!-- If official trail lines are shown: -->
  <h3>National Trails</h3>
  <p>
    © Natural England copyright. Contains Ordnance Survey data © Crown copyright and database right 2026.
    Contains Natural Resources Wales information © Natural Resources Wales and Database Right. All rights Reserved.
    Contains Ordnance Survey Data. Ordnance Survey Licence number AC0000849444. Crown Copyright and Database Right.
    Licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>.
  </p>

  <!-- Later: hillshade and weather -->
  <p>
    Hillshade: <a href="https://mapterhorn.com/attribution">© Mapterhorn</a>, using Copernicus GLO-30 (notice above),
    and LiDAR terrain data © Environment Agency, Scottish Government, and Welsh Government and NRW, licensed under the
    <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>.
  </p>
  <p><a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a> (CC BY 4.0).</p>
</section>
```

Caption under the elevation profile on route pages. This is the Copernicus Article 6(b) notice, shown where the adapted data appears:

```html
<p class="elevation-credit">
  Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018
  provided under COPERNICUS by the European Union and ESA; all rights reserved.
</p>
```

On the map, give our overlay sources their own `attribution` so the OSM credit doesn't depend on the basemap style:

```js
// MapLibre source definition for our route and places overlays
{
  type: "geojson",
  data: routesUrl,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}
```

### GPX metadata

GPX 1.1 allows one `<copyright>` element and any number of `<link>` elements in `<metadata>`, in the order name, desc, author, copyright, link, time. The OSM licence goes in `<copyright>`. The elevation notice and the Copernicus liability sentence go in `<desc>`, because the Copernicus licence requires them to travel with the data.

```xml
<metadata>
  <name>{ROUTE_NAME}</name>
  <desc>Route and place data © OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0: https://opendatacommons.org/licenses/odbl/1-0/ (see https://www.openstreetmap.org/copyright). Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30. Data sources and licences: https://hiking.questionablefocus.com/data</desc>
  <author>
    <name>Hiking</name>
    <link href="https://hiking.questionablefocus.com"/>
  </author>
  <copyright author="OpenStreetMap contributors">
    <license>https://opendatacommons.org/licenses/odbl/1-0/</license>
  </copyright>
  <link href="https://www.openstreetmap.org/copyright">
    <text>© OpenStreetMap contributors (ODbL)</text>
  </link>
  <link href="https://hiking.questionablefocus.com/data">
    <text>Data sources and licences</text>
  </link>
  <time>{GENERATED_AT_ISO8601}</time>
</metadata>
```

`{ROUTE_NAME}` comes from OSM `name` tags, which can contain `&`, `<` and quote marks. XML-escape it, or build the file with an XML serialiser rather than string templates, so a route name can't break or inject into the file.

If OS Terrain 50 supplies the elevation, replace the Copernicus sentences in `<desc>` with: "Elevation contains OS data © Crown copyright and database right 2026, licensed under the Open Government Licence v3.0: https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/".

---

## Unverified and open items

**Couldn't verify from a primary source**
- **MapLibre's compact attribution:** whether it starts expanded and collapses on interaction. Check in a browser in Phase 1.
- **D1 R*Tree:** implied only by a changelog entry, not on the reference pages. Test it.
- **D1 read replication:** whether it's out of beta.
- **Cache API on `*.workers.dev`:** the docs no longer say clearly. Assume a custom domain is needed.
- **R2 ranged GETs:** that each counts as one Class B operation.
- **Access free plan:** the 50-user figure appears on the marketing page only.
- **Workers Previews:** naming rules aren't documented.
- **Protomaps:** the hosted API's full terms (the terms and FAQ pages return 404).
- **Open-Meteo:** the prices, and whether the Met Office's CC-BY-SA terms carry through to its output.
- **NatureScot:** pages blocked automated access (403), so a Great Trails dataset may exist that we couldn't see. The John Muir Way's licence is inconsistent between its two records.
- **MBA:** its policy on publishing locations, and any stance on apps.
- **OSMF guidance:** there is none on GPX files specifically, or on whether a basemap's credit covers an overlay. The Trivial Transformations guideline is marked as a proposal on its own page.

**Questions for the user**
1. **Publish the import scripts?** ODbL 4.6 requires us to offer users the derived data or the method that produced it. The repo is private. The options are:
   - make the import code public (simplest)
   - be ready to send a database dump on request
2. **Ads?** Showing ads would move Open-Meteo to a paid plan. The OSM, Copernicus, OGL and Protomaps licences all allow commercial use.
