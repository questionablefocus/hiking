/** Places along a route, as the API returns them and the UI uses them. Safe to import in the browser. */

import { DISTANCE_UNITS, type DistanceUnits } from "./distance-unit-definitions";

/** Somewhere to sleep, on by default on the route page. */
export const PLACES_TO_STAY = ["campsite", "bothy", "hut", "hostel", "guesthouse", "hotel"] as const;
/** Useful for the day's walk: off by default, turned on together. */
export const USEFUL_STOPS = ["water", "shop", "pub", "cafe", "station"] as const;
/**
 * Only the places along the US long trails have these (the places import's US categories): shelters you can sleep
 * in, like the Appalachian Trail's lean-tos, and post offices, where thru-hikers collect the food they mailed ahead.
 */
export const US_TRAIL_PLACES = ["shelter", "post_office"] as const;
export const PLACE_CATEGORIES = [...PLACES_TO_STAY, ...USEFUL_STOPS, ...US_TRAIL_PLACES] as const;

export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

/** Each kind of place, plural, as a chip or a list names it. */
export const PLACE_KIND_PLURALS: Record<PlaceCategory, string> = {
  campsite: "Campsites",
  bothy: "Bothies and shelters",
  hut: "Mountain huts",
  hostel: "Hostels and albergues",
  guesthouse: "B&Bs",
  hotel: "Hotels",
  water: "Water",
  shop: "Shops",
  pub: "Pubs",
  cafe: "Cafés",
  station: "Stations",
  shelter: "Trail shelters",
  post_office: "Post offices",
};

export interface PlaceKindGroup {
  legend: string;
  categories: readonly PlaceCategory[];
}

const PLACE_KIND_GROUPS: PlaceKindGroup[] = [
  { legend: "Places to stay", categories: PLACES_TO_STAY },
  { legend: "Useful stops", categories: USEFUL_STOPS },
];

/**
 * Along the US long trails, shelters are places to stay too, and post offices useful stops (US_TRAIL_PLACES): every
 * kind of place there is.
 */
export const ALL_PLACE_KIND_GROUPS: PlaceKindGroup[] = [
  { legend: "Places to stay", categories: [...PLACES_TO_STAY, "shelter"] },
  { legend: "Useful stops", categories: [...USEFUL_STOPS, "post_office"] },
];

/** The kinds of place a route can have, by the countries it passes through. */
export function placeCategoriesFor(countries: readonly string[]): PlaceCategory[] {
  return placeKindGroupsFor(countries).flatMap((group) => group.categories);
}

/** The kinds of place a route can have, grouped, by the countries it passes through. */
export function placeKindGroupsFor(countries: readonly string[]): PlaceKindGroup[] {
  return countries.includes("us") ? ALL_PLACE_KIND_GROUPS : PLACE_KIND_GROUPS;
}

/** The kinds of place a route can have, and the ones of `chosen` among them, in the usual order. */
export function placeCategoriesAlong(countries: readonly string[], chosen: readonly PlaceCategory[]): PlaceCategory[] {
  return placeCategoriesFor(countries).filter((category) => chosen.includes(category));
}

export const PLACE_CATEGORY_LABELS: Record<PlaceCategory, string> = {
  campsite: "Campsite",
  bothy: "Bothy or shelter",
  hut: "Mountain hut",
  hostel: "Hostel or albergue",
  guesthouse: "B&B or guest house",
  hotel: "Hotel",
  water: "Drinking water",
  shop: "Shop",
  pub: "Pub",
  cafe: "Café",
  station: "Station",
  shelter: "Shelter",
  post_office: "Post office",
};

/** What each kind of place is, as a noun in the middle of a sentence. */
const PLACE_KIND_NOUNS: Record<PlaceCategory, string> = {
  campsite: "campsite",
  bothy: "bothy or shelter",
  hut: "mountain hut",
  hostel: "hostel or albergue",
  guesthouse: "B&B or guest house",
  hotel: "hotel",
  water: "water point",
  shop: "shop",
  pub: "pub",
  cafe: "café",
  station: "station",
  shelter: "shelter",
  post_office: "post office",
};

function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * What to call a place with no name, from the OSM tags it has: who runs it and where it is, such as "Co-op shop in
 * Lewes", "National Trust campsite" or "Water point on Mill Lane". Null if it has none of those tags.
 */
export function unnamedPlaceLabel(category: PlaceCategory, tags: Record<string, unknown>): string | null {
  const tag = (key: string) => (typeof tags[key] === "string" && tags[key].trim() !== "" ? tags[key].trim() : null);
  const owner = tag("brand") ?? tag("operator");
  const street = tag("addr:street");
  const town = tag("addr:city");
  const whereabouts = street ? `on ${street}` : town ? `in ${town}` : null;
  if (!owner && !whereabouts) return null;
  const kind = owner ? `${owner} ${PLACE_KIND_NOUNS[category]}` : capitalised(PLACE_KIND_NOUNS[category]);
  return whereabouts ? `${kind} ${whereabouts}` : kind;
}

