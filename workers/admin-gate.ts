import { type AccessApplication, type AccessIdentity, verifyAccessToken } from "./access-jwt";

/**
 * The gate in front of the admin (`/admin`, `/admin/*`, its `.data` requests and `/api/admin/*`). Cloudflare Access
 * asks for the sign-in, but the Worker checks Access's token itself on every admin request (PLAN 1.6), so a request
 * that gets past Access some other way (a workers.dev URL, a forged header) is refused. Deny by default: without the
 * team domain and audience tag (previews, local runs), every admin request is refused.
 */

/** Paths React Router matches case-insensitively and after decoding, so the gate compares them the same way. */
const ADMIN_PATH = /^\/(api\/)?admin(\/|\.data$|$)/;
/** Access team domains look like `example.cloudflareaccess.com`; anything else is treated as not configured. */
const ACCESS_TEAM_DOMAIN = /^[a-z0-9-]+\.cloudflareaccess\.com$/;
const ACCESS_TOKEN_HEADER = "Cf-Access-Jwt-Assertion";
/** Only a Worker running on this machine answers these; no deployed Worker can be reached by them. */
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
export const ADMIN_CACHE_CONTROL = "private, no-store";

export type SignedInAdmin = AccessIdentity;

type AdminCheck = { admin: SignedInAdmin } | { refusedWith: 403 | 404 };

function comparablePath(pathname: string): string {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Not valid percent-encoding: React Router wouldn't decode it either.
  }
  return decoded.toLowerCase().replace(/\/{2,}/g, "/");
}

export function isAdminRequest(request: Request): boolean {
  return ADMIN_PATH.test(comparablePath(new URL(request.url).pathname));
}

function configuredAccessApplication(env: Env): AccessApplication | null {
  const teamDomain = env.ACCESS_TEAM_DOMAIN.trim().toLowerCase();
  const audience = env.ACCESS_AUD.trim();
  if (!ACCESS_TEAM_DOMAIN.test(teamDomain) || audience === "") return null;
  return { teamDomain, audience };
}

/**
 * Local development's stand-in for Access: `ADMIN_DEV_EMAIL` in `.dev.vars` signs that address in, but only on
 * localhost, so it does nothing in a deployed Worker even if it were set there. wrangler.jsonc keeps it empty.
 */
function localDevelopmentAdmin(request: Request, env: Env): SignedInAdmin | null {
  const email: string = env.ADMIN_DEV_EMAIL;
  if (email === "") return null;
  return LOCAL_HOSTNAMES.has(new URL(request.url).hostname) ? { email } : null;
}

async function checkAdmin(request: Request, env: Env): Promise<AdminCheck> {
  const devAdmin = localDevelopmentAdmin(request, env);
  if (devAdmin) return { admin: devAdmin };
  const application = configuredAccessApplication(env);
  if (!application) return { refusedWith: 404 };
  const token = request.headers.get(ACCESS_TOKEN_HEADER);
  const admin = token ? await verifyAccessToken(token, application) : null;
  return admin ? { admin } : { refusedWith: 403 };
}

/**
 * Access's cookie goes with requests from any site, so a form post to the admin must come from the admin's own pages:
 * browsers send `Origin` with every POST, and a cross-site one names the other site.
 */
function isFromAnotherSite(request: Request): boolean {
  if (SAFE_METHODS.has(request.method)) return false;
  return request.headers.get("Origin") !== new URL(request.url).origin;
}

function adminHeaders(headers: Headers): Headers {
  headers.set("Cache-Control", ADMIN_CACHE_CONTROL);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return headers;
}

function refusal(status: 403 | 404): Response {
  const body = status === 404 ? "Not found" : "Forbidden";
  return new Response(body, { status, headers: adminHeaders(new Headers({ "Content-Type": "text/plain" })) });
}

/**
 * Serves an admin request to a signed-in admin, never from or into the page cache, or refuses it: 404 when Access
 * isn't configured, 403 for a missing or invalid token or a cross-site form post.
 */
export async function serveAdminRequest(
  request: Request,
  env: Env,
  renderForAdmin: (request: Request, admin: SignedInAdmin) => Promise<Response>,
): Promise<Response> {
  const check = await checkAdmin(request, env);
  if ("refusedWith" in check) return refusal(check.refusedWith);
  if (isFromAnotherSite(request)) return refusal(403);
  const response = await renderForAdmin(request, check.admin);
  const privateResponse = new Response(response.body, response);
  adminHeaders(privateResponse.headers);
  return privateResponse;
}
