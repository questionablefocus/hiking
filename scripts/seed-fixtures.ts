/**
 * Loads the seed data into D1 and R2, for local development and PR previews. Never production: production data
 * comes from the import jobs.
 *
 *   node scripts/seed-fixtures.ts local|preview
 *
 * `local` loads the routes (fixtures/seed/routes/), the places near two of them (fixtures/seed/places/), a published
 * route book of three of the routes (fixtures/seed/route-books/), a made-up route as long as the Pacific Crest Trail
 * (scripts/lib/long-test-route.ts) and, unless a basemap is already loaded, a tiny Protomaps basemap
 * (fixtures/basemap/) for `?basemap=protomaps`.
 * `preview` loads only the routes: the preview places database already has every UK place from the places import.
 * Run the D1 migrations first. Rows are upserted, so running it again is safe.
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { getPlatformProxy } from "wrangler";

import { type BasemapBuild, CURRENT_BASEMAP_BUILD_KEY } from "../app/lib/basemap-build.ts";
import { forEachInParallel } from "./lib/for-each-in-parallel.ts";
import { longTestRoute } from "./lib/long-test-route.ts";
import { readWranglerConfig, writePreviewD1Config } from "./lib/preview-wrangler-config.ts";
import {
  PLACES_SEED_FILE,
  type Row,
  ROUTES_SEED_DIRECTORY,
  type RouteRow,
  upsertSql,
  upsertStatement,
} from "./lib/seed-rows.ts";

type SeedTarget = "local" | "preview";

const TEMP_DIR = ".wrangler/tmp";
const BASEMAP_FIXTURE_FILE = "fixtures/basemap/ditchling-beacon.pmtiles";
const TEST_BOOK_FILE = "fixtures/seed/route-books/test-book.json";
/** Three tiles around Ditchling Beacon, zoom 13–14, from the 2026-12-28 build. Named apart from real archives. */
const BASEMAP_FIXTURE_BUILD: BasemapBuild = {
  build: "20261228",
  archiveKey: "basemap/fixture-ditchling-beacon.pmtiles",
  archiveBytes: 14727,
  assetsCommit: "none",
};
const PARALLEL_UPLOADS = 6;
const runCommand = promisify(execFile);

/** The parts of the D1 and R2 bindings this script uses (the Workers types aren't loaded for Node scripts). */
interface LocalDatabase {
  prepare(sql: string): { bind(...values: unknown[]): unknown };
  batch(statements: unknown[]): Promise<unknown>;
}

