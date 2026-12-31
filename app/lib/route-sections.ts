/**
 * The route page's sections someone can hide on /settings (PLAN A11). Hidden by CSS from an attribute on `<html>`,
 * set before the page is first drawn (hiddenRouteSectionsScript), so the page cache's one page for everyone shows
 * each person their own, with no flash of what they hid.
 */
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

/** On `<html>`: the hidden sections, space-separated, which app.css hides (`[data-route-section]`). */
export const HIDDEN_ROUTE_SECTIONS_ATTRIBUTE = "data-hide-route-sections";

export function routeSectionsIn(value: unknown): RouteSection[] | null {
  if (!Array.isArray(value)) return null;
  return ROUTE_SECTIONS.filter((section) => value.includes(section));
}

/**
 * Run in `<head>`, before the page is drawn: hides the sections this device chose to hide, unless the server already
 * set them from a signed-in person's account (which wins). `storageKey` is where the device keeps its settings.
 */
export function hiddenRouteSectionsScript(storageKey: string): string {
  return `(function(){var h=document.documentElement;if(h.hasAttribute(${JSON.stringify(HIDDEN_ROUTE_SECTIONS_ATTRIBUTE)}))return;try{var s=JSON.parse(localStorage.getItem(${JSON.stringify(storageKey)}));if(s&&Array.isArray(s.hiddenRouteSections))h.setAttribute(${JSON.stringify(HIDDEN_ROUTE_SECTIONS_ATTRIBUTE)},s.hiddenRouteSections.join(" "))}catch(e){}})()`;
}
