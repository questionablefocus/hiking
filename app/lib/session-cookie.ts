/**
 * The cookie holding a signed-in person's session (the auth client's default name for hiking). Kept apart from the
 * client so the page cache (workers/page-cache.ts) can tell signed-in requests apart without loading the client.
 */
export const SESSION_COOKIE_NAME = "__Host-hiking_session";

/** Whether the request carries a session cookie, read the same way the auth client reads it. */
export function carriesSessionCookie(request: Request): boolean {
  return (request.headers.get("Cookie") ?? "")
    .split(";")
    .some((pair) => pair.trim().split("=")[0] === SESSION_COOKIE_NAME);
}
