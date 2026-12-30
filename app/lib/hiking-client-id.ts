import { sessionCookieName } from "@questionablefocus/auth-client/cookies";

/** Hiking's ID at the shared sign-in (its `client_id`), which also names its session cookie. */
export const HIKING_CLIENT_ID = "hiking";

/** The cookie a signed-in person's session lives in. */
export const SESSION_COOKIE = sessionCookieName(HIKING_CLIENT_ID);
