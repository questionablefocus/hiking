/**
 * Loads the seed routes (data-spike/output/seed/) into D1 and R2, for local development, tests and PR previews.
 * Never production: production data comes from the routes import job.
 *
 *   node scripts/seed-routes.ts local|preview
 *
 * Run the D1 migrations first. Rows are upserted, so running it again is safe.
 */
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { getPlatformProxy } from "wrangler";

import { readWranglerConfig, writePreviewD1Config } from "./lib/preview-wrangler-config.ts";
import {
  routeRowFromSeed,
  SEED_DIRECTORY,
  type SeedRoute,
  upsertRouteSql,
  upsertRouteStatement,
} from "./lib/seed-routes.ts";

type SeedTarget = "local" | "preview";

const SEED_SQL_PATH = ".wrangler/tmp/seed-routes.sql";
const PARALLEL_UPLOADS = 6;
const runCommand = promisify(execFile);

/** The parts of the D1 and R2 bindings this script uses (the Workers types aren't loaded for Node scripts). */
interface LocalBindings {
  CORE_DB: {
    prepare(sql: string): { bind(...values: unknown[]): unknown };
    batch(statements: unknown[]): Promise<unknown>;
  };
  ASSETS_BUCKET: {
    put(key: string, body: Uint8Array, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
  };
}

function parseTarget(argument: string | undefined): SeedTarget {
  if (argument === "local" || argument === "preview") return argument;
  throw new Error(`Usage: node scripts/seed-routes.ts local|preview (got "${argument}")`);
}

function readSeedRoutes(): SeedRoute[] {
  return JSON.parse(readFileSync(path.join(SEED_DIRECTORY, "routes.json"), "utf8"));
}

function routeObjectsOf(seedRoutes: SeedRoute[]): { key: string; file: string; contentType: string }[] {
  return seedRoutes
    .flatMap((seed) => [seed.geometry_key, seed.profile_key])
    .map((key) => ({
      key,
      file: path.join(SEED_DIRECTORY, "r2", key),
      contentType: key.endsWith(".geojson") ? "application/geo+json" : "application/json",
    }));
}

/**
 * Local: one in-process Miniflare with the same persisted state as `pnpm dev` and `pnpm preview`.
 * (Separate `wrangler` processes writing local state at once fail with SQLITE_BUSY.)
 */
async function seedLocal(seedRoutes: SeedRoute[]) {
  const { env, dispose } = await getPlatformProxy<LocalBindings>({ persist: true });
  try {
    await env.CORE_DB.batch(
      seedRoutes.map((seed) => {
        const { sql, values } = upsertRouteStatement(routeRowFromSeed(seed));
        return env.CORE_DB.prepare(sql).bind(...values);
      }),
    );
    await Promise.all(
      routeObjectsOf(seedRoutes).map(({ key, file, contentType }) =>
        env.ASSETS_BUCKET.put(key, readFileSync(file), { httpMetadata: { contentType } }),
      ),
    );
  } finally {
    await dispose();
  }
}

function wrangler(args: string[]) {
  return runCommand("pnpm", ["exec", "wrangler", ...args], { maxBuffer: 16 * 1024 * 1024 });
}

/** Preview: the remote `hiking-preview-*` resources, through Wrangler. */
async function seedPreview(seedRoutes: SeedRoute[]) {
  const config = readWranglerConfig();
  const bucketName = config.previews?.r2_buckets?.find(({ binding }) => binding === "ASSETS_BUCKET")?.bucket_name;
  if (!bucketName) throw new Error("No ASSETS_BUCKET R2 bucket in the previews block of wrangler.jsonc");

  mkdirSync(path.dirname(SEED_SQL_PATH), { recursive: true });
  writeFileSync(SEED_SQL_PATH, seedRoutes.map((seed) => upsertRouteSql(routeRowFromSeed(seed))).join("\n"));
  const previewConfigPath = writePreviewD1Config(config);
  const upsertRows = wrangler([
    "d1",
    "execute",
    "CORE_DB",
    "--remote",
    "--config",
    previewConfigPath,
    "--file",
    SEED_SQL_PATH,
    "--yes",
  ]);

  const objectsToUpload = routeObjectsOf(seedRoutes);
  const uploadNext = async (): Promise<void> => {
    const routeObject = objectsToUpload.shift();
    if (!routeObject) return;
    const { key, file, contentType } = routeObject;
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
    return uploadNext();
  };
  await Promise.all([upsertRows, ...Array.from({ length: PARALLEL_UPLOADS }, uploadNext)]);
}

async function loadSeedRoutes(target: SeedTarget) {
  const seedRoutes = readSeedRoutes();
  await (target === "local" ? seedLocal(seedRoutes) : seedPreview(seedRoutes));
  console.log(`Seeded ${seedRoutes.length} routes and their geometry and profiles (${target}).`);
}

await loadSeedRoutes(parseTarget(process.argv[2]));
