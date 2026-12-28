/**
 * Applies D1 migrations to every database bound in wrangler.jsonc.
 *
 *   node scripts/apply-d1-migrations.ts local|preview|production
 *
 * `preview` targets the databases in the `previews` block. `wrangler d1 migrations apply` only reads
 * top-level bindings, so those are written to a temporary config with the production migrations folders.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { unstable_readConfig } from "wrangler";

type MigrationTarget = "local" | "preview" | "production";

const WRANGLER_CONFIG_PATH = "wrangler.jsonc";
const PREVIEW_MIGRATIONS_CONFIG_PATH = ".wrangler/tmp/preview-migrations.json";

function parseTarget(argument: string | undefined): MigrationTarget {
  if (argument === "local" || argument === "preview" || argument === "production") return argument;
  throw new Error(`Usage: node scripts/apply-d1-migrations.ts local|preview|production (got "${argument}")`);
}

function writePreviewMigrationsConfig(config: ReturnType<typeof unstable_readConfig>): string {
  const migrationsDirByBinding = new Map(
    config.d1_databases.map((database) => [database.binding, path.resolve(database.migrations_dir ?? "migrations")]),
  );
  const previewDatabases = (config.previews?.d1_databases ?? []).map((database) => {
    const migrationsDir = migrationsDirByBinding.get(database.binding);
    if (!migrationsDir)
      throw new Error(`Preview database ${database.binding} has no production binding to migrate from`);
    return {
      binding: database.binding,
      database_name: database.database_name,
      database_id: database.database_id,
      migrations_dir: migrationsDir,
    };
  });
  mkdirSync(path.dirname(PREVIEW_MIGRATIONS_CONFIG_PATH), { recursive: true });
  writeFileSync(
    PREVIEW_MIGRATIONS_CONFIG_PATH,
    JSON.stringify({ name: config.name, account_id: config.account_id, d1_databases: previewDatabases }, null, 2),
  );
  return PREVIEW_MIGRATIONS_CONFIG_PATH;
}

function applyMigrations(target: MigrationTarget) {
  const config = unstable_readConfig({ config: WRANGLER_CONFIG_PATH }, { hideWarnings: true });
  const configPath = target === "preview" ? writePreviewMigrationsConfig(config) : WRANGLER_CONFIG_PATH;
  const locationFlag = target === "local" ? "--local" : "--remote";
  const bindings = target === "preview" ? (config.previews?.d1_databases ?? []) : config.d1_databases;

  for (const { binding } of bindings) {
    execFileSync("wrangler", ["d1", "migrations", "apply", binding, locationFlag, "--config", configPath], {
      stdio: "inherit",
    });
  }
}

applyMigrations(parseTarget(process.argv[2]));
