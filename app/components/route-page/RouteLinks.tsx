import type { RouteDetail } from "~/lib/route-data";

import { TextLink } from "../TextLink";

const OSM_BROWSE_URL = "https://www.openstreetmap.org";

/** OSM tags are free text, so only http and https links are shown. */
function isWebLink(url: string | null): url is string {
  return url !== null && /^https?:\/\//i.test(url);
}

/** GPX download, and links to the route's operator, its website and its source on OpenStreetMap. */
export function RouteLinks({ route }: { route: RouteDetail }) {
  return (
    <section aria-label="Links" className="space-y-3">
      <a
        href={`/api/routes/${route.slug}/gpx`}
        download={`${route.slug}.gpx`}
        className="flex min-h-11 items-center justify-center rounded-lg bg-accent-700 px-4 font-semibold text-white hover:bg-accent-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600"
      >
        Download GPX
      </a>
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
