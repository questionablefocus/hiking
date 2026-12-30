import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import wranglerConfig from "../wrangler.jsonc?raw";
import {
  ADMIN_EMAIL,
  accessToken,
  impostorSigningKey,
  nowInSeconds,
  signedInHeaders,
  type TokenOptions,
} from "./support/access-tokens";

const SITE = "https://hiking.test";

function base64UrlJson(value: unknown): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const TWO_HOURS = 2 * 60 * 60;

function fetchFromSite(path: string, init?: RequestInit, site = SITE) {
  return exports.default.fetch(`${site}${path}`, init);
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

async function adminPageWith(options: TokenOptions) {
  const response = await fetchFromSite("/admin", { headers: await signedInHeaders(options) });
  return { status: response.status, body: await response.text() };
}

describe("the admin home page", () => {
  it("shows the signed-in admin who they are, with a way to sign out", async () => {
    const response = await fetchFromSite("/admin", { headers: await signedInHeaders() });
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain(`Signed in as ${ADMIN_EMAIL}`);
    expect(body).toContain('href="/cdn-cgi/access/logout"');
    expect(body).toContain('aria-label="Admin tools"');
  });

  it("is never kept by browsers or the page cache, and never indexed", async () => {
    await withSettings({ PAGE_CACHE: "on" }, async () => {
      const signedIn = await fetchFromSite("/admin", { headers: await signedInHeaders() });
      await signedIn.text();
      const afterwardsWithoutToken = await fetchFromSite("/admin");

      expect(signedIn.headers.get("Cache-Control")).toBe("private, no-store");
      expect(signedIn.headers.get("X-Page-Cache")).toBeNull();
      expect(signedIn.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
      expect(afterwardsWithoutToken.status).toBe(403);
      expect(await afterwardsWithoutToken.text()).not.toContain(ADMIN_EMAIL);
    });
  });
});

describe("requests without a genuine Access token", () => {
  it("are refused when there's no token", async () => {
    const response = await fetchFromSite("/admin");

    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it.each<[string, () => Promise<TokenOptions>]>([
    ["an expired token", async () => ({ claims: { exp: nowInSeconds() - TWO_HOURS } })],
    ["a token that isn't valid yet", async () => ({ claims: { nbf: nowInSeconds() + TWO_HOURS } })],
    ["a token for another Access application", async () => ({ claims: { aud: ["another-application"] } })],
    ["a token from another Access team", async () => ({ claims: { iss: "https://elsewhere.cloudflareaccess.com" } })],
    ["a token without an email", async () => ({ claims: { email: undefined } })],
    ["a token with a forged signature", async () => ({ signingKey: await impostorSigningKey() })],
  ])("are refused with %s", async (_, tokenOptions) => {
    const { status, body } = await adminPageWith(await tokenOptions());

    expect(status).toBe(403);
    expect(body).not.toContain("Signed in as");
  });

  it.each([
    [
      "an unsigned token",
      async () => `${base64UrlJson({ alg: "none", typ: "JWT" })}.${(await accessToken()).split(".")[1]}.`,
    ],
    ["a token without its signature", async () => (await accessToken()).split(".").slice(0, 2).join(".")],
    ["something that isn't a token", async () => "not-a-token"],
  ])("are refused with %s", async (_, token) => {
    const response = await fetchFromSite("/admin", { headers: { "Cf-Access-Jwt-Assertion": await token() } });

    expect(response.status).toBe(403);
  });

  it.each([
    "/admin/",
    "/admin/books",
    "/admin.data",
    "/ADMIN",
    "/Admin/Books",
    "/%61dmin",
    "//admin",
    "/api/admin",
    "/api/admin/books",
  ])("are refused on every admin path, however it's written: %s", async (path) => {
    expect((await fetchFromSite(path)).status).toBe(403);
  });

  it("leave the public pages alone", async () => {
    expect((await fetchFromSite("/")).status).toBe(200);
    expect((await fetchFromSite("/administrative-boundaries")).status).toBe(404);
  });
});

describe("the admin without Access configured", () => {
  it.each([{ ACCESS_AUD: "" }, { ACCESS_TEAM_DOMAIN: "" }, { ACCESS_TEAM_DOMAIN: "example.com" }])(
    "refuses everyone, even with a genuine token: %o",
    async (missingSetting) => {
      const headers = await signedInHeaders();
      const response = await withSettings(missingSetting, () => fetchFromSite("/admin", { headers }));

      expect(response.status).toBe(404);
    },
  );
});

describe("admin form posts", () => {
  it("are refused from another site, or with no Origin at all", async () => {
    const headers = await signedInHeaders();

    const crossSite = await fetchFromSite("/admin", {
      method: "POST",
      headers: { ...headers, Origin: "https://evil.test" },
    });
    const noOrigin = await fetchFromSite("/admin", { method: "POST", headers });

    expect(crossSite.status).toBe(403);
    expect(noOrigin.status).toBe(403);
  });

  it("are let through from the admin's own pages", async () => {
    const response = await fetchFromSite("/admin", {
      method: "POST",
      headers: { ...(await signedInHeaders()), Origin: SITE },
    });

    // The admin home page has no form of its own yet, so React Router answers that it takes no posts.
    expect(response.status).toBe(405);
  });
});

describe("local development's admin sign-in", () => {
  const LOCAL_SITE = "http://localhost:5173";

  it("signs in the ADMIN_DEV_EMAIL address on localhost, without Access", async () => {
    const response = await withSettings({ ADMIN_DEV_EMAIL: "dev@localhost", ACCESS_AUD: "" }, () =>
      fetchFromSite("/admin", undefined, LOCAL_SITE),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Signed in as dev@localhost");
  });

  it("does nothing without the setting", async () => {
    const response = await fetchFromSite("/admin", undefined, LOCAL_SITE);

    expect(response.status).toBe(403);
  });

  it("does nothing on any host but localhost, so a deployed Worker can't be signed in by it", async () => {
    const response = await withSettings({ ADMIN_DEV_EMAIL: "dev@localhost" }, () => fetchFromSite("/admin"));

    expect(response.status).toBe(403);
  });

  it("is never set in the deployed configuration, for production or previews", () => {
    const deployedSettings = [...wranglerConfig.matchAll(/"ADMIN_DEV_EMAIL":\s*"([^"]*)"/g)].map((match) => match[1]);

    expect(deployedSettings).toEqual(["", ""]);
  });
});
