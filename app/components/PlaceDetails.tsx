import type { DistanceUnits } from "~/lib/distance-unit-definitions";
import { formatDistance, formatShortDistance } from "~/lib/format";
import { PLACE_CATEGORY_COLOURS, PLACE_CATEGORY_LABELS, placeName } from "~/lib/place-data";
import type { StarredPlace } from "~/lib/trip-plan";
import { isWebLink } from "~/lib/web-links";

import { CategoryDot } from "./PlaceKindChips";

const linkClassName = "text-sm font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800";

/** A place's own website, or its OpenStreetMap page if it has none. */
export function PlaceLink({
  website,
  osmUrl,
  className,
}: {
  website: string | null;
  osmUrl: string;
  className?: string;
}) {
  const hasWebsite = isWebLink(website);
  return (
    <a
      href={hasWebsite ? website.trim() : osmUrl}
      target="_blank"
      rel="noreferrer"
      className={className ? `${className} ${linkClassName}` : linkClassName}
    >
      {hasWebsite ? "Website" : "View on OpenStreetMap"}
    </a>
  );
}

/** Every way to find out more about a place: its website, its phone number and its OpenStreetMap page. */
export function PlaceContactLinks({ place }: { place: StarredPlace }) {
  const dialablePhone = place.phone?.replaceAll(/[^\d+]/g, "") ?? "";
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1">
      {isWebLink(place.website) && (
        <a href={place.website.trim()} target="_blank" rel="noreferrer" className={linkClassName}>
          Website
        </a>
      )}
      {place.phone && /\d/.test(dialablePhone) && (
        <a href={`tel:${dialablePhone}`} className={linkClassName}>
          {place.phone}
        </a>
      )}
      <a href={place.osmUrl} target="_blank" rel="noreferrer" className={linkClassName}>
        OpenStreetMap
      </a>
    </span>
  );
}

/** A place's name and what it is, where it is along the route and how far off it. */
export function PlaceSummary({ place, units }: { place: StarredPlace; units: DistanceUnits }) {
  return (
    <>
      <span className="flex items-center gap-2 font-semibold text-stone-900">
        <CategoryDot colour={PLACE_CATEGORY_COLOURS[place.category]} />
        {placeName(place, units)}
      </span>
      <span className="block text-stone-700">
        {`${PLACE_CATEGORY_LABELS[place.category]} · ${formatDistance(place.kmAlongRoute * 1000, units)} along · ${formatShortDistance(place.distanceOffRouteM, units)} off the route`}
      </span>
    </>
  );
}
