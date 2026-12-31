/**
 * Opens an `ASSETS_BUCKET`: local development's, or production's or preview's through a Wrangler remote binding, so
 * uploads need only a Wrangler login (or `CLOUDFLARE_API_TOKEN`), not separate R2 access keys. Unlike
 * `wrangler r2 object put`, which stops at 300 MiB, the binding can do multipart uploads.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import path from "node:path";

import { getPlatformProxy } from "wrangler";

import { forEachInParallel } from "../lib/for-each-in-parallel.ts";
import { readWranglerConfig } from "../lib/preview-wrangler-config.ts";

export type BucketTarget = "local" | "production" | "preview";

const TEMP_CONFIG_DIR = ".wrangler/tmp";
/** Parts go through Wrangler's proxy Worker, so each must stay well under the Workers request body limit. */
const MULTIPART_PART_BYTES = 50 * 1024 * 1024;
const PARALLEL_PART_UPLOADS = 4;

interface UploadedPart {
  partNumber: number;
  etag: string;
}

/** The parts of the R2 binding the refresh uses (the Workers types aren't loaded for Node scripts). */
export interface AssetsBucket {
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  head(key: string): Promise<{ size: number } | null>;
  put(key: string, body: Uint8Array | string, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
  list(options: { prefix: string; cursor?: string }): Promise<{
    objects: { key: string }[];
    truncated: boolean;
    cursor?: string;
  }>;
  createMultipartUpload(
    key: string,
    options: { httpMetadata: { contentType: string } },
  ): Promise<{
    uploadPart(partNumber: number, body: Uint8Array): Promise<UploadedPart>;
    complete(parts: UploadedPart[]): Promise<{ size: number }>;
    abort(): Promise<void>;
  }>;
}

function remoteBucketNameFor(target: "production" | "preview"): string {
  const config = readWranglerConfig();
  const buckets = target === "production" ? config.r2_buckets : config.previews?.r2_buckets;
  const bucketName = buckets?.find(({ binding }) => binding === "ASSETS_BUCKET")?.bucket_name;
  if (!bucketName) throw new Error(`No ASSETS_BUCKET R2 bucket for ${target} in wrangler.jsonc`);
  return bucketName;
}

/** Local: the persisted state `pnpm dev` and `pnpm preview` use. Production and preview: a remote binding. */
async function openBucket(target: BucketTarget): Promise<{ bucket: AssetsBucket; close: () => Promise<void> }> {
  if (target === "local") {
    const { env, dispose } = await getPlatformProxy<{ ASSETS_BUCKET: AssetsBucket }>({ persist: true });
    return { bucket: env.ASSETS_BUCKET, close: dispose };
  }
  const { name, account_id, compatibility_date } = readWranglerConfig();
  mkdirSync(TEMP_CONFIG_DIR, { recursive: true });
  const configPath = path.join(TEMP_CONFIG_DIR, `basemap-remote-bucket-${process.pid}-${randomUUID()}.json`);
  writeFileSync(
    configPath,
    JSON.stringify({
      name: `${name}-basemap-refresh`,
      account_id,
      compatibility_date,
      r2_buckets: [{ binding: "BUCKET", bucket_name: remoteBucketNameFor(target), remote: true }],
    }),
  );
  try {
    const { env, dispose } = await getPlatformProxy<{ BUCKET: AssetsBucket }>({
      configPath,
      remoteBindings: true,
    });
    return {
      bucket: env.BUCKET,
      close: async () => {
        try {
          await dispose();
        } finally {
          rmSync(configPath, { force: true });
        }
      },
    };
  } catch (error) {
    rmSync(configPath, { force: true });
    throw error;
  }
}

/** Runs `work` with the target's bucket, then closes it. */
export async function withBucket<T>(target: BucketTarget, work: (bucket: AssetsBucket) => Promise<T>) {
  const { bucket, close } = await openBucket(target);
  try {
    return await work(bucket);
  } finally {
    await close();
  }
}

async function readPart(file: FileHandle, partNumber: number, fileSize: number): Promise<Uint8Array> {
  const offset = (partNumber - 1) * MULTIPART_PART_BYTES;
  const part = new Uint8Array(Math.min(MULTIPART_PART_BYTES, fileSize - offset));
  let totalRead = 0;
  while (totalRead < part.length) {
    // oxlint-disable-next-line no-await-in-loop -- reads must advance sequentially until the whole part buffer is filled
    const { bytesRead } = await file.read(part, totalRead, part.length - totalRead, offset + totalRead);
    if (bytesRead === 0) {
      throw new Error(`Unexpected end of file reading part ${partNumber} at byte ${offset + totalRead}`);
    }
    totalRead += bytesRead;
  }
  return part;
}

/** Uploads a large local file in parts, a few at a time. Aborts the upload if any part fails. */
export async function uploadLargeFile(bucket: AssetsBucket, key: string, filePath: string, contentType: string) {
  const file = await open(filePath);
  try {
    const { size } = await file.stat();
    if (size === 0) {
      await bucket.put(key, new Uint8Array(0), { httpMetadata: { contentType } });
      return;
    }
    const partNumbers = Array.from({ length: Math.ceil(size / MULTIPART_PART_BYTES) }, (_, index) => index + 1);
    const upload = await bucket.createMultipartUpload(key, { httpMetadata: { contentType } });
    const uploadedParts: UploadedPart[] = [];
    try {
      await forEachInParallel(partNumbers, PARALLEL_PART_UPLOADS, async (partNumber) => {
        uploadedParts.push(await upload.uploadPart(partNumber, await readPart(file, partNumber, size)));
        console.log(`  ${key}: part ${uploadedParts.length} of ${partNumbers.length}`);
      });
      await upload.complete(uploadedParts.toSorted((a, b) => a.partNumber - b.partNumber));
    } catch (error) {
      await upload.abort().catch(() => {});
      throw error;
    }
  } finally {
    await file.close();
  }
}

/** Every key under `prefix`, following R2's pagination. */
export async function listKeys(bucket: AssetsBucket, prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  let truncated = false;
  do {
    // oxlint-disable-next-line no-await-in-loop -- R2 pagination requires each page's cursor before the next
    const page = await bucket.list({ prefix, cursor });
    for (const { key } of page.objects) keys.push(key);
    truncated = page.truncated;
    cursor = page.cursor;
  } while (truncated);
  return keys;
}
