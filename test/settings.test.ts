import { describe, expect, it } from "vitest";

import { CookieJar, fetchAs, signIn } from "./support/accounts";
import { attributesOf, textOf, textsOf } from "./support/html";
import { keepSettings } from "./support/settings";

/** What a route page says about the places it shows, as the server renders it. */
async function placesShownFor(jar: CookieJar, slug = "south-downs-way"): Promise<string> {
  const html = await (await fetchAs(jar, `/routes/${slug}`)).text();
  const [shown] = await textsOf(html, '[aria-label="Places along the route"] p');
  return shown;
}

/** A signed-in person's usual distance a day, in km, as the settings page shows it, or that new plans don't use one. */
async function usualDayDistanceOn(jar: CookieJar): Promise<string> {
  const html = await (await fetchAs(jar, "/settings")).text();
  const [value] = await attributesOf(html, 'input[type="number"]', "value");
  return value ?? "the route's recommended days";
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

  it("keeps each change, leaving out settings that don't exist or can't be, and the rest as they were", async () => {
    const ada = await signIn({ email: "ada.latest@example.com" });
    await keepSettings(ada.jar, { distanceUnits: "mi" });

    expect((await keepSettings(ada.jar, { distanceUnits: "furlongs", colour: "red" })).status).toBe(204);
    expect(await distanceShownFor(ada.jar)).toBe("101.6 mi");

    await keepSettings(ada.jar, { distanceUnits: "km" });
    expect(await distanceShownFor(ada.jar)).toBe("163.6 km");
  });

  it("opens every route with the places a signed-in person chose, leaving out kinds that don't exist", async () => {
    const ada = await signIn({ email: "ada.places@example.com" });

    await keepSettings(ada.jar, { placeCategories: ["campsite", "unicorn-stable", "water"], placesRadiusM: 5000 });

    expect(await placesShownFor(ada.jar)).toBe("Campsites, Water · within 5 km");
    expect(await placesShownFor(ada.jar, "west-highland-way")).toBe("Campsites, Water · within 5 km");
    // Signed out, the server doesn't know what this device chose, so it claims nothing until the page has hydrated.
    expect(await placesShownFor(new CookieJar())).not.toContain("No places shown");
  });

  it("keeps each setting apart, so changing one leaves the others", async () => {
    const ada = await signIn({ email: "ada.apart@example.com" });

    await keepSettings(ada.jar, { placeCategories: ["hostel"] });
    await keepSettings(ada.jar, { distanceUnits: "mi" });
    await keepSettings(ada.jar, { placesRadiusM: 5000 });

    expect(await placesShownFor(ada.jar)).toBe("Hostels and albergues · within 3.1 mi");
    expect(await distanceShownFor(ada.jar)).toBe("101.6 mi");
  });

  it("offers only 1, 2 or 5 km from the route", async () => {
    const ada = await signIn({ email: "ada.radius@example.com" });

    await keepSettings(ada.jar, { placeCategories: ["hostel"], placesRadiusM: 7000 });

    expect(await placesShownFor(ada.jar)).toBe("Hostels and albergues · within 2 km");
  });

  it("says shops alone are looked for further, as they are", async () => {
    const ada = await signIn({ email: "ada.shops@example.com" });

    await keepSettings(ada.jar, { placeCategories: ["shop"] });

    expect(await placesShownFor(ada.jar)).toBe("Shops · within 20 km");
  });

  it("is only for someone signed in, from hiking's own pages, with a short object", async () => {
    const ada = await signIn({ email: "ada.refusals@example.com" });

    expect((await keepSettings(new CookieJar(), { distanceUnits: "mi" })).status).toBe(403);
    expect((await keepSettings(ada.jar, { distanceUnits: "mi" }, "https://elsewhere.example")).status).toBe(403);
    const notAnObject = await keepSettings(ada.jar, "mi");
    expect(notAnObject.status).toBe(400);
    expect(await notAnObject.json()).toEqual({ error: "Send the settings as an object" });
    const tooBig = await keepSettings(ada.jar, { distanceUnits: "mi", padding: "x".repeat(2000) });
    expect(tooBig.status).toBe(413);
    expect(await tooBig.json()).toEqual({ error: "Send a shorter change" });
    expect(await distanceShownFor(ada.jar)).toBe("163.6 km");
  });

  it("takes only a few changes a minute from one account", async () => {
    const ada = await signIn({ email: "ada.settings.busy@example.com" });

    const responses = [];
    for (let change = 0; change < 31; change += 1) {
      // oxlint-disable-next-line no-await-in-loop -- one change after another, as taps come
      responses.push(await keepSettings(ada.jar, { distanceUnits: change % 2 ? "km" : "mi" }));
    }

    expect(responses.filter((response) => response.status === 204)).toHaveLength(30);
    expect(responses.at(-1)?.status).toBe(429);
    expect(await responses.at(-1)?.json()).toEqual({ error: "Too many changes just now" });
  });

  it("offers kilometres until the visitor chooses otherwise, and a signed-in person's own choice", async () => {
    const ada = await signIn({ email: "ada.checked@example.com" });
    await keepSettings(ada.jar, { distanceUnits: "mi" });

    const signedOut = await (await fetchAs(new CookieJar(), "/settings")).text();
    const signedIn = await (await fetchAs(ada.jar, "/settings")).text();

    expect(await checkedDistanceUnitsIn(signedOut)).toEqual(["km"]);
    expect(await checkedDistanceUnitsIn(signedIn)).toEqual(["mi"]);
  });

  it("keeps a usual distance a day between 5 and 60 km, in 100 m steps, and whether new plans use it", async () => {
    const ada = await signIn({ email: "ada.day-distance@example.com" });

    await keepSettings(ada.jar, { newPlanDays: "usualDistance", usualDayDistanceM: 24_960 });
    expect(await usualDayDistanceOn(ada.jar)).toBe("25");
    await keepSettings(ada.jar, { usualDayDistanceM: 100 });
    await keepSettings(ada.jar, { usualDayDistanceM: 1_000_000 });
    await keepSettings(ada.jar, { usualDayDistanceM: "far", newPlanDays: "whenever" });
    expect(await usualDayDistanceOn(ada.jar)).toBe("25");

    await keepSettings(ada.jar, { newPlanDays: "recommended" });
    expect(await usualDayDistanceOn(ada.jar)).toBe("the route's recommended days");
  });

  it("keeps the kinds of place near each night apart from those along routes", async () => {
    const ada = await signIn({ email: "ada.nights@example.com" });

    await keepSettings(ada.jar, { placeCategories: ["hotel"], nightPlaceCategories: ["campsite", "unicorn-stable"] });

    const html = await (await fetchAs(ada.jar, "/settings")).text();
    expect(await textsOf(html, '[aria-labelledby="places-setting"] button[aria-pressed="true"]')).toEqual(["Hotels"]);
    expect(await textsOf(html, '[aria-labelledby="planner-defaults-setting"] button[aria-pressed="true"]')).toEqual([
      "Campsites",
    ]);
  });

  it("hides the route page sections a signed-in person switched off, from the server's page on", async () => {
    const ada = await signIn({ email: "ada.sections@example.com" });

    await keepSettings(ada.jar, { hiddenRouteSections: ["stages", "terrain", "lunch"] });

    const signedIn = await (await fetchAs(ada.jar, "/routes/west-highland-way")).text();
    const signedOut = await (await fetchAs(new CookieJar(), "/routes/west-highland-way")).text();
    expect(await attributesOf(signedIn, "html", "data-hide-route-sections")).toEqual(["terrain stages"]);
    expect(await attributesOf(signedIn, '[data-route-section="stages"]', "data-route-section")).toEqual(["stages"]);
    // Signed out, the page is everyone's: the device's choice is applied by the browser, before the page is drawn.
    expect(await attributesOf(signedOut, "html", "data-hide-route-sections")).toEqual([null]);
    expect(signedOut).toContain('localStorage.getItem("hiking:settings")');

    const settingsPage = await (await fetchAs(ada.jar, "/settings")).text();
    const sections = await textsOf(settingsPage, '[aria-labelledby="route-sections-setting"] label');
    const shown = await attributesOf(settingsPage, '[aria-labelledby="route-sections-setting"] input', "checked");
    expect(sections.filter((_, index) => shown[index] === null)).toEqual(["Difficulty and surface", "Stages"]);
  });

  it("says where settings are kept", async () => {
    const ada = await signIn({ email: "ada.where@example.com" });

    const signedIn = await (await fetchAs(ada.jar, "/settings")).text();
    const signedOut = await (await fetchAs(new CookieJar(), "/settings")).text();

    expect(await textOf(signedIn, "main")).toContain("Kept with your account, so they follow you to any device.");
    expect(await textOf(signedOut, "main")).toContain("Kept on this device. Sign in to keep them with your account");
  });
});
