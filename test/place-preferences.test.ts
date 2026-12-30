import { describe, expect, it } from "vitest";

import { CookieJar, fetchAs, signIn } from "./support/accounts";
import { textsOf } from "./support/html";
import { SITE } from "./support/site";

/** Remembers place categories for whoever this browser is, as the route page and planner do, from hiking's own page. */
function rememberPlaceCategories(jar: CookieJar, placeCategories: unknown, origin = SITE): Promise<Response> {
  return fetchAs(jar, "/api/preferences/place-categories", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ placeCategories }),
  });
}

/** The place chips switched on when a route page opens, as the server renders it. */
async function chipsOnWhenARouteOpens(jar: CookieJar, slug = "south-downs-way"): Promise<string[]> {
  const html = await (await fetchAs(jar, `/routes/${slug}`)).text();
  return textsOf(html, 'button[aria-pressed="true"]');
}

describe("remembered place categories", () => {
  it("opens every route with the kinds of place a signed-in person last had on", async () => {
    const ada = await signIn({ email: "ada.places@example.com" });

    const response = await rememberPlaceCategories(ada.jar, ["campsite", "water"]);

    expect(response.status).toBe(204);
    expect(await chipsOnWhenARouteOpens(ada.jar)).toEqual(["Campsites", "Water"]);
    expect(await chipsOnWhenARouteOpens(ada.jar, "west-highland-way")).toEqual(["Campsites", "Water"]);
  });

  it("follows the account to another device, and goes with nobody else", async () => {
    const ada = await signIn({ email: "ada.devices@example.com" });
    await rememberPlaceCategories(ada.jar, ["hostel"]);

    const adaElsewhere = await signIn({ email: "ada.devices@example.com" });
    const grace = await signIn({ email: "grace.devices@example.com" });

    expect(await chipsOnWhenARouteOpens(adaElsewhere.jar)).toEqual(["Hostels and albergues"]);
    expect(await chipsOnWhenARouteOpens(grace.jar)).toEqual([]);
    expect(await chipsOnWhenARouteOpens(new CookieJar())).toEqual([]);
  });

  it("keeps the latest choice, and leaves out kinds of place that don't exist", async () => {
    const ada = await signIn({ email: "ada.changes@example.com" });
    await rememberPlaceCategories(ada.jar, ["campsite", "pub"]);

    await rememberPlaceCategories(ada.jar, ["pub", "unicorn-stable"]);

    expect(await chipsOnWhenARouteOpens(ada.jar)).toEqual(["Pubs"]);
  });

  it("is only for someone signed in, from hiking's own pages, with a short list", async () => {
    const ada = await signIn({ email: "ada.refused@example.com" });

    expect((await rememberPlaceCategories(new CookieJar(), ["campsite"])).status).toBe(403);
    expect((await rememberPlaceCategories(ada.jar, ["campsite"], "https://elsewhere.example")).status).toBe(403);
    expect((await rememberPlaceCategories(ada.jar, "campsite")).status).toBe(400);
    expect(
      (
        await rememberPlaceCategories(
          ada.jar,
          Array.from({ length: 200 }, () => "campsite"),
        )
      ).status,
    ).toBe(413);
    expect(await chipsOnWhenARouteOpens(ada.jar)).toEqual([]);
  });

  it("takes only a few changes a minute from one account", async () => {
    const ada = await signIn({ email: "ada.busy@example.com" });

    const statuses = [];
    for (let change = 0; change < 31; change += 1) {
      // oxlint-disable-next-line no-await-in-loop -- one change after another, as taps come
      statuses.push((await rememberPlaceCategories(ada.jar, change % 2 ? ["pub"] : ["cafe"])).status);
    }

    expect(statuses.filter((status) => status === 204)).toHaveLength(30);
    expect(statuses.at(-1)).toBe(429);
  });
});
