import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { CookieJar, fetchAs, signIn, signOut } from "./support/accounts";
import { textOf } from "./support/html";
import { deployedSettings, SITE } from "./support/site";

const SESSION_COOKIE = "__Host-hiking_session";

async function headerOf(jar: CookieJar, path = "/books"): Promise<string> {
  return textOf(await (await fetchAs(jar, path)).text(), "header");
}

/** Runs with some Worker settings changed, as if deployed with them, then puts them back. */
async function withSettings<T>(settings: Partial<Record<keyof Env, string>>, run: () => Promise<T>): Promise<T> {
  const before = Object.fromEntries(Object.keys(settings).map((name) => [name, env[name as keyof Env]]));
  Object.assign(env, settings);
  try {
    return await run();
  } finally {
    Object.assign(env, before);
  }
}

/** As in production before go-live, and on PR previews. */
const SIGN_IN_NOT_SET_UP = { AUTH_ISSUER: "", HIKING_CLIENT_SECRET: "" };

describe("signing in", () => {
  it("offers a signed-out visitor a sign-in that comes back to the page they were on", async () => {
    const page = await (await fetchAs(new CookieJar(), "/books")).text();

    expect(await textOf(page, "header")).toContain("Sign in");
    expect(page).toContain(`href="/auth/sign-in?return_to=%2Fbooks"`);
  });

  it("sends the visitor to the shared sign-in as hiking, to come back to hiking's callback", async () => {
    const response = await fetchAs(new CookieJar(), "/auth/sign-in?return_to=/books");
    const authorize = new URL(response.headers.get("Location")!);

    expect(response.status).toBe(302);
    expect(authorize.origin).toBe(env.AUTH_ISSUER);
    expect(authorize.pathname).toBe("/authorize");
    expect(authorize.searchParams.get("client_id")).toBe("hiking");
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${SITE}/auth/callback`);
  });

  it("comes back to the page the sign-in started from, signed in, with the person in the header", async () => {
    const { jar, landedOn } = await signIn({ returnTo: "/books" });

    expect(landedOn).toBe("/books");
    expect(jar.has(SESSION_COOKIE)).toBe(true);
    const header = await headerOf(jar);
    expect(header).toContain("Test Person");
    expect(header).toContain("Sign out");
    expect(header).toContain("Sign out of all apps");
    expect(header).not.toContain("Sign in");
  });

  it("only ever comes back to a page on hiking", async () => {
    expect((await signIn({ returnTo: "https://elsewhere.example/" })).landedOn).toBe("/");
    expect((await signIn({ returnTo: "//elsewhere.example/" })).landedOn).toBe("/");
  });

  it("says so when a sign-in can't finish, with a way to try again", async () => {
    const response = await fetchAs(new CookieJar(), "/auth/callback?code=made-up&state=made-up");
    const body = await response.text();

    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await textOf(body, "main")).toContain("That sign-in didn't finish");
    expect(body).toContain('href="/auth/sign-in"');
  });
});

describe("reading the API while signed in", () => {
  it("leaves the session alone and lets browsers keep the data, as for anyone", async () => {
    const { jar } = await signIn();

    const response = await fetchAs(jar, "/api/routes/south-downs-way");

    expect(response.headers.getSetCookie()).toEqual([]);
    expect(response.headers.get("Cache-Control")).toMatch(/^public/);
  });
});

describe("signing out", () => {
  it("signs out of hiking and goes back to the page it was on", async () => {
    const { jar } = await signIn();

    const response = await signOut(jar, { return_to: "/books" });

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/books");
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    expect(await headerOf(jar)).toContain("Sign in");
  });

  it("signs out of hiking first, then asks the shared sign-in to sign out of every app", async () => {
    const { jar } = await signIn();

    const response = await signOut(jar, { return_to: "/books", everywhere: "yes" });
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    const onwards = await fetchAs(jar, response.headers.get("Location")!);
    const signOutPage = new URL(onwards.headers.get("Location")!);

    expect(`${signOutPage.origin}${signOutPage.pathname}`).toBe(`${env.AUTH_ISSUER}/sign-out`);
    expect(signOutPage.searchParams.get("client_id")).toBe("hiking");
    expect(signOutPage.searchParams.get("post_logout_redirect_uri")).toBe(`${SITE}/`);
  });

  it("refuses a sign-out posted from another site", async () => {
    const { jar } = await signIn();

    const response = await signOut(jar, { return_to: "/", everywhere: "yes" }, "cross-site");

    expect(response.status).toBe(403);
    expect(jar.has(SESSION_COOKIE)).toBe(true);
    expect(await headerOf(jar)).toContain("Test Person");
  });
});

describe("where sign-in isn't set up (production before go-live, PR previews)", () => {
  it("is how production and previews are deployed until go-live", () => {
    expect(deployedSettings("AUTH_ISSUER")).toEqual(["", ""]);
    expect(deployedSettings("LOCAL_HIKING_CLIENT_SECRET")).toEqual(["", ""]);
  });

  it("never uses the local runs' client secret with a sign-in that isn't on this machine", async () => {
    const header = await withSettings(
      { ...SIGN_IN_NOT_SET_UP, AUTH_ISSUER: "https://auth.example", LOCAL_HIKING_CLIENT_SECRET: "x".repeat(40) },
      () => headerOf(new CookieJar()),
    );

    expect(header).not.toContain("Sign in");
  });

  it("turns sign-in off, rather than breaking pages, when its settings are wrong", async () => {
    const page = await withSettings(
      { AUTH_ISSUER: "https://auth.example/not-an-origin", HIKING_CLIENT_SECRET: "short" },
      () => fetchAs(new CookieJar(), "/books"),
    );

    expect(page.status).toBe(200);
    expect(await textOf(await page.text(), "header")).not.toContain("Sign in");
  });

  it("offers no sign-in, and its routes say it's unavailable", async () => {
    await withSettings(SIGN_IN_NOT_SET_UP, async () => {
      const header = await headerOf(new CookieJar());
      const signInRoute = await fetchAs(new CookieJar(), "/auth/sign-in");

      expect(header).not.toContain("Sign in");
      expect(signInRoute.status).toBe(503);
    });
  });
});
