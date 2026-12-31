import { env } from "cloudflare:workers";

import seedRoutes from "../../fixtures/seed/routes/routes.json";
import { type RouteRow, type RowValue, upsertStatement } from "../../scripts/lib/seed-rows";

export type SeedRouteRow = RouteRow & { distance_m: number };

export const SEED_ROUTES: SeedRouteRow[] = seedRoutes;

export async function insertRoutes(routes: RouteRow[]) {
  await env.CORE_DB.batch(
    routes.map((route) => {
      const { sql, values } = upsertStatement("routes", route);
      return env.CORE_DB.prepare(sql).bind(...values);
    }),
  );
}

export function seedRoute(slug: string): SeedRouteRow {
  const route = SEED_ROUTES.find((candidate) => candidate.slug === slug);
  if (!route) throw new Error(`No seed route ${slug}`);
  return route;
}

export function seedRouteId(slug: string): string {
  return seedRoute(slug).id;
}

/** An extra route for one test, borrowing the West Highland Way's figures, geometry and profile. */
export function fixtureRoute(
  fields: Record<string, RowValue> & { id: string; slug: string; name: string },
): SeedRouteRow {
  return { ...seedRoute("west-highland-way"), ...fields } as SeedRouteRow;
}
