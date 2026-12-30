/** Places along a route, as the API returns them and the UI uses them. Safe to import in the browser. */

/** Somewhere to sleep, on by default on the route page. */
export const PLACES_TO_STAY = ["campsite", "bothy", "hut", "hostel", "guesthouse", "hotel"] as const;
/** Useful for the day's walk: off by default, turned on together. */
export const USEFUL_STOPS = ["water", "shop", "pub", "cafe", "station"] as const;
export const PLACE_CATEGORIES = [...PLACES_TO_STAY, ...USEFUL_STOPS] as const;

export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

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
};

/** What to call a place with no name, rather than repeating its kind as if it were one. */
const UNNAMED_PLACE_NAMES: Record<PlaceCategory, string> = {
  campsite: "Unnamed campsite",
  bothy: "Unnamed bothy or shelter",
  hut: "Unnamed mountain hut",
  hostel: "Unnamed hostel or albergue",
  guesthouse: "Unnamed B&B or guest house",
  hotel: "Unnamed hotel",
  water: "Unnamed water point",
  shop: "Unnamed shop",
  pub: "Unnamed pub",
  cafe: "Unnamed café",
  station: "Unnamed station",
};

/** A place's name, or "Unnamed campsite" (and so on) if it has none. */
export function placeName(place: { name: string | null; category: PlaceCategory }): string {
  return place.name ?? UNNAMED_PLACE_NAMES[place.category];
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
};

export const DEFAULT_PLACES_RADIUS_M = 2000;

/** Places near a point on the route (a night's stop) are looked for this far either way along it. */
export const NEAR_POINT_WINDOW_M = 3000;
export const MAX_PLACES_RADIUS_M = 5000;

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
  /** How far the place is from the nearest point of the route, in metres. */
  distanceOffRouteM: number;
  /** How far along the route that nearest point is, in kilometres. */
  kmAlongRoute: number;
  osmUrl: string;
}
