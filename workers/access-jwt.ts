/**
 * Checks a Cloudflare Access token (the `Cf-Access-Jwt-Assertion` header): an RS256 JWT signed by one of the Access
 * team's keys, issued by the team, for our Access application, and not expired.
 * https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 */

export interface AccessApplication {
  /** The Zero Trust team domain, such as `example.cloudflareaccess.com`. */
  teamDomain: string;
  /** The Access application's audience (AUD) tag. */
  audience: string;
}

export interface AccessIdentity {
  email: string;
}

/** Leeway for clocks that differ a little between Access and the Worker. */
const CLOCK_SKEW_SECONDS = 60;
/** How long an isolate trusts the team's published keys before fetching them again. */
const SIGNING_KEYS_TTL_MS = 60 * 60 * 1000;
/** An unknown key ID refetches the keys (Access rotates them), but no more often than this. */
const UNKNOWN_KEY_REFETCH_INTERVAL_MS = 60 * 1000;
const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

interface SigningKeys {
  byKeyId: Map<string, CryptoKey>;
  fetchedAt: number;
}

const signingKeysByTeam = new Map<string, SigningKeys>();

interface PublishedKey extends JsonWebKey {
  kid?: string;
}

async function fetchSigningKeys(teamDomain: string): Promise<SigningKeys> {
  const response = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!response.ok) throw new Error(`Access signing keys: HTTP ${response.status}`);
  const { keys } = await response.json<{ keys?: PublishedKey[] }>();
  const rsaKeys = (keys ?? []).filter((key): key is PublishedKey & { kid: string } => key.kty === "RSA" && !!key.kid);
  const imported = await Promise.all(
    rsaKeys.map(async (key) => [key.kid, await crypto.subtle.importKey("jwk", key, RS256, false, ["verify"])] as const),
  );
  const byKeyId = new Map(imported);
  return { byKeyId, fetchedAt: Date.now() };
}

function shouldRefetch(keys: SigningKeys, keyId: string): boolean {
  const age = Date.now() - keys.fetchedAt;
  return age > SIGNING_KEYS_TTL_MS || (!keys.byKeyId.has(keyId) && age > UNKNOWN_KEY_REFETCH_INTERVAL_MS);
}

/** The team's key with this ID, from the keys this isolate has, or freshly fetched ones if those are too old. */
async function signingKey(teamDomain: string, keyId: string): Promise<CryptoKey | undefined> {
  let keys = signingKeysByTeam.get(teamDomain);
  if (!keys || shouldRefetch(keys, keyId)) {
    try {
      keys = await fetchSigningKeys(teamDomain);
      signingKeysByTeam.set(teamDomain, keys);
    } catch (error) {
      console.warn("Couldn't fetch the Access signing keys", error);
    }
  }
  return keys?.byKeyId.get(keyId);
}

function base64UrlBytes(segment: string): Uint8Array<ArrayBuffer> {
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

function base64UrlJson(segment: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(base64UrlBytes(segment)));
  if (typeof parsed !== "object" || parsed === null) throw new Error("Not a JSON object");
  return parsed as Record<string, unknown>;
}

function hasAudience(claims: Record<string, unknown>, audience: string): boolean {
  const { aud } = claims;
  return Array.isArray(aud) ? aud.includes(audience) : aud === audience;
}

function isCurrent(claims: Record<string, unknown>, nowSeconds: number): boolean {
  const { exp, nbf } = claims;
  if (typeof exp !== "number" || exp + CLOCK_SKEW_SECONDS <= nowSeconds) return false;
  return nbf === undefined || (typeof nbf === "number" && nbf - CLOCK_SKEW_SECONDS <= nowSeconds);
}

function identityFromClaims(
  claims: Record<string, unknown>,
  application: AccessApplication,
  nowSeconds: number,
): AccessIdentity | null {
  if (claims.iss !== `https://${application.teamDomain}`) return null;
  if (!hasAudience(claims, application.audience)) return null;
  if (!isCurrent(claims, nowSeconds)) return null;
  if (typeof claims.email !== "string" || claims.email === "") return null;
  return { email: claims.email };
}

/** The signed-in person a genuine, current Access token names, or null for any other token. */
export async function verifyAccessToken(token: string, application: AccessApplication): Promise<AccessIdentity | null> {
  const segments = token.split(".");
  if (segments.length !== 3) return null;
  const [encodedHeader, encodedClaims, encodedSignature] = segments;
  try {
    const header = base64UrlJson(encodedHeader);
    if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
    const key = await signingKey(application.teamDomain, header.kid);
    if (!key) return null;
    const signedPart = new TextEncoder().encode(`${encodedHeader}.${encodedClaims}`);
    const genuine = await crypto.subtle.verify(RS256, key, base64UrlBytes(encodedSignature), signedPart);
    if (!genuine) return null;
    return identityFromClaims(base64UrlJson(encodedClaims), application, Math.floor(Date.now() / 1000));
  } catch {
    return null;
  }
}
