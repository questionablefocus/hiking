import { formatDate } from "~/lib/format";
import { describeImportRun, type ImportRun } from "~/lib/import-runs";
import type { RouteDetail } from "~/lib/route-data";

/** When the route was last edited on OpenStreetMap, and which extract and import our copy comes from. */
export function DataFreshness({ route, routesImport }: { route: RouteDetail; routesImport: ImportRun | null }) {
  const lastEdited = route.sourceUpdatedAt
    ? `last edited on OpenStreetMap on ${formatDate(route.sourceUpdatedAt)}, `
    : "";
  const imported = routesImport ? describeImportRun(routesImport) : `imported ${formatDate(route.importedAt)}`;
  return <p className="text-xs text-stone-600">{`Route data ${lastEdited}${imported}.`}</p>;
}
