import { env } from "cloudflare:workers";

import { isLocalHostname } from "./local-hostname.server";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const SITEVERIFY_TIMEOUT_MS = 5000;

/**
 * Checks a Cloudflare Turnstile token with Cloudflare (a token only verifies once). False if it doesn't verify,
 * or if Turnstile isn't set up (no secret), so nothing protected by it can be used without it.
 */
export async function isHumanVerified(token: string, remoteIp: string | null): Promise<boolean> {
  const secret = (env.TURNSTILE_SECRET_KEY ?? "").trim();
  if (!secret) {
    console.error("TURNSTILE_SECRET_KEY isn't set, so nothing protected by Turnstile can be used");
    return false;
  }
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (remoteIp) form.append("remoteip", remoteIp);
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });
    if (!response.ok) return false;
    const outcome = await response.json<{ success: boolean }>();
    return outcome.success === true;
  } catch (error) {
    console.error("Couldn't reach Turnstile to verify a token", error);
    return false;
  }
}

/** Cloudflare's documented test site key, which always passes. Real site keys don't work on localhost. */
const TEST_SITE_KEY_FOR_LOCAL_RUNS = "1x00000000000000000000AA";

/**
 * The Turnstile site key for the page being served: the real one, or the test key on localhost (local development
 * and end-to-end tests, whose .dev.vars holds the matching test secret).
 */
export function turnstileSiteKeyFor(request: Request): string {
  return isLocalHostname(new URL(request.url).hostname)
    ? TEST_SITE_KEY_FOR_LOCAL_RUNS
    : (env.TURNSTILE_SITE_KEY ?? "").trim();
}
