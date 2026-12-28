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

import { readWranglerConfig, WRANGLER_CONFIG_PATH, writePreviewD1Config } from "./lib/preview-wrangler-config.ts";
import { routeRowFromSeed, SEED_DIRECTORY, type SeedRoute, upsertRouteSql } from "./lib/seed-routes.ts";

type SeedTarget = "local" | "preview";

const SEED_SQL_PATH = ".wrangler/tmp/seed-routes.sql";
const PARALLEL_UPLOADS = 6;
const runCommand = promisify(execFile);

function parseTarget(argument: string | undefined): SeedTarget {
  if (argument === "local" || argument === "preview") return argument;
  throw new Error(`Usage: node scripts/seed-routes.ts local|preview (got "${argument}")`);
}

function readSeedRoutes(): SeedRoute[] {
  return JSON.parse(readFileSync(path.join(SEED_DIRECTORY, "routes.json"), "utf8"));
}

function wrangler(args: string[]) {
  return runCommand("pnpm", ["exec", "wrangler", ...args], { maxBuffer: 16 * 1024 * 1024 });
}

async function upsertRoutes(target: SeedTarget, seedRoutes: SeedRoute[]) {
  const config = readWranglerConfig();
  mkdirSync(path.dirname(SEED_SQL_PATH), { recursive: true });
  writeFileSync(SEED_SQL_PATH, seedRoutes.map((seed) => upsertRouteSql(routeRowFromSeed(seed))).join("\n"));
  const configPath = target === "preview" ? writePreviewD1Config(config) : WRANGLER_CONFIG_PATH;
  const location = target === "local" ? "--local" : "--remote";
  await wrangler(["d1", "execute", "CORE_DB", location, "--config", configPath, "--file", SEED_SQL_PATH, "--yes"]);
}

function bucketNameFor(target: SeedTarget): string {
  const config = readWranglerConfig();
  const buckets = target === "preview" ? config.previews?.r2_buckets : config.r2_buckets;
  const bucket = buckets?.find(({ binding }) => binding === "ASSETS_BUCKET");
  if (!bucket?.bucket_name) throw new Error(`No ASSETS_BUCKET R2 bucket for ${target}`);
  return bucket.bucket_name;
}

async function uploadRouteObjects(target: SeedTarget, seedRoutes: SeedRoute[]) {
  const bucketName = bucketNameFor(target);
  const objectKeys = seedRoutes.flatMap((seed) => [seed.geometry_key, seed.profile_key]);
  const location = target === "local" ? "--local" : "--remote";
  const uploadNext = async (): Promise<void> => {
    const key = objectKeys.shift();
    if (!key) return;
    const contentType = key.endsWith(".geojson") ? "application/geo+json" : "application/json";
    const file = path.join(SEED_DIRECTORY, "r2", key);
    await wrangler([
      "r2",
      "object",
      "put",
      `${bucketName}/${key}`,
      location,
      "--file",
      file,
      "--content-type",
      contentType,
    ]);
    return uploadNext();
  };
  await Promise.all(Array.from({ length: PARALLEL_UPLOADS }, uploadNext));
}

async function loadSeedRoutes(target: SeedTarget) {
  const seedRoutes = readSeedRoutes();
  await Promise.all([upsertRoutes(target, seedRoutes), uploadRouteObjects(target, seedRoutes)]);
  console.log(`Seeded ${seedRoutes.length} routes and their geometry and profiles (${target}).`);
}

await loadSeedRoutes(parseTarget(process.argv[2]));
