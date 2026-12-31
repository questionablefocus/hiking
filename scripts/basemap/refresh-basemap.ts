/**
 * Builds the self-hosted Protomaps basemap and publishes it to R2:
 *
 *   node scripts/basemap/refresh-basemap.ts production|preview|local [--build YYYYMMDD] [--work-dir DIR] [--force]
 *
 * `local` loads it into local development's R2, so `pnpm dev` can show the Protomaps basemap (`?basemap=protomaps`).
 *
 * 1. Extracts the UK and Ireland, zoom 0–15, from a Protomaps daily planet build (the latest unless `--build`),
 *    with the `pmtiles` CLI, which reads only the byte ranges it needs from the remote planet file.
 * 2. Uploads it to the target's `ASSETS_BUCKET` as `basemap/uk-<build>.pmtiles`, in parts.
 * 3. Uploads the style's fonts and sprites to `basemap/assets/`.
 * 4. Points `basemap/current.json` at the new build, then deletes all but it and the build it replaced.
 *
 * Steps already done are skipped, so running it again is cheap, and a failed run can simply be repeated. The extract
 * is kept in the work folder, so publishing the same build to the other target doesn't extract it again.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs, promisify } from "node:util";

import { type BasemapBuild, CURRENT_BASEMAP_BUILD_KEY } from "../../app/lib/basemap-build.ts";
import { type BucketTarget, listKeys, type AssetsBucket, uploadLargeFile, withBucket } from "./assets-bucket.ts";
import { BASEMAP_ASSETS_COMMIT, uploadBasemapAssets } from "./basemap-assets.ts";

const PROTOMAPS_BUILDS_URL = "https://build-metadata.protomaps.dev/builds.json";
const PROTOMAPS_BUILD_URL = (build: string) => `https://build.protomaps.com/${build}.pmtiles`;
/** West, south, east, north: Great Britain, Ireland, Shetland and the Scilly Isles. */
const UK_AND_IRELAND_BBOX = "-11.0,49.8,2.0,61.0";
const MAX_ZOOM = 15;
const ARCHIVE_PREFIX = "basemap/uk-";
const DEFAULT_WORK_DIRECTORY = ".wrangler/tmp/basemap";

const runCommand = promisify(execFile);

interface RefreshOptions {
  target: BucketTarget;
  build?: string;
  workDirectory: string;
  force: boolean;
}

function parseOptions(): RefreshOptions {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      build: { type: "string" },
      "work-dir": { type: "string", default: DEFAULT_WORK_DIRECTORY },
      force: { type: "boolean", default: false },
    },
  });
  const [target] = positionals;
  if (target !== "production" && target !== "preview" && target !== "local")
    throw new Error(
      "Usage: node scripts/basemap/refresh-basemap.ts production|preview|local [--build YYYYMMDD] [--force]",
    );
  if (values.build !== undefined && !/^\d{8}$/.test(values.build))
    throw new Error(`--build must be YYYYMMDD (got "${values.build}")`);
  return { target, build: values.build, workDirectory: values["work-dir"], force: values.force };
}

async function latestProtomapsBuild(): Promise<string> {
  const response = await fetch(PROTOMAPS_BUILDS_URL);
  if (!response.ok) throw new Error(`Fetching ${PROTOMAPS_BUILDS_URL} failed: HTTP ${response.status}`);
  const builds: { key: string }[] = await response.json();
  const latest = builds
    .filter(({ key }) => /^\d{8}\.pmtiles$/.test(key))
    .map(({ key }) => key.slice(0, 8))
    .toSorted()
    .at(-1);
  if (!latest) throw new Error("Protomaps lists no builds");
  return latest;
}

/** Extracts the UK and Ireland from the planet build, or reuses an earlier complete extract. Returns its path. */
async function extractUkArchive(build: string, workDirectory: string): Promise<string> {
  mkdirSync(workDirectory, { recursive: true });
  const archivePath = path.resolve(workDirectory, `uk-${build}.pmtiles`);
  if (existsSync(archivePath)) {
    console.log(`Reusing ${archivePath}.`);
    return archivePath;
  }
  const partialPath = `${archivePath}.partial`;
  console.log(`Extracting the UK and Ireland from Protomaps build ${build}…`);
  await runCommand(
    "pmtiles",
    [
      "extract",
      PROTOMAPS_BUILD_URL(build),
      partialPath,
      `--bbox=${UK_AND_IRELAND_BBOX}`,
      `--maxzoom=${MAX_ZOOM}`,
      "--download-threads=8",
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  renameSync(partialPath, archivePath);
  console.log(`Extracted ${statSync(archivePath).size} bytes.`);
  return archivePath;
}

function archiveKeyFor(build: string): string {
  return `${ARCHIVE_PREFIX}${build}.pmtiles`;
}

async function readCurrentBuild(bucket: AssetsBucket): Promise<BasemapBuild | null> {
  const object = await bucket.get(CURRENT_BASEMAP_BUILD_KEY);
  return object ? JSON.parse(await object.text()) : null;
}

/** Uploads the build's archive unless it's already in the bucket. Returns its size. */
async function publishArchive(bucket: AssetsBucket, build: string, options: RefreshOptions): Promise<number> {
  const archiveKey = archiveKeyFor(build);
  const uploaded = await bucket.head(archiveKey);
  if (uploaded && !options.force) {
    console.log(`${archiveKey} is already uploaded.`);
    return uploaded.size;
  }
  const archivePath = await extractUkArchive(build, options.workDirectory);
  console.log(`Uploading ${archiveKey}…`);
  await uploadLargeFile(bucket, archiveKey, archivePath, "application/vnd.pmtiles");
  return statSync(archivePath).size;
}

/** Deletes archives other than the ones named, so a bad build can still be rolled back to the one before. */
async function deleteArchivesExcept(bucket: AssetsBucket, keysToKeep: string[]) {
  const archiveKeys = await listKeys(bucket, ARCHIVE_PREFIX);
  const keysToDelete = archiveKeys.filter((key) => !keysToKeep.includes(key));
  if (keysToDelete.length === 0) return;
  await bucket.delete(keysToDelete);
  console.log(`Deleted ${keysToDelete.join(", ")}.`);
}

async function refreshBasemap(options: RefreshOptions) {
  const build = options.build ?? (await latestProtomapsBuild());
  await withBucket(options.target, async (bucket) => {
    const current = await readCurrentBuild(bucket);
    if (current?.build === build && current.assetsCommit === BASEMAP_ASSETS_COMMIT && !options.force) {
      console.log(`The ${options.target} basemap is already build ${build}.`);
      return;
    }
    const archiveBytes = await publishArchive(bucket, build, options);
    if (current?.assetsCommit !== BASEMAP_ASSETS_COMMIT || options.force)
      await uploadBasemapAssets(bucket, options.workDirectory);

    const next: BasemapBuild = {
      build,
      archiveKey: archiveKeyFor(build),
      archiveBytes,
      assetsCommit: BASEMAP_ASSETS_COMMIT,
    };
    await bucket.put(CURRENT_BASEMAP_BUILD_KEY, JSON.stringify(next, null, 2), {
      httpMetadata: { contentType: "application/json" },
    });
    console.log(`The ${options.target} basemap is now build ${build} (${archiveBytes} bytes).`);
    await deleteArchivesExcept(
      bucket,
      [next.archiveKey, current?.archiveKey].filter((key) => key !== undefined),
    );
  });
}

await refreshBasemap(parseOptions());
