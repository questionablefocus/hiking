import { exports } from "cloudflare:workers";

import { SITE } from "./site";

/** Signing in and out of hiking in the Worker tests, playing the browser against the fake auth service. */

/** A browser's cookies for one site: what it sends, kept up to date from each response's `Set-Cookie`. */
export class CookieJar {
  private readonly cookies = new Map<string, string>();

  keepFrom(response: Response): void {
    for (const setCookie of response.headers.getSetCookie()) {
      const [pair, ...attributes] = setCookie.split(";");
      const name = pair.slice(0, pair.indexOf("="));
      const value = pair.slice(pair.indexOf("=") + 1);
      const isCleared = value === "" || attributes.some((attribute) => attribute.trim() === "Max-Age=0");
      if (isCleared) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  get header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  has(name: string): boolean {
    return this.cookies.has(name);
  }
}

/** A page from hiking, as a browser with these cookies asks for it (keeping any cookies it's given). */
export async function fetchAs(jar: CookieJar, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (jar.header) headers.set("Cookie", jar.header);
  const response = await exports.default.fetch(`${SITE}${path}`, { ...init, headers, redirect: "manual" });
  jar.keepFrom(response);
  return response;
}

export interface SignedIn {
  jar: CookieJar;
  /** Where hiking sent the browser once the sign-in finished. */
  landedOn: string;
}

/**
 * Signs in through hiking's sign-in routes and the fake auth service, as `email` (the fake's own Test Person if not
 * given), starting from `/auth/sign-in?return_to=<returnTo>`.
 */
export async function signIn({ email, returnTo = "/" }: { email?: string; returnTo?: string } = {}): Promise<SignedIn> {
  const jar = new CookieJar();
  const toAuthService = await fetchAs(jar, `/auth/sign-in?return_to=${encodeURIComponent(returnTo)}`);
  const authorizeUrl = new URL(toAuthService.headers.get("Location")!);
  if (email) authorizeUrl.searchParams.set("login_hint", email);

  const backToHiking = await fetch(authorizeUrl, { redirect: "manual" });
  const callbackUrl = new URL(backToHiking.headers.get("Location")!);
  const signedIn = await fetchAs(jar, `${callbackUrl.pathname}${callbackUrl.search}`);
  return { jar, landedOn: signedIn.headers.get("Location")! };
}

/** Posts the account menu's "Sign out" form, as a browser on hiking's own page does unless `fetchSite` says otherwise. */
export function signOut(
  jar: CookieJar,
  { returnTo, fetchSite = "same-origin" }: { returnTo?: string; fetchSite?: string } = {},
): Promise<Response> {
  return fetchAs(jar, "/auth/sign-out", {
    method: "POST",
    headers: { "Sec-Fetch-Site": fetchSite },
    body: new URLSearchParams(returnTo ? { return_to: returnTo } : {}),
  });
}

/** Posts the account menu's "Sign out of all apps" form, from hiking's own page unless `fetchSite` says otherwise. */
export function signOutOfAllApps(jar: CookieJar, { fetchSite = "same-origin" }: { fetchSite?: string } = {}) {
  return fetchAs(jar, "/auth/sign-out-of-all-apps", { method: "POST", headers: { "Sec-Fetch-Site": fetchSite } });
}
