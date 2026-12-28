/**
 * Applies D1 migrations to every database bound in wrangler.jsonc.
 *
 *   node scripts/apply-d1-migrations.ts local|preview|production
 *
 * `preview` targets the databases in the `previews` block.
 */
import { execFileSync } from "node:child_process";

import { readWranglerConfig, WRANGLER_CONFIG_PATH, writePreviewD1Config } from "./lib/preview-wrangler-config.ts";

type MigrationTarget = "local" | "preview" | "production";

function parseTarget(argument: string | undefined): MigrationTarget {
  if (argument === "local" || argument === "preview" || argument === "production") return argument;
  throw new Error(`Usage: node scripts/apply-d1-migrations.ts local|preview|production (got "${argument}")`);
}

function applyMigrations(target: MigrationTarget) {
  const config = readWranglerConfig();
  const configPath = target === "preview" ? writePreviewD1Config(config) : WRANGLER_CONFIG_PATH;
  const locationFlag = target === "local" ? "--local" : "--remote";
  const bindings = target === "preview" ? (config.previews?.d1_databases ?? []) : config.d1_databases;

  for (const { binding } of bindings) {
    execFileSync("wrangler", ["d1", "migrations", "apply", binding, locationFlag, "--config", configPath], {
      stdio: "inherit",
    });
  }
}

applyMigrations(parseTarget(process.argv[2]));
