import { mkdirSync, writeFileSync } from "node:fs";
/**
 * Opens the production or preview `ASSETS_BUCKET` through a Wrangler remote binding, so uploads need only a
 * Wrangler login (or `CLOUDFLARE_API_TOKEN`), not separate R2 access keys. Unlike `wrangler r2 object put`, which
 * stops at 300 MiB, the binding can do multipart uploads.
 */
import { type FileHandle, open } from "node:fs/promises";
import path from "node:path";

import { getPlatformProxy } from "wrangler";

import { forEachInParallel } from "../lib/for-each-in-parallel.ts";
import { readWranglerConfig } from "../lib/preview-wrangler-config.ts";

export type BucketTarget = "production" | "preview";

const REMOTE_BUCKET_CONFIG_PATH = ".wrangler/tmp/basemap-remote-bucket.json";
/** Parts go through Wrangler's proxy Worker, so each must stay well under the Workers request body limit. */
const MULTIPART_PART_BYTES = 50 * 1024 * 1024;
const PARALLEL_PART_UPLOADS = 4;

interface UploadedPart {
  partNumber: number;
  etag: string;
}

/** The parts of the R2 binding the refresh uses (the Workers types aren't loaded for Node scripts). */
export interface RemoteBucket {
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

function bucketNameFor(target: BucketTarget): string {
  const config = readWranglerConfig();
  const buckets = target === "production" ? config.r2_buckets : config.previews?.r2_buckets;
  const bucketName = buckets?.find(({ binding }) => binding === "ASSETS_BUCKET")?.bucket_name;
  if (!bucketName) throw new Error(`No ASSETS_BUCKET R2 bucket for ${target} in wrangler.jsonc`);
  return bucketName;
}

/** Runs `work` with the target's bucket, then closes the remote connection. */
export async function withRemoteBucket<T>(target: BucketTarget, work: (bucket: RemoteBucket) => Promise<T>) {
  const { name, account_id, compatibility_date } = readWranglerConfig();
  mkdirSync(path.dirname(REMOTE_BUCKET_CONFIG_PATH), { recursive: true });
  writeFileSync(
    REMOTE_BUCKET_CONFIG_PATH,
    JSON.stringify({
      name: `${name}-basemap-refresh`,
      account_id,
      compatibility_date,
      r2_buckets: [{ binding: "BUCKET", bucket_name: bucketNameFor(target), remote: true }],
    }),
  );
  const { env, dispose } = await getPlatformProxy<{ BUCKET: RemoteBucket }>({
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

/** Uploads a large local file in parts, a few at a time. Aborts the upload if any part fails. */
export async function uploadLargeFile(bucket: RemoteBucket, key: string, filePath: string, contentType: string) {
  const file = await open(filePath);
  const { size } = await file.stat();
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
    await upload.abort();
    throw error;
  } finally {
    await file.close();
  }
}

/** Every key under `prefix`, following R2's pagination. */
export async function listKeys(bucket: RemoteBucket, prefix: string, cursor?: string): Promise<string[]> {
  const page = await bucket.list({ prefix, cursor });
  const keys = page.objects.map(({ key }) => key);
  return page.truncated ? [...keys, ...(await listKeys(bucket, prefix, page.cursor))] : keys;
}
