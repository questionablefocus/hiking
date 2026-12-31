/** Route books as the pages use them. Safe to import in the browser. */

import type { DistanceUnits } from "./distance-unit-definitions";
import { formatDistance } from "./format";
import type { RouteSummary } from "./route-data";

/** A published book as the browse page lists it: its routes counted and their distances added up. */
export interface RouteBookSummary {
  slug: string;
  title: string;
  /** Free text, e.g. "England". */
  area: string;
  routeCount: number;
  distanceM: number;
}

/** One of a book's routes, with the editor's note about it, if any. */
export interface RouteBookEntry {
  route: RouteSummary;
  note: string | null;
}

export interface RouteBook {
  slug: string;
  title: string;
  area: string;
  /** Plain text: paragraphs separated by blank lines. */
  intro: string;
  /** Only the book's routes that are still main routes, in the book's order. */
  entries: RouteBookEntry[];
}

/** The intro's paragraphs: separated by blank lines, each trimmed, empty ones dropped. */
export function introParagraphs(intro: string): string[] {
  return intro
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
}

export type RouteBookTotals = Pick<RouteBookSummary, "area" | "routeCount" | "distanceM">;

/** How many routes a book shows and how far they come to altogether. */
export function bookTotalsOf({ area, entries }: RouteBook): RouteBookTotals {
  return {
    area,
    routeCount: entries.length,
    distanceM: entries.reduce((total, { route }) => total + route.distanceM, 0),
  };
}

/** "England · 12 routes · 1,234 km": the book's area (if it has one), how many routes and how far altogether. */
export function bookFacts({ area, routeCount, distanceM }: RouteBookTotals, units: DistanceUnits): string {
  const routes = `${routeCount} ${routeCount === 1 ? "route" : "routes"}`;
  return [area, routes, formatDistance(distanceM, units)].filter(Boolean).join(" · ");
}
