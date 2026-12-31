import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { evenDays, type TripInputs } from "~/lib/trip-plan";

import seedRoutes from "../fixtures/seed/routes/routes.json";
import { CookieJar, fetchAs, signIn, type SignedIn } from "./support/accounts";
import { textOf } from "./support/html";
import { SITE, withSettings } from "./support/site";

const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
const stretch = { direction: "forward" as const, fromKm: 0, toKm: southDownsWay.distance_m / 1000 };
const ANONYMOUS = new CookieJar();

function daysOf(count: number): TripInputs {
  return { ...stretch, days: evenDays(stretch, count) };
}

/** A different made-up address per save, so the rate limit on new plans never bites. */
let addressCount = 0;

/** Saves a new 5-day South Downs Way plan as the planner does, and gives its ID. */
async function savePlanAs({ jar }: SignedIn): Promise<string> {
  addressCount += 1;
  const response = await fetchAs(jar, "/api/plans", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": `198.51.100.${addressCount}`, Origin: SITE },
    body: JSON.stringify({ turnstileToken: null, routeId: southDownsWay.id, inputs: daysOf(5), starred: [] }),
  });
  expect(response.status).toBe(201);
  return (await response.json<{ id: string }>()).id;
}

/** When the plan was last saved, as its editor knows it: what its next changes are based on. */
async function latestSave(id: string): Promise<string> {
  const row = await env.CORE_DB.prepare("SELECT updated_at FROM plans WHERE id = ?")
    .bind(id)
    .first<{ updated_at: string }>();
  return row?.updated_at ?? "never";
}

/**
 * Saves changes to a plan as its editor does, based on its latest save unless `basedOn` says otherwise, from hiking's
 * own page unless `origin` is empty.
 */
