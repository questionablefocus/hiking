import { env } from "cloudflare:workers";

import seedRoutes from "../../fixtures/seed/routes/routes.json";
import { type RouteRow, type RouteRowValue, upsertRouteStatement } from "../../scripts/lib/seed-routes";

export const SEED_ROUTES: RouteRow[] = seedRoutes;

export async function insertRoutes(routes: RouteRow[]) {
  await env.CORE_DB.batch(
    routes.map((route) => {
      const { sql, values } = upsertRouteStatement(route);
      return env.CORE_DB.prepare(sql).bind(...values);
    }),
  );
}

export function seedRoute(slug: string): RouteRow {
  const route = SEED_ROUTES.find((candidate) => candidate.slug === slug);
  if (!route) throw new Error(`No seed route ${slug}`);
  return route;
}

/** An extra route for one test, borrowing the West Highland Way's figures, geometry and profile. */
export function fixtureRoute(
  fields: Record<string, RouteRowValue> & { id: string; slug: string; name: string },
): RouteRow {
  return { ...seedRoute("west-highland-way"), ...fields };
}
