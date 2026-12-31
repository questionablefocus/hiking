import type { RouteDetail } from "~/lib/route-data";
import { isWebLink } from "~/lib/web-links";

import { TextLink } from "../TextLink";

const OSM_BROWSE_URL = "https://www.openstreetmap.org";

/** Links to the route's operator, its website and its source on OpenStreetMap. */
export function RouteLinks({ route }: { route: RouteDetail }) {
  return (
    <section aria-label="Links" className="space-y-3">
      <ul className="space-y-1 text-sm">
        {route.operator && <li>{`Managed by ${route.operator}`}</li>}
        {isWebLink(route.website) && (
          <li>
            <TextLink href={route.website}>Official website</TextLink>
          </li>
        )}
        <li>
          <TextLink href={`${OSM_BROWSE_URL}/${route.sourceRef}`}>View on OpenStreetMap</TextLink>
        </li>
      </ul>
    </section>
  );
}
