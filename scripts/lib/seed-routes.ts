/**
 * The route seed in fixtures/seed/routes/ (see its README): `core.routes` rows exactly as stored in D1, and the
 * R2 objects they point to. Shared by the local and preview seeding script and the Worker tests, so all of them
 * load the same data. Imported by both Node and the Workers test runtime, so it must not import Node modules.
 */

export const SEED_DIRECTORY = "fixtures/seed/routes";

export type RouteRowValue = string | number | null;

/** A `core.routes` row: column name to value, as D1 stores it (JSON as text, booleans as 0 or 1). */
export type RouteRow = Record<string, RouteRowValue> & {
  id: string;
  slug: string;
  geometry_key: string;
  profile_key: string;
};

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
