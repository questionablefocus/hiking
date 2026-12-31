import { describe, expect, it } from "vitest";

import { CookieJar, fetchAs, signIn } from "./support/accounts";
import { textOf, textsOf } from "./support/html";
import { SITE } from "./support/site";

/** Keeps settings for whoever this browser is, as /settings does, from hiking's own page. */
function keepSettings(jar: CookieJar, settings: unknown, origin = SITE): Promise<Response> {
  return fetchAs(jar, "/api/preferences/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ settings }),
  });
}

function rememberPlaceCategories(jar: CookieJar, placeCategories: unknown): Promise<Response> {
  return fetchAs(jar, "/api/preferences/place-categories", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: SITE },
    body: JSON.stringify({ placeCategories }),
  });
}

/** The distance units checked on a server-rendered /settings page. */
async function checkedDistanceUnitsIn(html: string): Promise<string[]> {
  const checkedUnits: string[] = [];
  await new HTMLRewriter()
    .on('input[name="distance-units"][checked]', {
      element(input) {
        checkedUnits.push(input.getAttribute("value") ?? "");
      },
    })
    .transform(new Response(html))
    .text();
  return checkedUnits;
}

/** The South Downs Way's distance, as the server renders its page. */
async function distanceShownFor(jar: CookieJar): Promise<string> {
  const html = await (await fetchAs(jar, "/routes/south-downs-way")).text();
  const [distance] = await textsOf(html, 'section[aria-label="Route stats"] dd');
  return distance;
}

describe("settings", () => {
  it("draws a signed-in person's pages in their units from the start, on any device", async () => {
    const ada = await signIn({ email: "ada.units@example.com" });

    expect((await keepSettings(ada.jar, { distanceUnits: "mi" })).status).toBe(204);

    const adaElsewhere = await signIn({ email: "ada.units@example.com" });
    expect(await distanceShownFor(ada.jar)).toBe("101.6 mi");
    expect(await distanceShownFor(adaElsewhere.jar)).toBe("101.6 mi");
  });

  it("goes with nobody else: everyone signed out gets the same page, in kilometres", async () => {
    const ada = await signIn({ email: "ada.alone@example.com" });
    await keepSettings(ada.jar, { distanceUnits: "mi" });
    const grace = await signIn({ email: "grace.alone@example.com" });

    expect(await distanceShownFor(grace.jar)).toBe("163.6 km");
    expect(await distanceShownFor(new CookieJar())).toBe("163.6 km");
  });

  it("keeps the latest settings, leaving out any that don't exist or can't be", async () => {
    const ada = await signIn({ email: "ada.latest@example.com" });
    await keepSettings(ada.jar, { distanceUnits: "mi" });

    expect((await keepSettings(ada.jar, { distanceUnits: "furlongs", colour: "red" })).status).toBe(204);

    expect(await distanceShownFor(ada.jar)).toBe("163.6 km");
  });

  it("keeps settings and remembered kinds of place apart, each without losing the other", async () => {
    const ada = await signIn({ email: "ada.both@example.com" });

    await rememberPlaceCategories(ada.jar, ["campsite"]);
    await keepSettings(ada.jar, { distanceUnits: "mi" });
    await rememberPlaceCategories(ada.jar, ["campsite", "water"]);

    const html = await (await fetchAs(ada.jar, "/routes/south-downs-way")).text();
    expect(await textsOf(html, 'button[aria-pressed="true"]')).toEqual(["Campsites", "Water"]);
    expect(await distanceShownFor(ada.jar)).toBe("101.6 mi");
  });

  it("is only for someone signed in, from hiking's own pages, with a short object", async () => {
    const ada = await signIn({ email: "ada.refusals@example.com" });

    expect((await keepSettings(new CookieJar(), { distanceUnits: "mi" })).status).toBe(403);
    expect((await keepSettings(ada.jar, { distanceUnits: "mi" }, "https://elsewhere.example")).status).toBe(403);
    expect((await keepSettings(ada.jar, "mi")).status).toBe(400);
    expect((await keepSettings(ada.jar, { distanceUnits: "mi", padding: "x".repeat(2000) })).status).toBe(413);
    expect(await distanceShownFor(ada.jar)).toBe("163.6 km");
  });

  it("offers kilometres until the visitor chooses otherwise, and a signed-in person's own choice", async () => {
    const ada = await signIn({ email: "ada.checked@example.com" });
    await keepSettings(ada.jar, { distanceUnits: "mi" });

    const signedOut = await (await fetchAs(new CookieJar(), "/settings")).text();
    const signedIn = await (await fetchAs(ada.jar, "/settings")).text();

    expect(await checkedDistanceUnitsIn(signedOut)).toEqual(["km"]);
    expect(await checkedDistanceUnitsIn(signedIn)).toEqual(["mi"]);
  });

  it("says where settings are kept", async () => {
    const ada = await signIn({ email: "ada.where@example.com" });

    const signedIn = await (await fetchAs(ada.jar, "/settings")).text();
    const signedOut = await (await fetchAs(new CookieJar(), "/settings")).text();

    expect(await textOf(signedIn, "main")).toContain("Kept with your account, so they follow you to any device.");
    expect(await textOf(signedOut, "main")).toContain("Kept on this device. Sign in to keep them with your account");
  });
});
