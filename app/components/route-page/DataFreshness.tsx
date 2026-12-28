import type { RouteDetail } from "~/lib/route-data";

function formatDate(isoTime: string): string {
  return new Date(isoTime).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** When the route was last edited on OpenStreetMap and when we last imported it. */
export function DataFreshness({ route }: { route: RouteDetail }) {
  const lastEdited = route.sourceUpdatedAt
    ? `last edited on OpenStreetMap on ${formatDate(route.sourceUpdatedAt)}, `
    : "";
  return (
    <p className="text-xs text-stone-600">{`Route data ${lastEdited}imported ${formatDate(route.importedAt)}.`}</p>
  );
}
