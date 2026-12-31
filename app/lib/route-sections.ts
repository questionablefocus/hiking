/** The route page's sections someone can hide on /settings (PLAN A11), as HiddenRouteSections.tsx hides them. */
export const ROUTE_SECTIONS = [
  "elevationProfile",
  "terrain",
  "stages",
  "alternatives",
  "places",
  "linksAndData",
] as const;
export type RouteSection = (typeof ROUTE_SECTIONS)[number];

export const ROUTE_SECTION_LABELS: Record<RouteSection, string> = {
  elevationProfile: "Elevation profile",
  terrain: "Difficulty and surface",
  stages: "Stages",
  alternatives: "Alternatives and links",
  places: "Places along the route",
  linksAndData: "Links and data",
};

export function routeSectionsIn(value: unknown): RouteSection[] | null {
  if (!Array.isArray(value)) return null;
  return ROUTE_SECTIONS.filter((section) => value.includes(section));
}

/** Marks a route page section, for HiddenRouteSections.tsx to hide when it's switched off. */
export function routeSectionAttribute(section: RouteSection) {
  return { "data-route-section": section };
}
