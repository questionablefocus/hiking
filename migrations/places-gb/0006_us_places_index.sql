-- US places (PLAN D6) get an index of their own. Lookups along a route read every place of a category in the route's
-- latitude band, and the US trails' bands (31-49 N) cover every European row: a whole-PCT water lookup would read
-- ~87k rows. Queries for US routes say country = 'us', so SQLite uses this partial index and reads US rows only
-- (data-spike/d6/FINDINGS.md section 3.5). Created before any US row exists, it costs no writes now; each US row
-- written later writes one more index entry. Columns and indexes are documented in docs/schema.md.

CREATE INDEX places_us_category_lat_lon ON places (category, lat, lon) WHERE country = 'us';