async function saveChanges(
  jar: CookieJar,
  id: string,
  content: object,
  { origin = SITE, basedOn }: { origin?: string; basedOn?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  const body = JSON.stringify({ basedOn: basedOn ?? (await latestSave(id)), ...content });
  return fetchAs(jar, `/api/plans/${id}`, { method: "PUT", headers, body });
}

async function planHeading(jar: CookieJar, id: string): Promise<string> {
  return textOf(await (await fetchAs(jar, `/plans/${id}`)).text(), "h2");
}

describe("editing a plan in place", () => {
  it("lets its owner change the plan at its own link, and everyone then sees the change there", async () => {
    const ada = await signIn({ email: "ada.editing@example.com" });
    const grace = await signIn({ email: "grace.reading@example.com" });
    const id = await savePlanAs(ada);

    const response = await saveChanges(ada.jar, id, { inputs: daysOf(8), starred: [] });

    expect(response.status).toBe(200);
    expect((await response.json<{ updatedAt: string }>()).updatedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    for (const jar of [ada.jar, grace.jar, ANONYMOUS]) {
      // oxlint-disable-next-line no-await-in-loop -- each reader in turn
      expect(await planHeading(jar, id)).toBe("8-day trip on the South Downs Way");
    }
    const myPlans = await (await fetchAs(ada.jar, "/my-plans")).text();
    expect(myPlans.match(/href="\/plans\/[\w-]{22}"/g)).toEqual([`href="/plans/${id}"`]);
  });

  it("is only for the plan's owner, signed in, on hiking's own pages", async () => {
    const ada = await signIn({ email: "ada.guarding@example.com" });
    const grace = await signIn({ email: "grace.meddling@example.com" });
    const id = await savePlanAs(ada);
    const changes = { inputs: daysOf(9), starred: [] };

    expect((await saveChanges(grace.jar, id, changes)).status).toBe(403);
    expect((await saveChanges(ANONYMOUS, id, changes)).status).toBe(401);
    expect((await saveChanges(ada.jar, id, changes, { origin: "" })).status).toBe(403);
    expect((await saveChanges(ada.jar, "AAAAAAAAAAAAAAAAAAAAAA", changes)).status).toBe(404);
    expect(await planHeading(ANONYMOUS, id)).toBe("5-day trip on the South Downs Way");
  });

  it("refuses changes that don't make a plan of the route", async () => {
    const ada = await signIn({ email: "ada.malformed@example.com" });
    const id = await savePlanAs(ada);
    const beyondTheEnd = { direction: "forward" as const, fromKm: 0, toKm: 500 };

    expect((await saveChanges(ada.jar, id, { inputs: { ...stretch, days: [] }, starred: [] })).status).toBe(400);
    expect((await saveChanges(ada.jar, id, { inputs: daysOf(3) })).status).toBe(400);
    expect(
      (await saveChanges(ada.jar, id, { inputs: { ...beyondTheEnd, days: evenDays(beyondTheEnd, 3) }, starred: [] }))
        .status,
    ).toBe(400);
    expect(await planHeading(ANONYMOUS, id)).toBe("5-day trip on the South Downs Way");
  });

  it("refuses changes made to an earlier save, so changes made elsewhere meanwhile aren't overwritten", async () => {
    const ada = await signIn({ email: "ada.two.devices@example.com" });
    const id = await savePlanAs(ada);
    const openedAt = await latestSave(id);
    expect((await saveChanges(ada.jar, id, { inputs: daysOf(6), starred: [] }, { basedOn: openedAt })).status).toBe(
      200,
    );

    const fromAnOlderEditor = await saveChanges(ada.jar, id, { inputs: daysOf(9), starred: [] }, { basedOn: openedAt });

    expect(fromAnOlderEditor.status).toBe(409);
    expect(await planHeading(ANONYMOUS, id)).toBe("6-day trip on the South Downs Way");
  });

  it("shows everyone the latest save, even from the edge cache", async () => {
    const ada = await signIn({ email: "ada.caching@example.com" });
    const id = await savePlanAs(ada);

    await withSettings({ PAGE_CACHE: "on" }, async () => {
      await (await fetchAs(ANONYMOUS, `/plans/${id}`)).text();
      expect((await fetchAs(ANONYMOUS, `/plans/${id}`)).headers.get("X-Page-Cache")).toBe("hit");

      await saveChanges(ada.jar, id, { inputs: daysOf(6), starred: [] });
      const afterTheChange = await fetchAs(ANONYMOUS, `/plans/${id}`);

      expect(afterTheChange.headers.get("X-Page-Cache")).not.toBe("hit");
      expect(await textOf(await afterTheChange.text(), "h2")).toBe("6-day trip on the South Downs Way");
      expect((await fetchAs(ANONYMOUS, `/plans/${id}`)).headers.get("X-Page-Cache")).toBe("hit");
    });
  });

  it("allows a minute's steady editing, but not a flood of saves", async () => {
    const ada = await signIn({ email: "ada.flooding@example.com" });
    const id = await savePlanAs(ada);
    const statuses: number[] = [];
    for (let save = 0; save < 61; save++) {
      // oxlint-disable-next-line no-await-in-loop -- the limit is about saves one after another
      statuses.push((await saveChanges(ada.jar, id, { inputs: daysOf(5 + (save % 3)), starred: [] })).status);
    }

    expect(statuses.slice(0, 60).every((status) => status === 200)).toBe(true);
    expect(statuses[60]).toBe(429);
  });
});

describe("the plan's editor", () => {
  it("opens for the plan's owner from the plan's page, and is never kept by browsers", async () => {
    const ada = await signIn({ email: "ada.opening@example.com" });
    const id = await savePlanAs(ada);

    const page = await (await fetchAs(ada.jar, `/plans/${id}`)).text();
    const editor = await fetchAs(ada.jar, `/plans/${id}/edit`);

    expect(page).toContain(`href="/plans/${id}/edit"`);
    expect(editor.status).toBe(200);
    expect(editor.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("shows anyone else the plan's page instead, and asks someone signed out to sign in", async () => {
    const ada = await signIn({ email: "ada.lending@example.com" });
    const grace = await signIn({ email: "grace.borrowing@example.com" });
    const id = await savePlanAs(ada);

    const forGrace = await fetchAs(grace.jar, `/plans/${id}/edit`);
    const signedOut = await fetchAs(ANONYMOUS, `/plans/${id}/edit`);

    expect(forGrace.status).toBe(302);
    expect(forGrace.headers.get("Location")).toBe(`/plans/${id}`);
    expect(await (await fetchAs(grace.jar, `/plans/${id}`)).text()).not.toContain(`href="/plans/${id}/edit"`);
    expect(signedOut.headers.get("Location")).toBe(
      `/auth/sign-in?return_to=${encodeURIComponent(`/plans/${id}/edit`)}`,
    );
  });

  it("is for nobody where signing in is off", async () => {
    const ada = await signIn({ email: "ada.offline@example.com" });
    const id = await savePlanAs(ada);

    await withSettings({ AUTH_ISSUER: "" }, async () => {
      expect((await fetchAs(ANONYMOUS, `/plans/${id}/edit`)).status).toBe(404);
    });
  });
});

describe("saving a copy of someone else's plan", () => {
  it("opens the copy, at a link of its own, for editing", async () => {
    const ada = await signIn({ email: "ada.original@example.com" });
    const grace = await signIn({ email: "grace.copying.to.edit@example.com" });
    const id = await savePlanAs(ada);

    const response = await fetchAs(grace.jar, `/plans/${id}`, {
      method: "POST",
      headers: { Origin: SITE },
      body: new URLSearchParams({ intent: "save-copy" }),
    });
    const copyEditor = response.headers.get("Location")!;
    const copyId = copyEditor.match(/^\/plans\/([\w-]{22})\/edit$/)![1];

    expect(copyId).not.toBe(id);
    expect((await fetchAs(grace.jar, copyEditor)).status).toBe(200);
    expect((await saveChanges(grace.jar, copyId, { inputs: daysOf(4), starred: [] })).status).toBe(200);
    expect(await planHeading(ANONYMOUS, id)).toBe("5-day trip on the South Downs Way");
    expect(await planHeading(ANONYMOUS, copyId)).toBe("4-day trip on the South Downs Way");
  });
});
