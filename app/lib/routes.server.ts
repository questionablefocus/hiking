import { env } from "cloudflare:workers";

import { readCachedText, writeCachedText } from "./edge-cache.server";
import {
  type BoundingBox,
  DEFAULT_ROUTE_LIST_LIMIT,
  NATIONAL_NETWORK_CODES,
  type NetworkFilter,
  type LengthShare,
  type RouteDetail,
  type RouteGeometry,
  type RouteKind,
  type ParentLink,
  type RouteLink,
  type RouteSummary,
} from "./route-data";
import { type ElevationProfile, estimateWalkingSeconds } from "./walking-time";

/** Reads `core.routes` (D1) and the route geometry and profiles (R2). Columns are described in docs/schema.md. */

export interface RouteFilters {
  bbox?: BoundingBox;
  /** Words from a route's name or ref. Each word matches as a prefix. */
  nameQuery?: string;
  minDistanceM?: number;
  maxDistanceM?: number;
  maxAscentM?: number;
  roundtrip?: boolean;
  /** National and international trails, or the rest. */
  network?: NetworkFilter;
  kind?: RouteKind;
  limit?: number;
}

const WALKING_TIME_CACHE_TTL_SECONDS = 90 * 24 * 60 * 60;

interface RouteSummaryRow {
  id: string;
  slug: string;
  kind: RouteKind;
  name: string;
  ref: string | null;
  distance_m: number;
  ascent_m: number | null;
  descent_m: number | null;
  roundtrip: number;
  min_lon: number;
  min_lat: number;
  max_lon: number;
  max_lat: number;
  profile_key: string;
  imported_at: string;
}

interface RouteDetailRow extends RouteSummaryRow {
  parent_id: string | null;
  source: string;
  source_ref: string;
  countries: string;
  network: string | null;
  operator: string | null;
  website: string | null;
  waymark: string | null;
  distance_official_m: number | null;
  ferry_m: number;
  piece_count: number;
  min_ele_m: number | null;
  max_ele_m: number | null;
  sac_scale_share: string;
  surface_share: string;
  geometry_key: string;
  source_updated_at: string | null;
}

const SUMMARY_COLUMNS = [
  "id",
  "slug",
  "kind",
  "name",
  "ref",
  "distance_m",
  "ascent_m",
  "descent_m",
  "roundtrip",
  "min_lon",
  "min_lat",
  "max_lon",
  "max_lat",
  "profile_key",
  "imported_at",
]
  .map((column) => `routes.${column}`)
  .join(", ");

/** Turns what someone typed into an FTS5 query that matches each word as a prefix, or null if there are no words. */
function nameSearchExpression(nameQuery: string): string | null {
  const words = nameQuery.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  return words ? words.map((word) => `"${word}"*`).join(" ") : null;
}

function routeListQuery(filters: RouteFilters): { sql: string; values: (string | number)[] } {
  const conditions = ["routes.kind = ?"];
  const values: (string | number)[] = [filters.kind ?? "route"];
  const addCondition = (condition: string, ...conditionValues: (string | number)[]) => {
    conditions.push(condition);
    values.push(...conditionValues);
  };

  if (filters.bbox) {
    const [west, south, east, north] = filters.bbox;
    addCondition(
      "routes.max_lon >= ? AND routes.min_lon <= ? AND routes.max_lat >= ? AND routes.min_lat <= ?",
      west,
      east,
      south,
      north,
    );
  }
  if (filters.minDistanceM !== undefined) addCondition("routes.distance_m >= ?", filters.minDistanceM);
  if (filters.maxDistanceM !== undefined) addCondition("routes.distance_m <= ?", filters.maxDistanceM);
  if (filters.maxAscentM !== undefined) addCondition("routes.ascent_m <= ?", filters.maxAscentM);
  if (filters.roundtrip !== undefined) addCondition("routes.roundtrip = ?", filters.roundtrip ? 1 : 0);
  const nationalCodes = NATIONAL_NETWORK_CODES.map(() => "?").join(", ");
  if (filters.network === "national") addCondition(`routes.network IN (${nationalCodes})`, ...NATIONAL_NETWORK_CODES);
  if (filters.network === "regional") {
    addCondition(`(routes.network IS NULL OR routes.network NOT IN (${nationalCodes}))`, ...NATIONAL_NETWORK_CODES);
  }

  const searchExpression = filters.nameQuery ? nameSearchExpression(filters.nameQuery) : null;
  if (searchExpression) addCondition("routes_fts MATCH ?", searchExpression);
  const from = searchExpression ? "routes_fts JOIN routes ON routes.rowid = routes_fts.rowid" : "routes";
  const orderBy = searchExpression ? "routes_fts.rank, routes.name" : "routes.name";

  values.push(filters.limit ?? DEFAULT_ROUTE_LIST_LIMIT);
  return {
    sql: `SELECT ${SUMMARY_COLUMNS} FROM ${from} WHERE ${conditions.join(" AND ")} ORDER BY ${orderBy} LIMIT ?`,
    values,
  };
}