/** What placeName needs: the place's name, or what to call it without one. */
export interface PlaceToName {
  name: string | null;
  category: PlaceCategory;
  /** See unnamedPlaceLabel. */
  unnamedLabel: string | null;
  kmAlongRoute: number;
}

/**
 * A place's name. Without one, it's called by its OSM tags (unnamedPlaceLabel), or else by its kind and where it is
 * along the route ("Campsite at km 42.3" or "at mile 26.3"), so a list of unnamed places doesn't repeat one word.
 */
export function placeName(place: PlaceToName, units: DistanceUnits): string {
  if (place.name) return place.name;
  if (place.unnamedLabel) return place.unnamedLabel;
  const marker = (place.kmAlongRoute * 1000) / DISTANCE_UNITS[units].metresPerUnit;
  return `${capitalised(PLACE_KIND_NOUNS[place.category])} at ${DISTANCE_UNITS[units].markerName} ${marker.toFixed(1)}`;
}

/** Marker colours on the map, repeated as dots in the list so the two read together. */
export const PLACE_CATEGORY_COLOURS: Record<PlaceCategory, string> = {
  campsite: "#15803d",
  bothy: "#6d28d9",
  hut: "#6d28d9",
  hostel: "#1d4ed8",
  guesthouse: "#be185d",
  hotel: "#be185d",
  water: "#0e7490",
  shop: "#a16207",
  pub: "#7c2d12",
  cafe: "#9a3412",
  station: "#334155",
  shelter: "#4d7c0f",
  post_office: "#b45309",
};

export const DEFAULT_PLACES_RADIUS_M = 2000;

/** How far from a route someone can choose to see places, in metres. */
export const PLACES_RADIUS_CHOICES_M = [1000, DEFAULT_PLACES_RADIUS_M, 5000] as const;
export type PlacesRadiusM = (typeof PLACES_RADIUS_CHOICES_M)[number];

export function isPlacesRadiusM(value: unknown): value is PlacesRadiusM {
  return PLACES_RADIUS_CHOICES_M.some((choiceM) => choiceM === value);
}

/** Places near a point on the route (a night's stop) are looked for this far either way along it. */
export const NEAR_POINT_WINDOW_M = 3000;
export const MAX_PLACES_RADIUS_M = 5000;

/**
 * Where to stock up: shops and post offices are looked up this far from any route, whatever distance is chosen for
 * other kinds, since towns are often off the trail. It's the corridor the US trails' shops and post offices were
 * loaded for (pipelines/places, US_TRAILS).
 */
export const RESUPPLY_PLACES: readonly PlaceCategory[] = ["shop", "post_office"];
export const RESUPPLY_RADIUS_M = 20_000;

export function isResupply(category: PlaceCategory): boolean {
  return RESUPPLY_PLACES.includes(category);
}

/** How far from the route to look for a kind of place: the chosen distance, or RESUPPLY_RADIUS_M for resupply. */
export function lookupRadiusM(category: PlaceCategory, chosenRadiusM: number): number {
  return isResupply(category) ? RESUPPLY_RADIUS_M : chosenRadiusM;
}

/**
 * Places along a route longer than this are only looked up a stretch at a time, never along the whole route: a whole
 * Pacific Crest Trail lookup took 90-220 ms of CPU, against the free plan's 10 ms a request.
 */
export const WHOLE_ROUTE_PLACES_LIMIT_M = 1_000_000;
/** The longest stretch one lookup covers (`from` to `to`, in km along the route). */
export const MAX_PLACES_STRETCH_KM = 300;

export interface PlaceAlongRoute {
  /** `osm:node:<id>`, `osm:way:<id>` or `osm:relation:<id>`. */
  id: string;
  category: PlaceCategory;
  name: string | null;
  lat: number;
  lon: number;
  website: string | null;
  /** A few useful OSM tags, where the place has them: opening hours, phone, fee, beds and so on. */
  attributes: Record<string, string>;
  /** What to call it if it has no name, from its OSM tags (unnamedPlaceLabel); null if it has a name or no such tags. */
  unnamedLabel: string | null;
  /** How far the place is from the nearest point of the route, in metres. */
  distanceOffRouteM: number;
  /** How far along the route that nearest point is, in kilometres. */
  kmAlongRoute: number;
  osmUrl: string;
}

export function isPlaceCategory(value: unknown): value is PlaceCategory {
  return (PLACE_CATEGORIES as readonly unknown[]).includes(value);
}

/** The kinds of place in `value`, a list, keeping only ones that exist, once each, in the usual order; null if it isn't a list. */
export function placeCategoriesIn(value: unknown): PlaceCategory[] | null {
  if (!Array.isArray(value)) return null;
  return PLACE_CATEGORIES.filter((category) => value.includes(category));
}
