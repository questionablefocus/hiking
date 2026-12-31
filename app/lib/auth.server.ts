import type { AuthClient, Session } from "@questionablefocus/auth-client";
import { env } from "cloudflare:workers";

import { HIKING_CLIENT_ID } from "./hiking-client-id";

/**
 * Hiking's side of the shared Questionable Focus sign-in (auth.questionablefocus.com). The client is only imported
 * once sign-in is set up, so until then (production before go-live, PR previews) a newly started isolate never loads
 * it or its OAuth library. Anything else the app needs from the client comes from its light entries, `/cookies` and
 * `/errors`.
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
    return createAuthClient({ issuer, clientId: HIKING_CLIENT_ID, clientSecret });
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

/** Whether signing in is on here: set up, and set up rightly. Where it's off, no page needs an account. */
export async function isSignInOn(): Promise<boolean> {
  return (await authClient()) !== null;
}

/**
 * Whether someone must sign in before making or changing a plan (PLAN A10): they're signed out, and signing in is on.
 * Where it's off (production until go-live), anyone can, as before accounts.
 */
export async function mustSignInToPlan(session: Session | null): Promise<boolean> {
  return session === null && (await isSignInOn());
}