/** Reads a JSON object stored in R2, or null if there is no such object. */
async function readJsonObject<T>(key: string): Promise<T | null> {
  const object = await env.ASSETS_BUCKET.get(key);
  return object ? object.json<T>() : null;
}

export function readRouteProfile(profileKey: string): Promise<ElevationProfile | null> {
  return readJsonObject<ElevationProfile>(profileKey);
}

/** A route's walking time (null if it has no profile), and the import it was worked out for. */
type WalkingTimes = Record<string, { importedAt: string; seconds: number | null }>;

const WALKING_TIMES_CACHE_KEY = "walking-seconds/v3";

/**
 * At most this many profiles are read from R2 to work out walking times in one request: few enough that parsing
 * the longest routes' profiles stays near the Free plan's 10 ms of CPU, and the reads (with the cache read and
 * write) leave room under its 50 subrequests for the rest of a page. A longer list shows the rest without a time
 * until later requests have filled them in. A stopgap until the routes import works the times out itself.
 */
const MOST_PROFILE_READS_PER_REQUEST = 15;

/**
 * Walking time at Tobler's standard pace for each route, worked out from its profile once per import. All routes'
 * times are cached together under one key, so a list of any length costs one cache read (and one write when
 * something was missing). Null for a route with no profile, or one whose time isn't worked out yet.
 */
async function standardWalkingSeconds(rows: RouteSummaryRow[]): Promise<Map<string, number | null>> {
  const cachedText = await readCachedText(WALKING_TIMES_CACHE_KEY);
  const times: WalkingTimes = cachedText ? (JSON.parse(cachedText) as WalkingTimes) : {};
  const isCurrent = (row: RouteSummaryRow) => times[row.id]?.importedAt === row.imported_at;
  const missing = rows.filter((row) => !isCurrent(row)).slice(0, MOST_PROFILE_READS_PER_REQUEST);

  const profiles = await Promise.all(missing.map((row) => readRouteProfile(row.profile_key)));
  missing.forEach((row, index) => {
    const profile = profiles[index];
    // A missing profile is remembered too, so it isn't read again (taking a place in the cap) until the next import.
    if (!profile) console.warn(`Route ${row.id} has no elevation profile at ${row.profile_key}`);
    const seconds = profile ? Math.round(estimateWalkingSeconds(profile)) : null;
    times[row.id] = { importedAt: row.imported_at, seconds };
  });
  if (missing.length > 0)
    await writeCachedText(WALKING_TIMES_CACHE_KEY, JSON.stringify(times), WALKING_TIME_CACHE_TTL_SECONDS);

  return new Map(rows.map((row) => [row.id, isCurrent(row) ? times[row.id].seconds : null]));
}

function routeSummaryFrom(row: RouteSummaryRow, walkingSeconds: number | null): RouteSummary {
  return {
    slug: row.slug,
    kind: row.kind,
    name: row.name,
    ref: row.ref,
    distanceM: row.distance_m,
    ascentM: row.ascent_m,
    descentM: row.descent_m,
    roundtrip: row.roundtrip === 1,
    bbox: [row.min_lon, row.min_lat, row.max_lon, row.max_lat],
    walkingSeconds,
  };
}

/** Summaries of these routes, with their walking times looked up together. */
async function routeSummariesFrom(rows: RouteSummaryRow[]): Promise<RouteSummary[]> {
  const walkingSeconds = await standardWalkingSeconds(rows);
  return rows.map((row) => routeSummaryFrom(row, walkingSeconds.get(row.id) ?? null));
}

export async function listRoutes(filters: RouteFilters = {}): Promise<RouteSummary[]> {
  const { sql, values } = routeListQuery(filters);
  const { results } = await env.CORE_DB.prepare(sql)
    .bind(...values)
    .all<RouteSummaryRow>();
  return routeSummariesFrom(results);
}

async function findRouteRow(column: "slug" | "id", value: string): Promise<RouteDetailRow | null> {
  return env.CORE_DB.prepare(`SELECT * FROM routes WHERE ${column} = ?`).bind(value).first<RouteDetailRow>();
}

async function findParentLink(parentId: string | null): Promise<ParentLink | null> {
  if (!parentId) return null;
  const row = await env.CORE_DB.prepare(
    `SELECT parent.slug, parent.name, grandparent.slug AS grandparent_slug, grandparent.name AS grandparent_name
     FROM routes AS parent LEFT JOIN routes AS grandparent ON grandparent.id = parent.parent_id
     WHERE parent.id = ?`,
  )
    .bind(parentId)
    .first<RouteLink & { grandparent_slug: string | null; grandparent_name: string | null }>();
  if (!row) return null;
  const grandparent =
    row.grandparent_slug !== null && row.grandparent_name !== null
      ? { slug: row.grandparent_slug, name: row.grandparent_name }
      : null;
  return { slug: row.slug, name: row.name, parent: grandparent };
}

