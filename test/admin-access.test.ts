import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ADMIN_EMAIL,
  accessToken,
  base64UrlJson,
  impostorSigningKey,
  nowInSeconds,
  signedInHeaders,
  type TokenOptions,
} from "./support/access-tokens";
import { deployedWranglerConfig, fetchFromSite, SITE, withSettings } from "./support/site";

const TWO_HOURS = 2 * 60 * 60;

async function adminPageWith(options: TokenOptions) {
  const response = await fetchFromSite("/admin", { headers: await signedInHeaders(options) });
  return { status: response.status, body: await response.text() };
}

afterEach(() => {
  vi.restoreAllMocks();
});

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
    ["a token whose type isn't app", async () => ({ claims: { type: "session" } })],
    ["a token with a forged signature", async () => ({ signingKey: await impostorSigningKey() })],
    ["a token with an unknown signing key ID", async () => ({ kid: "unknown-key-id" })],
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
    ["a token with a JSON array header", async () => `${base64UrlJson(["RS256"])}.${base64UrlJson({})}.abc`],
    ["a token with non-base64url characters", async () => `${base64UrlJson({ alg: "RS256", kid: "k" })}.a+b/c=.sig`],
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
    "/admin/%ZZ",
    "/api/admin",
    "/api/admin/books",
  ])("are refused on every admin path, however it's written: %s", async (path) => {
    expect((await fetchFromSite(path)).status).toBe(403);
  });

  it("handles malformed percent-encoding before admin without leaking admin content", async () => {
    const response = await fetchFromSite("/%ZZadmin");

    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Signed in as");
  });

  it("fails closed with 403 when the Access JWKS endpoint returns 500", async () => {
    const teamDomain = "jwks-500-test.cloudflareaccess.com";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(() => Promise.resolve(new Response("error", { status: 500 })));
    try {
      const headers = await signedInHeaders({ claims: { iss: `https://${teamDomain}` } });
      const response = await withSettings({ ACCESS_TEAM_DOMAIN: teamDomain }, () =>
        fetchFromSite("/admin", { headers }),
      );

      expect(response.status).toBe(403);
      expect(await response.text()).not.toContain("Signed in as");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("ignores non-signing (use: enc) and broken JWKS entries when verifying Access tokens", async () => {
    const teamDomain = "jwks-tolerance-test.cloudflareaccess.com";
    const teamPublicKey = JSON.parse(env.TEST_ACCESS_SIGNING_KEY) as JsonWebKey;
    const { d: _d, p: _p, q: _q, dp: _dp, dq: _dq, qi: _qi, ...publicHalf } = teamPublicKey;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(() =>
      Promise.resolve(
        Response.json({
          keys: [
            { ...publicHalf, kid: "enc-key", use: "enc", alg: "RSA-OAEP" },
            { kty: "RSA", kid: "broken-sig-key", use: "sig", alg: "RS256", n: "not-valid", e: "AQAB" },
            { ...publicHalf, kid: env.TEST_ACCESS_SIGNING_KEY_ID, use: "sig", alg: "RS256" },
          ],
        }),
      ),
    );
    try {
      const headers = await signedInHeaders({ claims: { iss: `https://${teamDomain}` } });
      const response = await withSettings({ ACCESS_TEAM_DOMAIN: teamDomain }, () =>
        fetchFromSite("/admin", { headers }),
      );

      expect(response.status).toBe(200);
      expect(await response.text()).toContain(`Signed in as ${ADMIN_EMAIL}`);
    } finally {
      fetchSpy.mockRestore();
    }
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

describe("admin form posts and unsafe methods", () => {
  it("are refused from another site, with Origin: null, or with no Origin at all", async () => {
    const headers = await signedInHeaders();

    const crossSite = await fetchFromSite("/admin", {
      method: "POST",
      headers: { ...headers, Origin: "https://evil.test" },
    });
    const nullOrigin = await fetchFromSite("/admin/books", {
      method: "POST",
      headers: { ...headers, Origin: "null" },
    });
    const noOrigin = await fetchFromSite("/admin", { method: "POST", headers });

    expect(crossSite.status).toBe(403);
    expect(nullOrigin.status).toBe(403);
    expect(noOrigin.status).toBe(403);
  });

  it.each(["PUT", "DELETE", "PATCH"])("refuses cross-site or originless %s requests with 403", async (method) => {
    const headers = await signedInHeaders();

    const crossSite = await fetchFromSite("/admin/books", {
      method,
      headers: { ...headers, Origin: "https://evil.test" },
    });
    const noOrigin = await fetchFromSite("/admin/books", { method, headers });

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

  it.each(["http://localhost:5173", "http://127.0.0.1:5173", "http://[::1]:5173"])(
    "signs in the ADMIN_DEV_EMAIL address on %s, without Access",
    async (localOrigin) => {
      const response = await withSettings({ ADMIN_DEV_EMAIL: "dev@localhost", ACCESS_AUD: "" }, () =>
        fetchFromSite("/admin", undefined, localOrigin),
      );

      expect(response.status).toBe(200);
      expect(await response.text()).toContain("Signed in as dev@localhost");
    },
  );

  it("does nothing without the setting", async () => {
    const response = await fetchFromSite("/admin", undefined, LOCAL_SITE);

    expect(response.status).toBe(403);
  });

  it("does nothing on non-local hosts including localhost.evil.test, so a deployed Worker can't be signed in by it", async () => {
    const deployed = await withSettings({ ADMIN_DEV_EMAIL: "dev@localhost" }, () => fetchFromSite("/admin"));
    const spoofed = await withSettings({ ADMIN_DEV_EMAIL: "dev@localhost" }, () =>
      fetchFromSite("/admin", undefined, "http://localhost.evil.test"),
    );

    expect(deployed.status).toBe(403);
    expect(spoofed.status).toBe(403);
  });

  it("is never set in the deployed configuration, for production or previews", () => {
    const config = deployedWranglerConfig();
    expect(!config.vars?.ADMIN_DEV_EMAIL && !config.previews?.vars?.ADMIN_DEV_EMAIL).toBe(true);
  });
});
