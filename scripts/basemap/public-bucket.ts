/**
 * Opens the public basemap bucket (`hiking-public`, served at PUBLIC_BASEMAP_ORIGIN) through a Wrangler remote
 * binding, so uploads need only a Wrangler login (or `CLOUDFLARE_API_TOKEN`), not separate R2 access keys. Unlike
 * `wrangler r2 object put`, which stops at 300 MiB, the binding can do multipart uploads.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import path from "node:path";

import { getPlatformProxy } from "wrangler";

import { forEachInParallel } from "../lib/for-each-in-parallel.ts";
import { readWranglerConfig } from "../lib/preview-wrangler-config.ts";

export const PUBLIC_BUCKET_NAME = "hiking-public";

const REMOTE_BUCKET_CONFIG_PATH = ".wrangler/tmp/basemap-public-bucket.json";
/** Parts go through Wrangler's proxy Worker, so each must stay well under the Workers request body limit. */
const MULTIPART_PART_BYTES = 50 * 1024 * 1024;
const PARALLEL_PART_UPLOADS = 4;

interface UploadedPart {
  partNumber: number;
  etag: string;
}

export interface ObjectOptions {
  httpMetadata: { contentType: string; cacheControl: string };
  customMetadata?: Record<string, string>;
}

/** The parts of the R2 binding the refresh uses (the Workers types aren't loaded for Node scripts). */
export interface PublicBucket {
  head(key: string): Promise<{ size: number; customMetadata?: Record<string, string> } | null>;
  put(key: string, body: Uint8Array, options: ObjectOptions): Promise<unknown>;
  createMultipartUpload(
    key: string,
    options: ObjectOptions,
  ): Promise<{
    uploadPart(partNumber: number, body: Uint8Array): Promise<UploadedPart>;
    complete(parts: UploadedPart[]): Promise<unknown>;
    abort(): Promise<void>;
  }>;
}

/** Runs `work` with the public bucket, then closes the remote connection. */
export async function withPublicBucket<T>(work: (bucket: PublicBucket) => Promise<T>) {
  const { name, account_id, compatibility_date } = readWranglerConfig();
  mkdirSync(path.dirname(REMOTE_BUCKET_CONFIG_PATH), { recursive: true });
  writeFileSync(
    REMOTE_BUCKET_CONFIG_PATH,
    JSON.stringify({
      name: `${name}-basemap-refresh`,
      account_id,
      compatibility_date,
      r2_buckets: [{ binding: "BUCKET", bucket_name: PUBLIC_BUCKET_NAME, remote: true }],
    }),
  );
  const { env, dispose } = await getPlatformProxy<{ BUCKET: PublicBucket }>({
    configPath: REMOTE_BUCKET_CONFIG_PATH,
    remoteBindings: true,
  });
  try {
    return await work(env.BUCKET);
  } finally {
    await dispose();
  }
}

async function readPart(file: FileHandle, partNumber: number, fileSize: number): Promise<Uint8Array> {
  const offset = (partNumber - 1) * MULTIPART_PART_BYTES;
  const part = new Uint8Array(Math.min(MULTIPART_PART_BYTES, fileSize - offset));
  await file.read(part, 0, part.length, offset);
  return part;
}

/**
 * Uploads a large local file in parts, a few at a time. R2 swaps the new object in only when the upload completes, so
 * readers keep getting the old one until then. Aborts the upload if any part fails.
 */
export async function uploadLargeFile(bucket: PublicBucket, key: string, filePath: string, options: ObjectOptions) {
  const file = await open(filePath);
  const { size } = await file.stat();
  const partNumbers = Array.from({ length: Math.ceil(size / MULTIPART_PART_BYTES) }, (_, index) => index + 1);
  const upload = await bucket.createMultipartUpload(key, options);
  const uploadedParts: UploadedPart[] = [];
  try {
    await forEachInParallel(partNumbers, PARALLEL_PART_UPLOADS, async (partNumber) => {
      uploadedParts.push(await upload.uploadPart(partNumber, await readPart(file, partNumber, size)));
      console.log(`  ${key}: part ${uploadedParts.length} of ${partNumbers.length}`);
    });
    await upload.complete(uploadedParts.toSorted((a, b) => a.partNumber - b.partNumber));
  } catch (error) {
    await upload.abort();
    throw error;
  } finally {
    await file.close();
  }
}