/** A route's stages (in walking order) and then its variants. */
async function listChildRouteRows(parentId: string): Promise<RouteSummaryRow[]> {
  const { results } = await env.CORE_DB.prepare(
    `SELECT ${SUMMARY_COLUMNS} FROM routes WHERE parent_id = ? ORDER BY kind = 'variant', position, name`,
  )
    .bind(parentId)
    .all<RouteSummaryRow>();
  return results;
}

/** The sections inside a route's stages (stages of its stages), in walking order. */
async function listSectionRows(routeId: string): Promise<(RouteSummaryRow & { parent_id: string })[]> {
  const { results } = await env.CORE_DB.prepare(
    `SELECT ${SUMMARY_COLUMNS}, routes.parent_id FROM routes
     WHERE routes.parent_id IN (SELECT id FROM routes WHERE parent_id = ? AND kind = 'stage') AND routes.kind = 'stage'
     ORDER BY routes.parent_id, routes.position, routes.name`,
  )
    .bind(routeId)
    .all<RouteSummaryRow & { parent_id: string }>();
  return results;
}

export function findRouteBySlug(slug: string): Promise<RouteDetail | null> {
  return findRouteBy("slug", slug);
}

/** A route by its ID, which saved plans keep because slugs can change. */
export function findRouteById(id: string): Promise<RouteDetail | null> {
  return findRouteBy("id", id);
}

async function findRouteBy(column: "slug" | "id", value: string): Promise<RouteDetail | null> {
  const row = await findRouteRow(column, value);
  if (!row) return null;
  const [parent, childRows, sectionRows] = await Promise.all([
    findParentLink(row.parent_id),
    listChildRouteRows(row.id),
    listSectionRows(row.id),
  ]);
  const [summary, ...summaries] = await routeSummariesFrom([row, ...childRows, ...sectionRows]);
  const children = summaries.slice(0, childRows.length);
  const sections = summaries.slice(childRows.length);
  const sectionsOf = (stageId: string) => sections.filter((_, index) => sectionRows[index].parent_id === stageId);
  const stages = childRows.flatMap((childRow, index) =>
    childRow.kind === "stage" ? [{ ...children[index], sections: sectionsOf(childRow.id) }] : [],
  );
  const variants = children.filter((child) => child.kind === "variant");
  return {
    ...summary,
    id: row.id,
    source: row.source,
    sourceRef: row.source_ref,
    countries: JSON.parse(row.countries) as string[],
    network: row.network,
    operator: row.operator,
    website: row.website,
    waymark: row.waymark,
    distanceOfficialM: row.distance_official_m,
    ferryM: row.ferry_m,
    pieceCount: row.piece_count,
    minEleM: row.min_ele_m,
    maxEleM: row.max_ele_m,
    sacScaleShare: JSON.parse(row.sac_scale_share) as LengthShare,
    surfaceShare: JSON.parse(row.surface_share) as LengthShare,
    importedAt: row.imported_at,
    sourceUpdatedAt: row.source_updated_at,
    parent,
    stages,
    variants,
  };
}

export interface RouteFiles {
  id: string;
  slug: string;
  name: string;
  /** ISO codes of the countries the route passes through. */
  countries: string[];
  geometryKey: string;
  profileKey: string;
}

/** Where a route's geometry and elevation profile are stored in R2, and which countries it passes through. */
export async function findRouteFiles(slug: string): Promise<RouteFiles | null> {
  const row = await env.CORE_DB.prepare(
    `SELECT id, slug, name, countries, geometry_key AS geometryKey, profile_key AS profileKey
     FROM routes WHERE slug = ?`,
  )
    .bind(slug)
    .first<Omit<RouteFiles, "countries"> & { countries: string }>();
  return row ? { ...row, countries: JSON.parse(row.countries) as string[] } : null;
}

export function readRouteGeometry(geometryKey: string): Promise<RouteGeometry | null> {
  return readJsonObject<RouteGeometry>(geometryKey);
}

/**
 * Reads a route file for sending on as it is. Pass the request's headers so a conditional request
 * (If-None-Match) whose copy is still current gets the object's metadata without its body.
 */
export function readRouteFile(key: string, requestHeaders: Headers): Promise<R2ObjectBody | R2Object | null> {
  return env.ASSETS_BUCKET.get(key, { onlyIf: requestHeaders });
}

/** The current slug of a route that used to be at `oldSlug`, or null if no route did (docs/schema.md). */
export async function findCurrentSlugFor(oldSlug: string): Promise<string | null> {
  const row = await env.CORE_DB.prepare(
    `SELECT routes.slug FROM route_slug_aliases JOIN routes ON routes.id = route_slug_aliases.route_id
     WHERE route_slug_aliases.old_slug = ?`,
  )
    .bind(oldSlug)
    .first<{ slug: string }>();
  return row?.slug ?? null;
}
