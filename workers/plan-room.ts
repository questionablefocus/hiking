import { DurableObject } from "cloudflare:workers";

import { type EditorMessage, type PlanEdit, ROOM_CLOSE, type RoomMessage, withEdit } from "../app/lib/live-plan";
import { displayName, type PlanPerson } from "../app/lib/plan-people";
import {
  InvalidPlan,
  MOST_STARRED,
  type PlanContent,
  PLAN_VERSION,
  parseStarredPlace,
  parseTripInputs,
  ROUTE_LENGTH_SLACK_KM,
  type SavedPlan,
} from "../app/lib/saved-plan";

/**
 * A shared plan's room (PLAN A10d): one Durable Object per plan being edited together, named by the plan's ID. Its
 * editors connect by WebSocket (`/plans/:id/live`, `live-plans.ts`, which checks who they are first). Each edit goes
 * to everyone else at once, and who's here is told as people come and go. D1 stays the plan's record: the room saves
 * the plan there a few seconds after the last edit (one row written), at once when asked or when the last editor
 * leaves, and holds it in memory only while it's awake.
 *
 * It stays on the free plan by hibernating whenever it's quiet: it keeps no timers but the save's, keeps nothing in
 * its own storage, and answers the editors' keep-alive pings without waking (`setWebSocketAutoResponse`).
 */

/** Who's connecting, set by the Worker once it has checked: the room is reachable only through its binding. */
export const PLAN_PERSON_HEADER = "X-Plan-Person";
/** Edits in quick succession are saved together, this long after the last. */
const SAVE_DELAY_MS = 3000;
/** No editor sends anything near this: a trip of 400 days is about 10 KB, a starred place under 1 KB. */
const MOST_MESSAGE_BYTES = 64 * 1024;

interface Connection {
  person: PlanPerson;
  planId: string;
}

/** Picks out connections that are closing, so the people left aren't told about them. */
type IsGoing = (socket: WebSocket, connection: Connection) => boolean;

interface OpenPlan {
  id: string;
  content: PlanContent;
  routeLengthKm: number;
  /** The save of the plan the room's content is based on (`plans.updated_at`). */
  savedAt: string;
}

/** Checks an editor's edit against the plan, as saving would: a valid trip within the route, a valid place. */
function checkedEdit(message: EditorMessage, plan: OpenPlan): PlanEdit {
  switch (message.type) {
    case "inputs": {
      const inputs = parseTripInputs(message.inputs);
      if (inputs.toKm > plan.routeLengthKm + ROUTE_LENGTH_SLACK_KM) {
        throw new InvalidPlan("That plan goes beyond the end of the route");
      }
      return { type: "inputs", inputs };
    }
    case "star":
      if (plan.content.starred.length >= MOST_STARRED) throw new InvalidPlan("This plan has as many places as it can");
      return { type: "star", place: parseStarredPlace(message.place, "starred place") };
    case "unstar":
      if (typeof message.placeId !== "string" || message.placeId.length > 64) throw new InvalidPlan("No such place");
      return { type: "unstar", placeId: message.placeId };
    default:
      throw new InvalidPlan("That isn't a change to a plan");
  }
}

export class PlanRoom extends DurableObject<Env> {
  /** The plan, while the room is awake; read again from D1 after it wakes (it saved before it slept). */
  private plan: OpenPlan | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Saves happen one at a time: two at once would each be based on the same save, and the second be refused. */
  private saving: Promise<void> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** An editor joining: they're told the plan as it is and who else is here, and everyone else that they've come. */
  override async fetch(request: Request): Promise<Response> {
    const person = JSON.parse(request.headers.get(PLAN_PERSON_HEADER) ?? "null") as PlanPerson | null;
    const planId = new URL(request.url).pathname.split("/")[2];
    if (!person || request.headers.get("Upgrade") !== "websocket") return new Response(null, { status: 400 });
    const plan = await this.openPlan(planId);
    if (!plan) return new Response(null, { status: 404 });

    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [person.accountId]);
    server.serializeAttachment({ person, planId } satisfies Connection);
    this.send(server, { type: "welcome", content: plan.content, people: this.peopleHere(person.accountId) });
    this.tellEveryoneWhoIsHere(undefined, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const { person, planId } = socket.deserializeAttachment() as Connection;
    if (typeof message !== "string" || message.length > MOST_MESSAGE_BYTES) {
      this.send(socket, { type: "refused", message: "That change is too big" });
      return;
    }
    const plan = await this.openPlan(planId);
    if (!plan) {
      socket.close(ROOM_CLOSE.deleted, "The plan was deleted");
      return;
    }
    let edit: PlanEdit;
    try {
      const received = JSON.parse(message) as EditorMessage;
      if (received.type === "save-now") {
        await this.save();
        return;
      }
      edit = checkedEdit(received, plan);
    } catch (problem) {
      if (!(problem instanceof InvalidPlan || problem instanceof SyntaxError)) throw problem;
      this.send(socket, { type: "refused", message: problem.message });
      return;
    }
    plan.content = withEdit(plan.content, edit);
    this.broadcast({ type: "edit", edit, by: displayName(person.name) }, socket);
    this.saveSoon();
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    await this.left(socket);
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    await this.left(socket);
  }

  /** Someone was taken off the plan (or left it): their editors close, and the others are told. */
  async removePerson(accountId: string): Promise<void> {
    for (const socket of this.ctx.getWebSockets(accountId)) socket.close(ROOM_CLOSE.removed, "Removed from the plan");
    this.tellEveryoneWhoIsHere((_socket, { person }) => person.accountId === accountId);
  }

