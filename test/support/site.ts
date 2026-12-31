import { env } from "cloudflare:workers";
import { afterAll, beforeAll } from "vitest";

import wranglerConfig from "../../wrangler.jsonc?raw";

/** The origin the Worker tests reach hiking at. */
export const SITE = "https://hiking.test";

/** A setting's values in `wrangler.jsonc`, as deployed: production's first, then previews'. */
export function deployedSettings(name: string): string[] {
  return [...wranglerConfig.matchAll(new RegExp(`"${name}":\\s*"([^"]*)"`, "g"))].map((match) => match[1]);
}

/** Runs with some Worker settings changed, as if deployed with them, then puts them back. */
export async function withSettings<T>(settings: Partial<Record<keyof Env, string>>, run: () => Promise<T>): Promise<T> {
  const before = Object.fromEntries(Object.keys(settings).map((name) => [name, env[name as keyof Env]]));
  Object.assign(env, settings);
  try {
    return await run();
  } finally {
    Object.assign(env, before);
  }
}

/** Runs every test in the file (or `describe` block) with some Worker settings changed, as if deployed with them. */
export function settingsForEveryTest(settings: Partial<Record<keyof Env, string>>): void {
  let before: Record<string, unknown> = {};
  beforeAll(() => {
    before = Object.fromEntries(Object.keys(settings).map((name) => [name, env[name as keyof Env]]));
    Object.assign(env, settings);
  });
  afterAll(() => {
    Object.assign(env, before);
  });
}
