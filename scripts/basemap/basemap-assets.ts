/**
 * The fonts and sprites the Protomaps light style needs, from a pinned commit of protomaps/basemaps-assets.
 * Fonts are under the SIL Open Font License (OFL.txt is uploaded with them). The sprites derive from MIT-licensed
 * icons, which the repository's README records.
 */
import { execFile } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { BASEMAP_ASSETS_PREFIX } from "../../app/lib/protomaps-basemap.ts";
import { forEachInParallel } from "../lib/for-each-in-parallel.ts";
import type { PublicBucket } from "./public-bucket.ts";

export const BASEMAP_ASSETS_COMMIT = "028c18f713baecad011301ff7a69acc39bcc2ae7";
/** The font stacks the light style uses for Latin-script labels. */
const FONT_STACKS = ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"];
const SPRITE_FILES = ["light.json", "light.png", "light@2x.json", "light@2x.png"];
const LICENCE_FILES = ["README.md", "fonts/OFL.txt"];
const PARALLEL_UPLOADS = 16;
/** Fonts and sprites only change when BASEMAP_ASSETS_COMMIT does, so browsers and the edge can keep them a week. */
const ASSET_CACHE_CONTROL = "public, max-age=604800";
/** Every asset records the commit it came from; the refresh checks this one to see if they're up to date. */
const ASSET_TO_CHECK = `${BASEMAP_ASSETS_PREFIX}sprites/v4/light.json`;

const runCommand = promisify(execFile);

interface AssetFile {
  /** Path inside the basemaps-assets repository, which is also its key under the R2 assets prefix. */
  repositoryPath: string;
  contentType: string;
}

/** Downloads and unpacks the pinned basemaps-assets commit into its own folder. Returns the repository root. */
async function downloadBasemapAssets(workDirectory: string): Promise<string> {
  const downloadDirectory = path.join(workDirectory, `basemaps-assets-${BASEMAP_ASSETS_COMMIT}`);
  mkdirSync(downloadDirectory, { recursive: true });
  const response = await fetch(`https://codeload.github.com/protomaps/basemaps-assets/tar.gz/${BASEMAP_ASSETS_COMMIT}`);
  if (!response.ok) throw new Error(`Downloading basemaps-assets failed: HTTP ${response.status}`);
  const archivePath = path.join(downloadDirectory, "basemaps-assets.tar.gz");
  writeFileSync(archivePath, Buffer.from(await response.arrayBuffer()));
  await runCommand("tar", ["-xzf", archivePath, "-C", downloadDirectory]);
  return path.join(downloadDirectory, `basemaps-assets-${BASEMAP_ASSETS_COMMIT}`);
}

function contentTypeOf(fileName: string): string {
  if (fileName.endsWith(".pbf")) return "application/x-protobuf";
  if (fileName.endsWith(".json")) return "application/json";
  if (fileName.endsWith(".png")) return "image/png";
  return "text/plain; charset=utf-8";
}

function assetFilesIn(repositoryRoot: string): AssetFile[] {
  const fontFiles = FONT_STACKS.flatMap((fontStack) =>
    readdirSync(path.join(repositoryRoot, "fonts", fontStack)).map((fileName) => `fonts/${fontStack}/${fileName}`),
  );
  const spriteFiles = SPRITE_FILES.map((fileName) => `sprites/v4/${fileName}`);
  return [...fontFiles, ...spriteFiles, ...LICENCE_FILES].map((repositoryPath) => ({
    repositoryPath,
    contentType: contentTypeOf(repositoryPath),
  }));
}

/** True if the fonts and sprites in the bucket came from BASEMAP_ASSETS_COMMIT. */
export async function areBasemapAssetsCurrent(bucket: PublicBucket): Promise<boolean> {
  const uploaded = await bucket.head(ASSET_TO_CHECK);
  return uploaded?.customMetadata?.assetsCommit === BASEMAP_ASSETS_COMMIT;
}

/** Uploads the style's fonts and sprites to `basemap/assets/`, keyed as in the basemaps-assets repository. */
export async function uploadBasemapAssets(bucket: PublicBucket, workDirectory: string) {
  const repositoryRoot = await downloadBasemapAssets(workDirectory);
  const filesToUpload = assetFilesIn(repositoryRoot);
  await forEachInParallel(filesToUpload, PARALLEL_UPLOADS, async (file) => {
    await bucket.put(
      `${BASEMAP_ASSETS_PREFIX}${file.repositoryPath}`,
      readFileSync(path.join(repositoryRoot, file.repositoryPath)),
      {
        httpMetadata: { contentType: file.contentType, cacheControl: ASSET_CACHE_CONTROL },
        customMetadata: { assetsCommit: BASEMAP_ASSETS_COMMIT },
      },
    );
  });
  console.log(`Uploaded ${filesToUpload.length} font, sprite and licence files to ${BASEMAP_ASSETS_PREFIX}.`);
}
