/**
 * Builds the self-hosted Protomaps basemap and publishes it to the public R2 bucket (`hiking-public`):
 *
 *   node scripts/basemap/refresh-basemap.ts [--build YYYYMMDD] [--work-dir DIR] [--force]
 *
 * 1. Extracts the UK and Ireland, zoom 0–15, from a Protomaps daily planet build (the latest unless `--build`),
 *    with the `pmtiles` CLI, which reads only the byte ranges it needs from the remote planet file.
 * 2. Uploads it in parts over `basemap/uk.pmtiles`. R2 swaps it in when the upload completes, so there's only ever one
 *    archive (about 3.2 GB), plus the parts of the next one while it uploads. The build is kept in the object's
 *    custom metadata.
 * 3. Uploads the style's fonts and sprites to `basemap/assets/`, unless they're already from the pinned commit.
 *
 * Production, PR previews and local development all read this one bucket. Steps already done are skipped, so running
 * it again is cheap, and a failed run can simply be repeated.
 */
import { execFile } from "node:child_process";
import { existsSync, renameSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs, promisify } from "node:util";

import { BASEMAP_ARCHIVE_KEY } from "../../app/lib/protomaps-basemap.ts";
import { areBasemapAssetsCurrent, uploadBasemapAssets } from "./basemap-assets.ts";
import { type PublicBucket, uploadLargeFile, withPublicBucket } from "./public-bucket.ts";

const PROTOMAPS_BUILDS_URL = "https://build-metadata.protomaps.dev/builds.json";
const PROTOMAPS_BUILD_URL = (build: string) => `https://build.protomaps.com/${build}.pmtiles`;
/** West, south, east, north: Great Britain, Ireland, Shetland and the Scilly Isles. */
const UK_AND_IRELAND_BBOX = "-11.0,49.8,2.0,61.0";
const MAX_ZOOM = 15;
/**
 * The archive is too big for Cloudflare's edge cache (512 MB at most on our plan), so each range request reaches R2.
 * Browsers may keep ranges for a day; after a refresh the pmtiles library spots the new ETag and reloads.
 */
const ARCHIVE_CACHE_CONTROL = "public, max-age=86400";
const DEFAULT_WORK_DIRECTORY = ".wrangler/tmp/basemap";

const runCommand = promisify(execFile);

interface RefreshOptions {
  build?: string;
  workDirectory: string;
  force: boolean;
}

function parseOptions(): RefreshOptions {
  const { values } = parseArgs({
    options: {
      build: { type: "string" },
      "work-dir": { type: "string", default: DEFAULT_WORK_DIRECTORY },
      force: { type: "boolean", default: false },
    },
  });
  if (values.build !== undefined && !/^\d{8}$/.test(values.build))
    throw new Error(`--build must be YYYYMMDD (got "${values.build}")`);
  return { build: values.build, workDirectory: values["work-dir"], force: values.force };
}

async function latestProtomapsBuild(): Promise<string> {
  const response = await fetch(PROTOMAPS_BUILDS_URL);
  if (!response.ok) throw new Error(`Fetching ${PROTOMAPS_BUILDS_URL} failed: HTTP ${response.status}`);
  const builds: { key: string }[] = await response.json();
  const latest = builds
    .map(({ key }) => key.replace(/\.pmtiles$/, ""))
    .toSorted()
    .at(-1);
  if (!latest) throw new Error("Protomaps lists no builds");
  return latest;
}

/** Extracts the UK and Ireland from the planet build, or reuses an earlier complete extract. Returns its path. */
async function extractUkArchive(build: string, workDirectory: string): Promise<string> {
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

/** Replaces the archive with the given build, unless it's that build already. */
async function publishArchive(bucket: PublicBucket, build: string, options: RefreshOptions) {
  const published = await bucket.head(BASEMAP_ARCHIVE_KEY);
  if (published?.customMetadata?.build === build && !options.force) {
    console.log(`${BASEMAP_ARCHIVE_KEY} is already build ${build} (${published.size} bytes).`);
    return;
  }
  const archivePath = await extractUkArchive(build, options.workDirectory);
  console.log(`Uploading build ${build} over ${BASEMAP_ARCHIVE_KEY}…`);
  await uploadLargeFile(bucket, BASEMAP_ARCHIVE_KEY, archivePath, {
    httpMetadata: { contentType: "application/vnd.pmtiles", cacheControl: ARCHIVE_CACHE_CONTROL },
    customMetadata: { build },
  });
  console.log(`${BASEMAP_ARCHIVE_KEY} is now build ${build} (${statSync(archivePath).size} bytes).`);
}

async function refreshBasemap(options: RefreshOptions) {
  const build = options.build ?? (await latestProtomapsBuild());
  await withPublicBucket(async (bucket) => {
    await publishArchive(bucket, build, options);
    if (options.force || !(await areBasemapAssetsCurrent(bucket)))
      await uploadBasemapAssets(bucket, options.workDirectory);
  });
}

await refreshBasemap(parseOptions());
