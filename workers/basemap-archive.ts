import { PMTiles, type RangeResponse, ResolvedValueCache, type Source } from "pmtiles";

import { type BasemapBuild, CURRENT_BASEMAP_BUILD_KEY } from "../app/lib/basemap-build";

/** How long an isolate trusts its copy of `basemap/current.json` before reading it again. */
const CURRENT_BUILD_TTL_MS = 5 * 60 * 1000;
/** Header and directories kept per isolate. Leaf directories can be hundreds of KB, so keep few (as Protomaps does). */
const MAX_CACHED_DIRECTORIES = 25;

/** Reads byte ranges of a PMTiles archive straight from R2. Archive keys are versioned, so they never change. */
class R2ArchiveSource implements Source {
  constructor(
    private readonly bucket: R2Bucket,
    private readonly key: string,
  ) {}

  getKey() {
    return this.key;
  }

  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const object = await this.bucket.get(this.key, { range: { offset, length } });
    if (!object) throw new Error(`Basemap archive ${this.key} is missing from R2`);
    return { data: await object.arrayBuffer() };
  }
}

export interface PublishedBasemap {
  build: BasemapBuild;
  archive: PMTiles;
}

// Kept for the life of the isolate: PMTiles caches the archive's header and directories, so most tiles need a
// single R2 read.
let cachedBasemap: { basemap: PublishedBasemap; readAt: number } | undefined;

async function readCurrentBuild(bucket: R2Bucket): Promise<BasemapBuild | null> {
  const object = await bucket.get(CURRENT_BASEMAP_BUILD_KEY);
  return object ? object.json<BasemapBuild>() : null;
}

function basemapFor(bucket: R2Bucket, build: BasemapBuild): PublishedBasemap {
  const previous = cachedBasemap?.basemap;
  if (previous?.build.archiveKey === build.archiveKey) return { build, archive: previous.archive };
  // Caches resolved values, not shared promises: a request mustn't wait on another request's R2 read.
  const directoryCache = new ResolvedValueCache(MAX_CACHED_DIRECTORIES);
  return { build, archive: new PMTiles(new R2ArchiveSource(bucket, build.archiveKey), directoryCache) };
}

/**
 * The basemap build named by `basemap/current.json`, or null if none has been published to this bucket. A missing
 * build isn't remembered, so a first publish shows up straight away.
 */
export async function publishedBasemap(bucket: R2Bucket): Promise<PublishedBasemap | null> {
  if (cachedBasemap && Date.now() - cachedBasemap.readAt < CURRENT_BUILD_TTL_MS) return cachedBasemap.basemap;
  const build = await readCurrentBuild(bucket);
  if (!build) return null;
  cachedBasemap = { basemap: basemapFor(bucket, build), readAt: Date.now() };
  return cachedBasemap.basemap;
}
