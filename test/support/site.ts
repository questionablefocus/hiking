import { env, exports } from "cloudflare:workers";
import { afterAll, beforeAll } from "vitest";

import wranglerConfigRaw from "../../wrangler.jsonc?raw";

/** The origin the Worker tests reach hiking at. */
export const SITE = "https://hiking.test";

export interface WranglerConfig {
  vars?: Record<string, string>;
  previews?: {
    vars?: Record<string, string>;
  };
}

/** Strips JSONC comments (outside string literals) and trailing commas, then parses JSON. */
function parseJsonc<T>(source: string): T {
  let stripped = "";
  let inString = false;
  let index = 0;
  while (index < source.length) {
    const ch = source[index];
    const next = source[index + 1];
    if (inString) {
      stripped += ch;
      if (ch === "\\" && index + 1 < source.length) {
        stripped += next;
        index += 2;
        continue;
      }
      if (ch === '"') inString = false;
      index += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      stripped += ch;
      index += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      index += 2;
      while (index < source.length && source[index] !== "\n") index += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      index += 2;
      while (index + 1 < source.length && !(source[index] === "*" && source[index + 1] === "/")) index += 1;
      index += 2;
      continue;
    }
    stripped += ch;
    index += 1;
  }
  const withoutTrailingCommas = stripped.replace(/,(\s*[}\]])/g, "$1");
  return JSON.parse(withoutTrailingCommas) as T;
}

const parsedWranglerConfig = parseJsonc<WranglerConfig>(wranglerConfigRaw);

/** The parsed `wrangler.jsonc` configuration for production and previews. */
export function deployedWranglerConfig(): WranglerConfig {
  return parsedWranglerConfig;
}

/** A setting's values in `wrangler.jsonc`, as deployed: production's first, then previews'. */
export function deployedSettings(name: string): string[] {
  return [parsedWranglerConfig.vars?.[name] ?? "", parsedWranglerConfig.previews?.vars?.[name] ?? ""];
}

/** Sends an HTTP request to the built Worker at `site` (default `SITE`). */
export function fetchFromSite(path: string, init?: RequestInit, site = SITE): Promise<Response> {
  return exports.default.fetch(`${site}${path}`, init);
}

/** Sends an HTTP request without following redirects. */
export function fetchWithoutFollowing(path: string, init?: RequestInit, site = SITE): Promise<Response> {
  return fetchFromSite(path, { ...init, redirect: "manual" }, site);
}

/** Fetches a page from the built Worker and reads its HTML body. */
export async function fetchPage(
  path: string,
  init?: RequestInit,
  site = SITE,
): Promise<{ response: Response; html: string }> {
  const response = await fetchFromSite(path, init, site);
  return { response, html: await response.text() };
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
