import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { unstable_readConfig } from "wrangler";

export const WRANGLER_CONFIG_PATH = "wrangler.jsonc";
const TEMP_CONFIG_DIR = ".wrangler/tmp";

export type WranglerConfig = ReturnType<typeof unstable_readConfig>;

export function readWranglerConfig(): WranglerConfig {
  return unstable_readConfig({ config: WRANGLER_CONFIG_PATH }, { hideWarnings: true });
}

/**
 * Writes a unique temporary config whose top-level D1 bindings are the preview databases, with the production
 * migrations folders. `wrangler d1` commands only read top-level bindings, not the `previews` block. Callers should
 * remove the returned path in a `finally` block.
 */
export function writePreviewD1Config(config: WranglerConfig): string {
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
  mkdirSync(TEMP_CONFIG_DIR, { recursive: true });
  const previewConfigPath = path.join(TEMP_CONFIG_DIR, `preview-d1-${process.pid}-${randomUUID()}.json`);
  writeFileSync(
    previewConfigPath,
    JSON.stringify({ name: config.name, account_id: config.account_id, d1_databases: previewDatabases }, null, 2),
  );
  return previewConfigPath;
}
