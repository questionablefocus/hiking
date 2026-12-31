import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import type { RoomMessage } from "~/lib/live-plan";
import type { PlaceAlongRoute } from "~/lib/place-data";
import { evenDays, type StarredPlace, starredPlaceFrom, type TripInputs } from "~/lib/trip-plan";

import seedRoutes from "../fixtures/seed/routes/routes.json";
import { CookieJar, fetchAs, signIn, type SignedIn } from "./support/accounts";
import { textOf } from "./support/html";
import { SITE, withSettings } from "./support/site";

const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
const stretch = { direction: "forward" as const, fromKm: 0, toKm: southDownsWay.distance_m / 1000 };
const ANONYMOUS = new CookieJar();
let twoPubs: [StarredPlace, StarredPlace];

function daysOf(count: number): TripInputs {
  return { ...stretch, days: evenDays(stretch, count) };
}

beforeAll(async () => {
  const response = await exports.default.fetch(
    "https://hiking.test/api/routes/south-downs-way/places?radius=2000&categories=pub",
  );
  const { places } = await response.json<{ places: PlaceAlongRoute[] }>();
  const named = places.filter((place) => place.name);
  twoPubs = [starredPlaceFrom(named[0]), starredPlaceFrom(named[1])];
});

/** A different made-up address per save, so the rate limit on new plans never bites. */
let addressCount = 0;

async function savePlanAs({ jar }: SignedIn): Promise<string> {
  addressCount += 1;
  const response = await fetchAs(jar, "/api/plans", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": `198.51.100.${addressCount}`, Origin: SITE },
    body: JSON.stringify({ turnstileToken: null, routeId: southDownsWay.id, inputs: daysOf(5), starred: [] }),
  });
  return (await response.json<{ id: string }>()).id;
}

function postTo(jar: CookieJar, path: string, form: Record<string, string> = {}): Promise<Response> {
  return fetchAs(jar, path, { method: "POST", headers: { Origin: SITE }, body: new URLSearchParams(form) });
}

/** A shared plan: its owner (the fake sign-in's Test Person) and a friend who joined by its invite link. */
async function sharedPlan(friendEmail: string) {
  const owner = await signIn();
  const friend = await signIn({ email: friendEmail });
  const id = await savePlanAs(owner);
  await postTo(owner.jar, `/plans/${id}`, { intent: "invite-on" });
  const invitingPage = await (await fetchAs(owner.jar, `/plans/${id}`)).text();
  await postTo(friend.jar, invitingPage.match(new RegExp(`/plans/${id}/join/[\\w-]{22}`))![0]);
  return { owner, friend, id };
}

/** An editor's connection to its plan's room, as the browser makes it, with the messages the room sends it. */
interface Editor {
  socket: WebSocket;
  /** The next message of this type (waiting for it if need be), skipping others. */
  next: <T extends RoomMessage["type"]>(type: T) => Promise<Extract<RoomMessage, { type: T }>>;
  send: (message: object) => void;
  closed: Promise<number>;
}

function liveRequest(jar: CookieJar, id: string, origin = SITE): Promise<Response> {
  return fetchAs(jar, `/plans/${id}/live`, { headers: { Upgrade: "websocket", Origin: origin } });
}