  /** The plan was deleted: everyone's editor closes, and nothing more is saved. */
  async closeRoom(): Promise<void> {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.plan = null;
    for (const socket of this.ctx.getWebSockets()) socket.close(ROOM_CLOSE.deleted, "The plan was deleted");
  }

  /** Someone's editor closed: the others are told, and if no one is left, the plan is saved. */
  private async left(leaving: WebSocket): Promise<void> {
    const isGoing: IsGoing = (socket) => socket === leaving;
    if (this.connections(isGoing).length === 0) await this.save();
    else this.tellEveryoneWhoIsHere(isGoing);
  }

  /**
   * The plan as D1 has it, with its route's length to check edits against; null if it's gone. One read, during which
   * nothing else reaches the room, so two messages arriving as it wakes can't each read it and lose an edit.
   */
  private async openPlan(planId: string): Promise<OpenPlan | null> {
    if (this.plan?.id === planId) return this.plan;
    return this.ctx.blockConcurrencyWhile(() => this.readPlan(planId));
  }

  private async readPlan(planId: string): Promise<OpenPlan | null> {
    if (this.plan?.id === planId) return this.plan;
    const row = await this.env.CORE_DB.prepare(
      `SELECT plans.plan, plans.updated_at, routes.distance_m
       FROM plans JOIN routes ON routes.id = plans.route_id WHERE plans.id = ? AND plans.version = ?`,
    )
      .bind(planId, PLAN_VERSION)
      .first<{ plan: string; updated_at: string; distance_m: number }>();
    if (!row) return null;
    const { inputs, starred } = JSON.parse(row.plan) as SavedPlan;
    this.plan = {
      id: planId,
      content: { inputs, starred },
      routeLengthKm: row.distance_m / 1000,
      savedAt: row.updated_at,
    };
    return this.plan;
  }

  private saveSoon(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.save(), SAVE_DELAY_MS);
  }

  /** Saves the plan to D1 (`saveOnce`), after any save under way. */
  private save(): Promise<void> {
    this.saving = this.saving.then(() =>
      this.saveOnce().catch((error: unknown) => {
        // D1 didn't take it (busy, or over a limit): kept, and tried again shortly.
        console.warn("Couldn't save a plan from its room", error);
        this.saveSoon();
      }),
    );
    return this.saving;
  }

  /**
   * Saves the plan to D1, if there's anything to save, and tells everyone it's saved. If the plan was saved some other
   * way since (an editor that isn't in the room), D1 wins: everyone is sent the plan as it is there. If it was
   * deleted, the room closes.
   */
  private async saveOnce(): Promise<void> {
    const plan = this.plan;
    const hadUnsavedEdits = this.saveTimer !== undefined;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (!plan || !hadUnsavedEdits) {
      if (plan) this.broadcast({ type: "saved", updatedAt: plan.savedAt });
      return;
    }
    const now = new Date().toISOString();
    const { meta } = await this.env.CORE_DB.prepare(
      `UPDATE plans
       SET plan = json_set(plan, '$.inputs', json(?), '$.starred', json(?), '$.updatedAt', ?), updated_at = ?
       WHERE id = ? AND version = ? AND updated_at = ?`,
    )
      .bind(
        JSON.stringify(plan.content.inputs),
        JSON.stringify(plan.content.starred),
        now,
        now,
        plan.id,
        PLAN_VERSION,
        plan.savedAt,
      )
      .run();
    if (meta.changes === 1) {
      plan.savedAt = now;
      this.broadcast({ type: "saved", updatedAt: now });
      return;
    }
    this.plan = null;
    const latest = await this.openPlan(plan.id);
    if (!latest) {
      await this.closeRoom();
      return;
    }
    for (const [socket, { person }] of this.connections()) {
      this.send(socket, { type: "welcome", content: latest.content, people: this.peopleHere(person.accountId) });
    }
  }

  /** Everyone connected, with who they are, but for connections that are going (`isGoing`). */
  private connections(isGoing: IsGoing = () => false): [WebSocket, Connection][] {
    return this.ctx
      .getWebSockets()
      .map((socket): [WebSocket, Connection] => [socket, socket.deserializeAttachment() as Connection])
      .filter(([socket, connection]) => !isGoing(socket, connection));
  }

  /** The names of the people here but `accountId` (the one being told), each once however many tabs they have. */
  private peopleHere(accountId: string, isGoing?: IsGoing): string[] {
    const people = new Map<string, string>();
    for (const [, { person }] of this.connections(isGoing)) {
      if (person.accountId !== accountId) people.set(person.accountId, displayName(person.name));
    }
    return [...people.values()].toSorted();
  }

  /** Tells everyone (but `except`, who already knows) who else is here now. */
  private tellEveryoneWhoIsHere(isGoing?: IsGoing, except?: WebSocket): void {
    for (const [socket, { person }] of this.connections(isGoing)) {
      if (socket !== except) this.send(socket, { type: "people", people: this.peopleHere(person.accountId, isGoing) });
    }
  }

  private broadcast(message: RoomMessage, except?: WebSocket): void {
    for (const socket of this.ctx.getWebSockets()) if (socket !== except) this.send(socket, message);
  }

  private send(socket: WebSocket, message: RoomMessage): void {
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // Closing already: it's told nothing more.
    }
  }
}
