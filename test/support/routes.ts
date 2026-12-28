import { env } from "cloudflare:workers";

import seedRoutes from "../../data-spike/output/seed/routes.json";
import { routeRowFromSeed, type SeedRoute, upsertRouteStatement } from "../../scripts/lib/seed-routes";

export async function insertRoutes(routes: SeedRoute[]) {
  const statements = routes.map((route) => {
    const { sql, values } = upsertRouteStatement(routeRowFromSeed(route));
    return env.CORE_DB.prepare(sql).bind(...values);
  });
  await env.CORE_DB.batch(statements);
}

export function seedRoute(slug: string): SeedRoute {
  const route = seedRoutes.find((candidate) => candidate.slug === slug);
  if (!route) throw new Error(`No seed route ${slug}`);
  return route;
}

/** A stage, variant or extra route, borrowing its geometry and profile from a seed route. */
export function fixtureRoute(fields: Partial<SeedRoute> & Pick<SeedRoute, "id" | "slug" | "name">): SeedRoute {
  return { ...seedRoute("west-highland-way"), parent_id: null, ...fields };
}
