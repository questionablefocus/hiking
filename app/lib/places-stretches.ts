/**
 * The stretches a very long route's places are looked up by (PLAN D6): a route over WHOLE_ROUTE_PLACES_LIMIT_M (the
 * US long trails) is never looked up whole, only a stretch at a time. Safe to import in the browser.
 */

import { MAX_PLACES_STRETCH_KM, WHOLE_ROUTE_PLACES_LIMIT_M } from "./place-data";

/** A stage longer than MAX_PLACES_STRETCH_KM, or a long route with no stages, is offered in pieces this long. */
const STRETCH_PIECE_KM = 50;

/** Part of a route to look places up along: a stage, or a stretch of one (or of the route) by km along it. */
export interface PlacesStretch {
  key: string;
  label: string;
  /** The route or stage whose places are looked up. */
  slug: string;
  /** From and to km along that route or stage; the whole of it when absent. */
  stretchKm?: [number, number];
}

interface RoutePart {
  slug: string;
  name: string;
  distanceM: number;
}

/**
 * The stretches to offer for a route too long to look up whole: each stage, with stages too long for one lookup cut
 * into 50 km pieces, or the route itself in 50 km pieces if it has no stages. Null for any other route.
 */
export function placesStretchesOf(route: RoutePart & { stages: readonly RoutePart[] }): PlacesStretch[] | null {
  if (route.distanceM <= WHOLE_ROUTE_PLACES_LIMIT_M) return null;
  const parts = route.stages.length > 0 ? route.stages : [route];
  return parts.flatMap((part) =>
    part.distanceM <= MAX_PLACES_STRETCH_KM * 1000
      ? [{ key: part.slug, label: part.name, slug: part.slug }]
      : piecesOf(part),
  );
}

function piecesOf(part: RoutePart): PlacesStretch[] {
  const lengthKm = Math.ceil(part.distanceM / 1000);
  const pieces: PlacesStretch[] = [];
  for (let fromKm = 0; fromKm < lengthKm; fromKm += STRETCH_PIECE_KM) {
    const toKm = Math.min(fromKm + STRETCH_PIECE_KM, lengthKm);
    pieces.push({
      key: `${part.slug}/${fromKm}`,
      label: `${part.name}, km ${fromKm}–${toKm}`,
      slug: part.slug,
      stretchKm: [fromKm, toKm],
    });
  }
  return pieces;
}
