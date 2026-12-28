/**
 * Turns the seed data in data-spike/output/seed/ (see its README) into `core.routes` rows and R2 objects.
 * Shared by the local and preview seeding script and the Worker tests, so both load the same data.
 * Imported by both Node and the Workers test runtime, so it must not import Node modules.
 */

export const SEED_DIRECTORY = "data-spike/output/seed";

/** A row of seed routes.json. Fields added to `core.routes` after the spike are optional. */
export interface SeedRoute {
  id: string;
  slug: string;
  kind?: "route" | "stage" | "variant";
  parent_id: string | null;
  position?: number | null;
  source: string;
  source_ref: string;
  countries: string[];
  name: string;
  ref: string | null;
  network: string | null;
  operator: string | null;
  website: string | null;
  waymark: string | null;
  distance_m: number;
  distance_official_m?: number | null;
  ferry_m?: number;
  piece_count?: number;
  max_gap_m?: number;
  ascent_m: number | null;
  descent_m: number | null;
  min_ele_m: number | null;
  max_ele_m: number | null;
  roundtrip: boolean;
  sac_scale_share?: Record<string, number>;
  surface_share?: Record<string, number>;
  min_lon: number;
  min_lat: number;
  max_lon: number;
  max_lat: number;
  geometry_key: string;
  profile_key: string;
  imported_at: string;
  source_updated_at: string | null;
}

export type RouteRowValue = string | number | null;

/** Column name to value, in the shape `core.routes` stores it (JSON as text, booleans as 0 or 1). */
export type RouteRow = Record<string, RouteRowValue>;

export function routeRowFromSeed(seed: SeedRoute): RouteRow {
  return {
    id: seed.id,
    slug: seed.slug,
    kind: seed.kind ?? "route",
    parent_id: seed.parent_id,
    position: seed.position ?? null,
    source: seed.source,
    source_ref: seed.source_ref,
    countries: JSON.stringify(seed.countries),
    name: seed.name,
    ref: seed.ref,
    network: seed.network,
    operator: seed.operator,
    website: seed.website,
    waymark: seed.waymark,
    distance_m: seed.distance_m,
    distance_official_m: seed.distance_official_m ?? null,
    ferry_m: seed.ferry_m ?? 0,
    piece_count: seed.piece_count ?? 1,
    max_gap_m: seed.max_gap_m ?? 0,
    ascent_m: seed.ascent_m,
    descent_m: seed.descent_m,
    min_ele_m: seed.min_ele_m,
    max_ele_m: seed.max_ele_m,
    roundtrip: seed.roundtrip ? 1 : 0,
    sac_scale_share: JSON.stringify(seed.sac_scale_share ?? {}),
    surface_share: JSON.stringify(seed.surface_share ?? {}),
    min_lon: seed.min_lon,
    min_lat: seed.min_lat,
    max_lon: seed.max_lon,
    max_lat: seed.max_lat,
    geometry_key: seed.geometry_key,
    profile_key: seed.profile_key,
    imported_at: seed.imported_at,
    source_updated_at: seed.source_updated_at,
  };
}

/** An upsert with `?` placeholders. Upserts (never INSERT OR REPLACE) keep the routes_fts index in step. */
export function upsertRouteStatement(row: RouteRow): { sql: string; values: RouteRowValue[] } {
  const columns = Object.keys(row);
  const updates = columns.filter((column) => column !== "id").map((column) => `${column} = excluded.${column}`);
  return {
    sql: `INSERT INTO routes (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")}) ON CONFLICT (id) DO UPDATE SET ${updates.join(", ")}`,
    values: Object.values(row),
  };
}

function sqlLiteral(value: RouteRowValue): string {
  if (value === null) return "NULL";
  if (typeof value === "number") return String(value);
  return `'${value.replaceAll("'", "''")}'`;
}

/** The same upsert with the values written in, for `wrangler d1 execute --file`. */
export function upsertRouteSql(row: RouteRow): string {
  const { sql, values } = upsertRouteStatement(row);
  let valueIndex = 0;
  return `${sql.replace(/\?/g, () => sqlLiteral(values[valueIndex++]))};`;
}
