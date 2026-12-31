/**
 * Applies D1 migrations to every database bound in wrangler.jsonc.
 *
 *   node scripts/apply-d1-migrations.ts local|preview|production
 *
 * `preview` targets the databases in the `previews` block.
 */
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";

import { readWranglerConfig, WRANGLER_CONFIG_PATH, writePreviewD1Config } from "./lib/preview-wrangler-config.ts";

type MigrationTarget = "local" | "preview" | "production";

function parseTarget(argument: string | undefined): MigrationTarget {
  if (argument === "local" || argument === "preview" || argument === "production") return argument;
  throw new Error(`Usage: node scripts/apply-d1-migrations.ts local|preview|production (got "${argument}")`);
}

function applyMigrations(target: MigrationTarget) {
  const config = readWranglerConfig();
  const temporaryConfigPath = target === "preview" ? writePreviewD1Config(config) : null;
  const configPath = temporaryConfigPath ?? WRANGLER_CONFIG_PATH;
  const locationFlag = target === "local" ? "--local" : "--remote";
  const bindings = target === "preview" ? (config.previews?.d1_databases ?? []) : config.d1_databases;

  try {
    for (const { binding } of bindings) {
      execFileSync(
        "pnpm",
        ["exec", "wrangler", "d1", "migrations", "apply", binding, locationFlag, "--config", configPath],
        {
          stdio: "inherit",
        },
      );
    }
  } finally {
    if (temporaryConfigPath) rmSync(temporaryConfigPath, { force: true });
  }
}

applyMigrations(parseTarget(process.argv[2]));
