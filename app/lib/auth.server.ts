import type { AuthClient, SessionCheck, SignInProblem } from "@questionablefocus/auth-client";
import { env } from "cloudflare:workers";

import { SESSION_COOKIE_NAME } from "./session-cookie";

/**
 * Hiking's side of the shared Questionable Focus sign-in (auth.questionablefocus.com). The client is only imported
 * once sign-in is set up, so until then (production before go-live, PR previews) a newly started isolate never loads
 * it or its OAuth library.
 */

interface SignInSettings {
  issuer: string;
  clientSecret: string;
}

/**
 * The client secret: the Worker secret, or on local runs (the fake sign-in on localhost, the only http issuer the
 * client accepts) the one in .dev.vars, which wrangler only reads under a name the config declares.
 */
function clientSecretFor(issuer: string): string | undefined {
  if (env.HIKING_CLIENT_SECRET) return env.HIKING_CLIENT_SECRET;
  const localSecret: string = env.LOCAL_HIKING_CLIENT_SECRET;
  return URL.parse(issuer)?.hostname === "localhost" && localSecret ? localSecret : undefined;
}

function signInSettings(): SignInSettings | null {
  const issuer: string = env.AUTH_ISSUER;
  const clientSecret = issuer ? clientSecretFor(issuer) : undefined;
  return issuer && clientSecret ? { issuer, clientSecret } : null;
}

async function createdClient({ issuer, clientSecret }: SignInSettings): Promise<AuthClient | null> {
  try {
    const { createAuthClient } = await import("@questionablefocus/auth-client");
    return createAuthClient({ issuer, clientId: "hiking", clientSecret, sessionCookieName: SESSION_COOKIE_NAME });
  } catch (error) {
    // A wrong setting turns sign-in off, rather than breaking every page.
    console.error("Sign-in is off: its settings aren't right", error);
    return null;
  }
}

/** The client, made once per isolate for the settings it was made with. */
let made: { settingsKey: string; client: Promise<AuthClient | null> } | undefined;

/**
 * Hiking's client for the shared sign-in, or null where sign-in isn't set up (or is set up wrongly). Without it,
 * every page is as for a signed-out person and no sign-in is offered.
 */
export async function authClient(): Promise<AuthClient | null> {
  const settings = signInSettings();
  if (!settings) return null;
  const settingsKey = `${settings.issuer} ${settings.clientSecret}`;
  if (made?.settingsKey !== settingsKey) made = { settingsKey, client: createdClient(settings) };
  return made.client;
}

/** The auth client, for the sign-in routes: where sign-in isn't set up, they answer 503. */
export async function requireAuthClient(): Promise<AuthClient> {
  const client = await authClient();
  if (!client) throw new Response("Signing in isn't available here", { status: 503 });
  return client;
}

/** Gives a response the session cookies a check refreshed or cleared, unless it sets that cookie itself. */
export async function withSessionCookies(response: Response, check: SessionCheck): Promise<Response> {
  const { addSessionCookies } = await import("@questionablefocus/auth-client");
  return addSessionCookies(response, check.headers);
}

/**
 * Finishes a sign-in at the callback: a redirect back to the page it started from, signed in, or why it couldn't
 * finish. Other errors (the auth service unreachable) are thrown.
 */
export async function finishSignIn(request: Request): Promise<Response | { problem: SignInProblem }> {
  const auth = await requireAuthClient();
  const { SignInError } = await import("@questionablefocus/auth-client");
  try {
    return await auth.handleCallback(request);
  } catch (error) {
    if (error instanceof SignInError) return { problem: error.problem };
    throw error;
  }
}
