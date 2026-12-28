/**
 * The seed data in fixtures/seed/: `core.routes` rows (fixtures/seed/routes/, with the R2 objects they point to)
 * and `places-gb.places` rows (fixtures/seed/places/), exactly as stored in D1. Shared by the seeding script and
 * the Worker tests, so all of them load the same data. Imported by both Node and the Workers test runtime, so it
 * must not import Node modules.
 */

export const ROUTES_SEED_DIRECTORY = "fixtures/seed/routes";
export const PLACES_SEED_FILE = "fixtures/seed/places/places.json";

export type RowValue = string | number | null;

/** A row: column name to value, as D1 stores it (JSON as text, booleans as 0 or 1). */
export type Row = Record<string, RowValue> & { id: string };

/** A `core.routes` row. */
export type RouteRow = Row & {
  slug: string;
  geometry_key: string;
  profile_key: string;
};

type SeededTable = "routes" | "places";

/** An upsert with `?` placeholders. Upserts (never INSERT OR REPLACE) keep the routes_fts index in step. */
export function upsertStatement(table: SeededTable, row: Row): { sql: string; values: RowValue[] } {
  const columns = Object.keys(row);
  const updates = columns.filter((column) => column !== "id").map((column) => `${column} = excluded.${column}`);
  return {
    sql: `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")}) ON CONFLICT (id) DO UPDATE SET ${updates.join(", ")}`,
    values: Object.values(row),
  };
}

function sqlLiteral(value: RowValue): string {
  if (value === null) return "NULL";
  if (typeof value === "number") return String(value);
  return `'${value.replaceAll("'", "''")}'`;
}

/** The same upsert with the values written in, for `wrangler d1 execute --file`. */
export function upsertSql(table: SeededTable, row: Row): string {
  const { sql, values } = upsertStatement(table, row);
  let valueIndex = 0;
  return `${sql.replace(/\?/g, () => sqlLiteral(values[valueIndex++]))};`;
}
