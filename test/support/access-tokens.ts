import { env } from "cloudflare:workers";

/**
 * Cloudflare Access tokens for the admin tests, signed with the stand-in Access team's key (vitest.config.ts), whose
 * public half the Worker fetches as the team's keys.
 */

export const ADMIN_EMAIL = "admin@example.com";
const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;
const HOUR_SECONDS = 60 * 60;

export interface TokenOptions {
  claims?: Record<string, unknown>;
  /** Signs with this key instead of the team's (a forgery), under the team's key ID. */
  signingKey?: CryptoKey;
  /** Overrides the JWT header `kid` (e.g., to test an unknown signing key ID). */
  kid?: string;
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function base64UrlJson(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function teamSigningKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey("jwk", JSON.parse(env.TEST_ACCESS_SIGNING_KEY), RS256, false, ["sign"]);
}

/** A key pair nobody published, for forged tokens. */
export async function impostorSigningKey(): Promise<CryptoKey> {
  const pair = await crypto.subtle.generateKey(
    { ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    false,
    ["sign", "verify"],
  );
  return (pair as CryptoKeyPair).privateKey;
}

export function nowInSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

/** A token as Access issues it for the test application: signed in as the admin for the next hour. */
export async function accessToken({ claims = {}, signingKey, kid }: TokenOptions = {}): Promise<string> {
  const header = { alg: "RS256", kid: kid ?? env.TEST_ACCESS_SIGNING_KEY_ID, typ: "JWT" };
  const payload = {
    aud: [env.ACCESS_AUD],
    iss: `https://${env.ACCESS_TEAM_DOMAIN}`,
    email: ADMIN_EMAIL,
    sub: "test-user-id",
    iat: nowInSeconds(),
    exp: nowInSeconds() + HOUR_SECONDS,
    type: "app",
    ...claims,
  };
  const signedPart = `${base64UrlJson(header)}.${base64UrlJson(payload)}`;
  const signature = await crypto.subtle.sign(
    RS256,
    signingKey ?? (await teamSigningKey()),
    new TextEncoder().encode(signedPart),
  );
  return `${signedPart}.${base64Url(new Uint8Array(signature))}`;
}

/** The header Access adds to the requests it lets through. */
export async function signedInHeaders(options?: TokenOptions): Promise<Record<string, string>> {
  return { "Cf-Access-Jwt-Assertion": await accessToken(options) };
}
