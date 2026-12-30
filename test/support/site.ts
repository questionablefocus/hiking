import wranglerConfig from "../../wrangler.jsonc?raw";

/** The origin the Worker tests reach hiking at. */
export const SITE = "https://hiking.test";

/** A setting's values in `wrangler.jsonc`, as deployed: production's first, then previews'. */
export function deployedSettings(name: string): string[] {
  return [...wranglerConfig.matchAll(new RegExp(`"${name}":\\s*"([^"]*)"`, "g"))].map((match) => match[1]);
}