async function connect(person: SignedIn | CookieJar, id: string): Promise<Editor> {
  const response = await liveRequest(person instanceof CookieJar ? person : person.jar, id);
  expect(response.status).toBe(101);
  const socket = response.webSocket!;
  const received: RoomMessage[] = [];
  const waiting: (() => void)[] = [];
  socket.addEventListener("message", (event) => {
    received.push(JSON.parse(event.data as string) as RoomMessage);
    for (const wake of waiting.splice(0)) wake();
  });
  const closed = new Promise<number>((resolve) => socket.addEventListener("close", (event) => resolve(event.code)));
  socket.accept();
  async function next<T extends RoomMessage["type"]>(type: T): Promise<Extract<RoomMessage, { type: T }>> {
    for (;;) {
      const index = received.findIndex((message) => message.type === type);
      if (index !== -1) return received.splice(index, 1)[0] as Extract<RoomMessage, { type: T }>;
      // oxlint-disable-next-line no-await-in-loop -- waiting for the next message to arrive
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
  }
  return { socket, next, send: (message) => socket.send(JSON.stringify(message)), closed };
}

async function planHeading(id: string): Promise<string> {
  return textOf(await (await fetchAs(ANONYMOUS, `/plans/${id}`)).text(), "h2");
}

describe("editing a shared plan live", () => {
  it("shows everyone on it each other's changes as they're made, and who's here", async () => {
    const { owner, friend, id } = await sharedPlan("friend.live@example.com");

    const ownersEditor = await connect(owner, id);
    expect((await ownersEditor.next("welcome")).people).toEqual([]);
    const friendsEditor = await connect(friend, id);
    expect((await friendsEditor.next("welcome")).people).toEqual(["Test Person"]);
    expect((await ownersEditor.next("people")).people).toEqual(["Someone"]);

    friendsEditor.send({ type: "inputs", inputs: daysOf(8) });

    expect((await ownersEditor.next("edit")).edit).toEqual({ type: "inputs", inputs: daysOf(8) });
    expect((await friendsEditor.next("ack")).seq).toBe(1);
    friendsEditor.send({ type: "save-now" });
    expect((await friendsEditor.next("saved")).upTo).toBe(1);
    expect(await planHeading(id)).toBe("8-day trip on the South Downs Way");

    friendsEditor.socket.close(1000);
    expect((await ownersEditor.next("people")).people).toEqual([]);
    ownersEditor.socket.close(1000);
  });

  it("keeps both people's starred places when they star at the same time", async () => {
    const { owner, friend, id } = await sharedPlan("friend.starring@example.com");
    const ownersEditor = await connect(owner, id);
    const friendsEditor = await connect(friend, id);
    await Promise.all([ownersEditor.next("welcome"), friendsEditor.next("welcome")]);

    ownersEditor.send({ type: "star", place: twoPubs[0] });
    friendsEditor.send({ type: "star", place: twoPubs[1] });

    expect((await friendsEditor.next("edit")).edit).toEqual({ type: "star", place: twoPubs[0] });
    expect((await ownersEditor.next("edit")).edit).toEqual({ type: "star", place: twoPubs[1] });
    ownersEditor.send({ type: "save-now" });
    await ownersEditor.next("saved");
    const page = await textOf(await (await fetchAs(ANONYMOUS, `/plans/${id}`)).text(), "body");
    expect(page).toContain(twoPubs[0].name);
    expect(page).toContain(twoPubs[1].name);
    ownersEditor.socket.close(1000);
    friendsEditor.socket.close(1000);
  });

  it("refuses a change that isn't a plan of the route, and passes nothing on", async () => {
    const { owner, friend, id } = await sharedPlan("friend.refused@example.com");
    const ownersEditor = await connect(owner, id);
    const friendsEditor = await connect(friend, id);
    await Promise.all([ownersEditor.next("welcome"), friendsEditor.next("welcome")]);
    const beyondTheEnd = { direction: "forward" as const, fromKm: 0, toKm: 500 };

    friendsEditor.send({ type: "inputs", inputs: { ...beyondTheEnd, days: evenDays(beyondTheEnd, 3) } });
    friendsEditor.send({ type: "inputs", inputs: { ...stretch, days: [] } });

    expect((await friendsEditor.next("refused")).message).toBe("That plan goes beyond the end of the route");
    await friendsEditor.next("refused");
    friendsEditor.send({ type: "save-now" });
    await friendsEditor.next("saved");
    expect(await planHeading(id)).toBe("5-day trip on the South Downs Way");
    ownersEditor.socket.close(1000);
    friendsEditor.socket.close(1000);
  });

  it("saves the plan once the last person leaves", async () => {
    const { friend, id } = await sharedPlan("friend.leaving.room@example.com");
    const friendsEditor = await connect(friend, id);
    await friendsEditor.next("welcome");

    friendsEditor.send({ type: "inputs", inputs: daysOf(6) });
    friendsEditor.socket.close(1000);

    await expect.poll(() => planHeading(id)).toBe("6-day trip on the South Downs Way");
  });

  it("disconnects someone the owner takes off the plan", async () => {
    const { owner, friend, id } = await sharedPlan("friend.disconnected@example.com");
    const friendsEditor = await connect(friend, id);
    await friendsEditor.next("welcome");
    const ownersPage = await (await fetchAs(owner.jar, `/plans/${id}`)).text();

    await postTo(owner.jar, `/plans/${id}`, {
      intent: "remove",
      person: ownersPage.match(/name="person" value="(\d+)"/)![1],
      joined: ownersPage.match(/name="joined" value="([^"]+)"/)![1],
    });

    expect(await friendsEditor.closed).toBe(4001);
  });
});

describe("connecting to a plan's room", () => {
  it("is only for the people on the plan, signed in, from hiking's own pages", async () => {
    const { friend, id } = await sharedPlan("friend.checked@example.com");
    const stranger = await signIn({ email: "stranger.at.the.door@example.com" });

    // Refused as a connection that closes at once, saying why, so the editor stops trying.
    expect(await (await connect(stranger, id)).closed).toBe(4003);
    expect(await (await connect(new CookieJar(), id)).closed).toBe(4003);
    expect((await liveRequest(friend.jar, id, "https://elsewhere.example")).status).toBe(403);
    expect((await fetchAs(friend.jar, `/plans/${id}/live`)).status).toBe(426);
    await withSettings({ AUTH_ISSUER: "" }, async () => {
      expect((await liveRequest(friend.jar, id)).status).toBe(404);
    });
  });

  it("closes the connection of an editor sending changes faster than anyone could make them", async () => {
    const { friend, id } = await sharedPlan("friend.flooding.room@example.com");
    const friendsEditor = await connect(friend, id);
    await friendsEditor.next("welcome");

    for (let message = 0; message < 60; message++) friendsEditor.send({ type: "unstar", placeId: "osm:node:1" });

    expect(await friendsEditor.closed).toBe(4008);
  });
});

describe("a shared plan's editor that isn't live", () => {
  it("can't save over the room's edits: it's told the plan is edited together now", async () => {
    const { owner, friend, id } = await sharedPlan("friend.joined.meanwhile@example.com");
    const basedOn = (await env.CORE_DB.prepare("SELECT updated_at FROM plans WHERE id = ?").bind(id).first<{
      updated_at: string;
    }>())!.updated_at;

    const response = await fetchAs(owner.jar, `/api/plans/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: SITE },
      body: JSON.stringify({ inputs: daysOf(9), starred: [], basedOn }),
    });

    expect(response.status).toBe(409);
    expect((await response.json<{ error: string }>()).error).toMatch(/edited together now/);
    expect(friend).toBeDefined();
  });
});