interface LocalBindings {
  CORE_DB: LocalDatabase;
  PLACES_GB_DB: LocalDatabase;
  ASSETS_BUCKET: {
    head(key: string): Promise<unknown>;
    put(key: string, body: Uint8Array | string, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
  };
}

function parseTarget(argument: string | undefined): SeedTarget {
  if (argument === "local" || argument === "preview") return argument;
  throw new Error(`Usage: node scripts/seed-fixtures.ts local|preview (got "${argument}")`);
}

function readSeedRoutes(): RouteRow[] {
  return JSON.parse(readFileSync(path.join(ROUTES_SEED_DIRECTORY, "routes.json"), "utf8"));
}

function readSeedPlaces(): Row[] {
  return JSON.parse(readFileSync(PLACES_SEED_FILE, "utf8"));
}

function upsertAll(database: LocalDatabase, table: "routes" | "places", rows: Row[]) {
  return database.batch(
    rows.map((row) => {
      const { sql, values } = upsertStatement(table, row);
      return database.prepare(sql).bind(...values);
    }),
  );
}

interface TestBook {
  slug: string;
  title: string;
  area: string;
  intro: string;
  routes: { id: string; note: string | null }[];
}

/**
 * The local test book, published, unless a book with its slug is there already (left as it is, so running this again
 * writes nothing). Placed after any books the admin has made.
 */
function seedTestBook(database: LocalDatabase) {
  const book = JSON.parse(readFileSync(TEST_BOOK_FILE, "utf8")) as TestBook;
  const now = new Date().toISOString();
  const statements = [
    database
      .prepare(
        `INSERT INTO route_books (slug, title, area, intro, status, position, created_at, updated_at, published_at)
         VALUES (?1, ?2, ?3, ?4, 'published', (SELECT coalesce(max(position), -1) + 1 FROM route_books), ?5, ?5, ?5)
         ON CONFLICT (slug) DO NOTHING`,
      )
      .bind(book.slug, book.title, book.area, book.intro, now),
  ];
  if (book.routes.length > 0) {
    const placeholders = book.routes.map(() => "(?, ?, ?)").join(", ");
    const values = book.routes.flatMap((route, position) => [route.id, position, route.note]);
    statements.push(
      database
        .prepare(
          `WITH seed_routes (route_id, position, note) AS (VALUES ${placeholders})
           INSERT OR IGNORE INTO route_book_routes (book_id, route_id, position, note)
           SELECT route_books.id, seed_routes.route_id, seed_routes.position, seed_routes.note
           FROM route_books, seed_routes
           WHERE route_books.slug = ?
             AND NOT EXISTS (SELECT 1 FROM route_book_routes WHERE book_id = route_books.id)`,
        )
        .bind(...values, book.slug),
    );
  }
  return database.batch(statements);
}

const OVERVIEW_POINTER_KEY = "overview/current.json";

/**
 * The seed's objects for R2: each route's line and profile, and the files of the browsing overview of them. The
 * overview's pointer is written separately, last, as the routes import does.
 */
function routeObjectsOf(seedRoutes: RouteRow[]): { key: string; file: string; contentType: string }[] {
  const overviewKeys = readdirSync(path.join(ROUTES_SEED_DIRECTORY, "r2", "overview"))
    .map((name) => `overview/${name}`)
    .filter((key) => key !== OVERVIEW_POINTER_KEY);
  return [...seedRoutes.flatMap((seed) => [seed.geometry_key, seed.profile_key]), ...overviewKeys].map((key) => ({
    key,
    file: path.join(ROUTES_SEED_DIRECTORY, "r2", key),
    contentType: key.endsWith(".geojson") ? "application/geo+json" : "application/json",
  }));
}

/** Leaves a real basemap alone (`node scripts/basemap/refresh-basemap.ts local` loads one). */
async function seedFixtureBasemapUnlessLoaded(bucket: LocalBindings["ASSETS_BUCKET"]) {
  if (await bucket.head(CURRENT_BASEMAP_BUILD_KEY)) return;
  await bucket.put(BASEMAP_FIXTURE_BUILD.archiveKey, readFileSync(BASEMAP_FIXTURE_FILE), {
    httpMetadata: { contentType: "application/vnd.pmtiles" },
  });
  await bucket.put(CURRENT_BASEMAP_BUILD_KEY, JSON.stringify(BASEMAP_FIXTURE_BUILD), {
    httpMetadata: { contentType: "application/json" },
  });
}

/**
 * Local: one in-process Miniflare with the same persisted state as `pnpm dev` and `pnpm preview`.
 * (Separate `wrangler` processes writing local state at once fail with SQLITE_BUSY.)
 */
async function seedLocal(seedRoutes: RouteRow[]) {
  const { env, dispose } = await getPlatformProxy<LocalBindings>({ persist: true });
  try {
    const seedPlaces = readSeedPlaces();
    const longRoute = longTestRoute();
    // Upload R2 objects before upserting D1 rows so no route row points at a missing geometry/profile,
    // and write overview/current.json last.
    await Promise.all([
      ...routeObjectsOf(seedRoutes).map(({ key, file, contentType }) =>
        env.ASSETS_BUCKET.put(key, readFileSync(file), { httpMetadata: { contentType } }),
      ),
      ...longRoute.objects.map(({ key, body, contentType }) =>
        env.ASSETS_BUCKET.put(key, body, { httpMetadata: { contentType } }),
      ),
      seedFixtureBasemapUnlessLoaded(env.ASSETS_BUCKET),
    ]);
    await upsertAll(env.CORE_DB, "routes", [...seedRoutes, longRoute.row]);
    await upsertAll(env.PLACES_GB_DB, "places", seedPlaces);
    console.log(`Seeded ${seedPlaces.length} places (local).`);
    await seedTestBook(env.CORE_DB);
    // Locally the seed's overview always wins, written last: tests expect its 9 routes, and a full local overview
    // comes back with `routes-import --target local`.
    await env.ASSETS_BUCKET.put(OVERVIEW_POINTER_KEY, readFileSync(seedOverviewPointerFile()), {
      httpMetadata: { contentType: "application/json" },
    });
  } finally {
    await dispose();
  }
}

function wrangler(args: string[]) {
  return runCommand("pnpm", ["exec", "wrangler", ...args], { maxBuffer: 16 * 1024 * 1024 });
}

/** Preview: the remote `hiking-preview-*` resources, through Wrangler. */
async function seedPreview(seedRoutes: RouteRow[]) {
  const config = readWranglerConfig();
  const bucketName = config.previews?.r2_buckets?.find(({ binding }) => binding === "ASSETS_BUCKET")?.bucket_name;
  if (!bucketName) throw new Error("No ASSETS_BUCKET R2 bucket in the previews block of wrangler.jsonc");

  mkdirSync(TEMP_DIR, { recursive: true });
  const seedSqlPath = path.join(TEMP_DIR, `seed-routes-${process.pid}-${randomUUID()}.sql`);
  let previewConfigPath: string | null = null;
  try {
    // Upload R2 objects before upserting D1 rows so no route row points at missing files, and write the pointer last.
    await forEachInParallel(routeObjectsOf(seedRoutes), PARALLEL_UPLOADS, async ({ key, file, contentType }) => {
      await wrangler([
        "r2",
        "object",
        "put",
        `${bucketName}/${key}`,
        "--remote",
        "--file",
        file,
        "--content-type",
        contentType,
      ]);
    });

    writeFileSync(seedSqlPath, seedRoutes.map((seed) => upsertSql("routes", seed)).join("\n"));
    previewConfigPath = writePreviewD1Config(config);
    await wrangler([
      "d1",
      "execute",
      "CORE_DB",
      "--remote",
      "--config",
      previewConfigPath,
      "--file",
      seedSqlPath,
      "--yes",
    ]);
    await seedPreviewOverviewPointerUnlessLoaded(bucketName);
  } finally {
    rmSync(seedSqlPath, { force: true });
    if (previewConfigPath) rmSync(previewConfigPath, { force: true });
  }
}

/**
 * Whether there's an overview pointer worth keeping: one a routes import wrote in the current format (with walking
 * times). An older one, or none, is replaced by the seed's.
 */
function isCurrentFormatPointer(pointerText: string | null): boolean {
  if (!pointerText) return false;
  try {
    return typeof (JSON.parse(pointerText) as { walkingTimes?: unknown }).walkingTimes === "string";
  } catch {
    return false;
  }
}

function seedOverviewPointerFile(): string {
  return path.join(ROUTES_SEED_DIRECTORY, "r2", OVERVIEW_POINTER_KEY);
}

/**
 * Points the preview's overview at the seed's, unless a routes import has written a real one in the current format
 * (a preview import of every route): the seed's 9 routes would replace it until the next import.
 */
async function seedPreviewOverviewPointerUnlessLoaded(bucketName: string) {
  const pointerPath = `${bucketName}/${OVERVIEW_POINTER_KEY}`;
  const pointerText = await wrangler(["r2", "object", "get", pointerPath, "--remote", "--pipe"]).then(
    ({ stdout }) => stdout,
    () => null,
  );
  if (isCurrentFormatPointer(pointerText)) return;
  await wrangler([
    "r2",
    "object",
    "put",
    pointerPath,
    "--remote",
    "--file",
    seedOverviewPointerFile(),
    "--content-type",
    "application/json",
  ]);
}

async function loadSeedData(target: SeedTarget) {
  const seedRoutes = readSeedRoutes();
  await (target === "local" ? seedLocal(seedRoutes) : seedPreview(seedRoutes));
  console.log(`Seeded ${seedRoutes.length} routes and their geometry and profiles (${target}).`);
}

await loadSeedData(parseTarget(process.argv[2]));
