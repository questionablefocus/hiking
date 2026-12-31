import { env } from "cloudflare:workers";

import {
  type BoundingBox,
  DEFAULT_ROUTE_LIST_LIMIT,
  NATIONAL_NETWORK_CODES,
  type NetworkFilter,
  SHORTEST_LISTED_MAIN_ROUTE_M,
  type LengthShare,
  type RouteDetail,
  type RouteGeometry,
  type RouteKind,
  type ParentLink,
  type Position,
  type RouteLink,
  type RouteSummary,
} from "./route-data";
import { type OverviewWalkingTime, overviewWalkingTimes } from "./route-overview.server";
import type { ElevationProfile } from "./walking-time";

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

export interface RouteSummaryRow {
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
}

interface RouteDetailRow extends RouteSummaryRow {
  local_name: string | null;
  profile_key: string;
  imported_at: string;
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

/** The columns a route summary is made from, for joining `routes` into other queries. */
export const ROUTE_SUMMARY_COLUMNS = [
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
]
  .map((column) => `routes.${column}`)
  .join(", ");

const MAX_NAME_QUERY_LENGTH = 200;
const MAX_NAME_QUERY_TOKENS = 10;

/** Turns what someone typed into an FTS5 query that matches each word as a prefix, or null if there are no words. */
function nameSearchExpression(nameQuery: string): string | null {
  const words = nameQuery
    .slice(0, MAX_NAME_QUERY_LENGTH)
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  return words
    ? words
        .slice(0, MAX_NAME_QUERY_TOKENS)
        .map((word) => `"${word}"*`)
        .join(" ")
    : null;
}

function routeListQuery(filters: RouteFilters): { sql: string; values: (string | number)[] } {
  const conditions = ["routes.kind = ?"];
  const kind = filters.kind ?? "route";
  const values: (string | number)[] = [kind];
  const addCondition = (condition: string, ...conditionValues: (string | number)[]) => {
    conditions.push(condition);
    values.push(...conditionValues);
  };

  if (kind === "route") addCondition("routes.distance_m >= ?", SHORTEST_LISTED_MAIN_ROUTE_M);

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
    sql: `SELECT ${ROUTE_SUMMARY_COLUMNS} FROM ${from} WHERE ${conditions.join(" AND ")} ORDER BY ${orderBy} LIMIT ?`,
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

/** A stretch of a long route's line, every point with its distance along the route (docs/schema.md). */
export interface AlongRouteSection {
  from_m: number;
  to_m: number;
  pieces: { points: Position[]; along_m: number[] }[];
}

export function readAlongRouteSection(key: string): Promise<AlongRouteSection | null> {
  return readJsonObject<AlongRouteSection>(key);
}

function routeSummaryFrom(row: RouteSummaryRow, walkingTime: OverviewWalkingTime | null): RouteSummary {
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
    walkingSeconds: walkingTime?.walkingSeconds ?? null,
    ...(walkingTime?.thruHikeTimeFactor === undefined ? {} : { thruHikeTimeFactor: walkingTime.thruHikeTimeFactor }),
  };
}

/** Summaries of these routes using walking times already loaded by the caller. */
export function routeSummariesWithWalkingTimes(
  rows: RouteSummaryRow[],
  walkingTimes: Map<string, OverviewWalkingTime> | null,
): RouteSummary[] {
  return rows.map((row) => routeSummaryFrom(row, walkingTimes?.get(row.id) ?? null));
}

/** Summaries of these routes, with their walking times looked up together. */
export async function routeSummariesFrom(rows: RouteSummaryRow[]): Promise<RouteSummary[]> {
  return routeSummariesWithWalkingTimes(rows, await overviewWalkingTimes());
}

export async function listRoutes(filters: RouteFilters = {}): Promise<RouteSummary[]> {
  const { sql, values } = routeListQuery(filters);
  const { results } = await env.CORE_DB.prepare(sql)
    .bind(...values)
    .all<RouteSummaryRow>();
  return routeSummariesFrom(results);
}

async function findRouteRow(column: "slug" | "id", value: string): Promise<RouteDetailRow | null> {
  const sql =
    column === "id"
      ? "SELECT * FROM routes WHERE id = coalesce((SELECT new_id FROM route_aliases WHERE old_id = ?1), ?1)"
      : "SELECT * FROM routes WHERE slug = ?";
  return env.CORE_DB.prepare(sql).bind(value).first<RouteDetailRow>();
}

type ParentLinkRow = RouteLink & { grandparent_slug: string | null; grandparent_name: string | null };

function parentLinkFrom(row: ParentLinkRow | undefined): ParentLink | null {
  if (!row) return null;
  const grandparent =
    row.grandparent_slug !== null && row.grandparent_name !== null
      ? { slug: row.grandparent_slug, name: row.grandparent_name }
      : null;
  return { slug: row.slug, name: row.name, parent: grandparent };
}

export function findRouteBySlug(slug: string): Promise<RouteDetail | null> {
  return findRouteBy("slug", slug);
}

/** A route by its ID, which saved plans keep because slugs can change. Follows `route_aliases`. */
export function findRouteById(id: string): Promise<RouteDetail | null> {
  return findRouteBy("id", id);
}

async function findRouteBy(column: "slug" | "id", value: string): Promise<RouteDetail | null> {
  const row = await findRouteRow(column, value);
  if (!row) return null;
  const statements = [
    env.CORE_DB.prepare(
      `SELECT ${ROUTE_SUMMARY_COLUMNS} FROM routes WHERE parent_id = ? ORDER BY kind = 'variant', position, name`,
    ).bind(row.id),
    env.CORE_DB.prepare(
      `SELECT ${ROUTE_SUMMARY_COLUMNS}, routes.parent_id FROM routes
       WHERE routes.parent_id IN (SELECT id FROM routes WHERE parent_id = ? AND kind = 'stage') AND routes.kind = 'stage'
       ORDER BY routes.parent_id, routes.position, routes.name`,
    ).bind(row.id),
    ...(row.parent_id
      ? [
          env.CORE_DB.prepare(
            `SELECT parent.slug, parent.name, grandparent.slug AS grandparent_slug, grandparent.name AS grandparent_name
             FROM routes AS parent LEFT JOIN routes AS grandparent ON grandparent.id = parent.parent_id
             WHERE parent.id = ?`,
          ).bind(row.parent_id),
        ]
      : []),
  ];
  const [childResult, sectionResult, parentResult] = await env.CORE_DB.batch(statements);
  const childRows = childResult.results as RouteSummaryRow[];
  const sectionRows = sectionResult.results as (RouteSummaryRow & { parent_id: string })[];
  const parent = parentLinkFrom((parentResult?.results as ParentLinkRow[] | undefined)?.[0]);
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
    localName: row.local_name,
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
  /** Walking distance in metres. */
  distanceM: number;
  importedAt: string;
}

/** Where a route's geometry and elevation profile are stored in R2, and which countries it passes through. */
export async function findRouteFiles(slug: string): Promise<RouteFiles | null> {
  const row = await env.CORE_DB.prepare(
    `SELECT id, slug, name, countries, geometry_key AS geometryKey, profile_key AS profileKey,
       distance_m AS distanceM, imported_at AS importedAt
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
