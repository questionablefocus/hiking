import { env } from "cloudflare:workers";

import seedPlaces from "../../fixtures/seed/places/places.json";
import { type Row, upsertStatement } from "../../scripts/lib/seed-rows";

export const SEED_PLACES: Row[] = seedPlaces;

export async function insertPlaces(places: Row[]) {
  await env.PLACES_GB_DB.batch(
    places.map((place) => {
      const { sql, values } = upsertStatement("places", place);
      return env.PLACES_GB_DB.prepare(sql).bind(...values);
    }),
  );
}

/** A place for one test, with the columns the places table needs. */
export function fixturePlace(fields: Pick<Row, "id"> & Partial<Record<string, string | number | null>>): Row {
  const [, sourceType, sourceId] = fields.id.split(":");
  return {
    source: "osm",
    source_ref: `${sourceType}:${sourceId}`,
    category: "campsite",
    name: null,
    lat: 0,
    lon: 0,
    website: null,
    attributes: "{}",
    imported_at: "2026-12-28T16:43:43Z",
    source_updated_at: null,
    ...fields,
  };
}
