import { env } from "cloudflare:workers";
import { afterAll, beforeAll } from "vitest";

import wranglerConfig from "../../wrangler.jsonc?raw";

/** The origin the Worker tests reach hiking at. */
export const SITE = "https://hiking.test";

/** A setting's values in `wrangler.jsonc`, as deployed: production's first, then previews'. */
export function deployedSettings(name: string): string[] {
  return [...wranglerConfig.matchAll(new RegExp(`"${name}":\\s*"([^"]*)"`, "g"))].map((match) => match[1]);
}

type Settings = Partial<Record<keyof Env, string>>;

/** Changes some Worker settings, as if deployed with them, and gives a way to put them back. */
function changeSettings(settings: Settings): () => void {
  const before = Object.fromEntries(Object.keys(settings).map((name) => [name, env[name as keyof Env]]));
  Object.assign(env, settings);
  return () => Object.assign(env, before);
}

/** Runs with some Worker settings changed, as if deployed with them, then puts them back. */
export async function withSettings<T>(settings: Settings, run: () => Promise<T>): Promise<T> {
  const putBack = changeSettings(settings);
  try {
    return await run();
  } finally {
    putBack();
  }
}

/** Runs every test in the file (or `describe` block) with some Worker settings changed, as if deployed with them. */
export function settingsForEveryTest(settings: Settings): void {
  let putBack: (() => void) | undefined;
  beforeAll(() => {
    putBack = changeSettings(settings);
  });
  afterAll(() => putBack?.());
}
