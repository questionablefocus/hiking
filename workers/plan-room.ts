import { DurableObject } from "cloudflare:workers";

import { type PlanEdit, ROOM_CLOSE, type RoomMessage, withEdit } from "../app/lib/live-plan";
import { displayName, type PlanPerson } from "../app/lib/plan-people";
import {
  InvalidPlan,
  isWithinPlanSize,
  MOST_STARRED,
  parseStarredPlace,
  parseTripInputs,
  ROUTE_LENGTH_SLACK_KM,
} from "../app/lib/saved-plan";
import { editorsOf, findPlanForRoom, type RoomPlan, savePlanFromRoom } from "../app/lib/saved-plans.server";

/**
 * A shared plan's room (PLAN A10d): one Durable Object per plan being edited together, named by the plan's ID. Its
 * editors connect by WebSocket (`/plans/:id/live`, `live-plans.ts`, which checks who they are first). Each edit goes
 * to everyone else at once, and who's here is told as people come and go. D1 stays the plan's record: the room saves
 * the plan there a few seconds after the last edit (one row written, at most one a second), at once when asked or when
 * the last editor leaves, and holds it in memory only while it's awake.
 *
 * It stays on the free plan by hibernating whenever it's quiet: it keeps no timers but the save's, keeps nothing in
 * its own storage, and answers the editors' keep-alive pings without waking (`setWebSocketAutoResponse`).
 */

/** Who's connecting, set by the Worker once it has checked: the room is reachable only through its binding. */
export const PLAN_PERSON_HEADER = "X-Plan-Person";
/** Edits in quick succession are saved together, this long after the last. */
const SAVE_DELAY_MS = 3000;
/** However often editors ask, the plan is written at most this often. */
const MIN_SAVE_INTERVAL_MS = 1000;
/** A save that fails is tried again after this long, doubling each time up to the longest, this many times. */
const FIRST_RETRY_DELAY_MS = 3000;
const LONGEST_RETRY_DELAY_MS = 60_000;
const MOST_SAVE_ATTEMPTS = 5;
/** No editor sends anything near this: a trip of 400 days is about 10 KB, a starred place under 1 KB. */
const MOST_MESSAGE_BYTES = 64 * 1024;
/** Each editor may send a burst of this many messages, then this many a second: dragging a day sends about 7. */
const MESSAGE_BURST = 40;
const MESSAGES_PER_SECOND = 10;

interface Connection {
  person: PlanPerson;
  planId: string;
}

/** Picks out connections that are closing, so the people left aren't told about them. */
type IsGoing = (socket: WebSocket, connection: Connection) => boolean;

interface OpenPlan extends RoomPlan {
  id: string;
}

/** The plan couldn't be read (D1 busy): the editor is told to try again. */
const UNAVAILABLE = "unavailable";

/** Checks an editor's message as an edit to the plan, as saving would: a valid trip within the route, a valid place. */
function checkedEdit(message: unknown, plan: OpenPlan): PlanEdit {
  if (typeof message !== "object" || message === null) throw new InvalidPlan("That isn't a change to a plan");
  const edit = message as Record<string, unknown>;
  switch (edit.type) {
    case "inputs": {
      const inputs = parseTripInputs(edit.inputs);
      if (inputs.toKm > plan.routeLengthKm + ROUTE_LENGTH_SLACK_KM) {
        throw new InvalidPlan("That plan goes beyond the end of the route");
      }
      return { type: "inputs", inputs };
    }
    case "star": {
      if (plan.content.starred.length >= MOST_STARRED) throw new InvalidPlan("This plan has as many places as it can");
      const place = parseStarredPlace(edit.place, "starred place");
      if (!isWithinPlanSize(withEdit(plan.content, { type: "star", place }))) {
        throw new InvalidPlan("This plan is as big as a plan can be");
      }
      return { type: "star", place };
    }
    case "unstar":
      if (typeof edit.placeId !== "string" || edit.placeId.length > 64) throw new InvalidPlan("No such place");
      return { type: "unstar", placeId: edit.placeId };
    default:
      throw new InvalidPlan("That isn't a change to a plan");
  }
}

function isSaveNow(message: unknown): boolean {
  return typeof message === "object" && message !== null && (message as { type?: unknown }).type === "save-now";
}

export class PlanRoom extends DurableObject<Env> {
  /** The plan, while the room is awake; read again from D1 after it wakes (it saved before it slept). */
  private plan: OpenPlan | null = null;
  /** Names this stretch awake: edit numbers start again from 1 after the room wakes. */
  private readonly run = crypto.randomUUID();
  /** Edits taken in this run, numbered, and those not saved yet (to apply again if D1 changed under them). */
  private editCount = 0;
  private unsavedEdits: { seq: number; edit: PlanEdit }[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Saves happen one at a time: two at once would each be based on the same save, and the second be refused. */
  private saving: Promise<void> = Promise.resolve();
  private lastSavedAt = 0;
  private failedSaves = 0;
  /** Each editor's allowance of messages (token buckets), while the room is awake. */
  private readonly allowances = new WeakMap<WebSocket, { tokens: number; at: number }>();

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
    if (plan === UNAVAILABLE) return new Response(null, { status: 503 });
    if (!plan) return new Response(null, { status: 404 });

    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [person.accountId]);
    server.serializeAttachment({ person, planId } satisfies Connection);
    this.send(server, this.welcomeFor(person.accountId));
    this.tellEveryoneWhoIsHere(undefined, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (!this.isWithinAllowance(socket)) {
      socket.close(ROOM_CLOSE.tooFast, "Too many changes at once");
      return;
    }
    const { planId } = socket.deserializeAttachment() as Connection;
    if (typeof message !== "string" || message.length > MOST_MESSAGE_BYTES) {
      this.send(socket, { type: "refused", message: "That change is too big" });
      return;
    }
    const plan = await this.openPlan(planId);
    if (plan === UNAVAILABLE) {
      this.send(socket, { type: "refused", message: "Couldn't open the plan just now. Try again in a moment." });
      return;
    }
    if (!plan) {
      socket.close(ROOM_CLOSE.deleted, "The plan was deleted");
      return;
    }
    let edit: PlanEdit;
    try {
      const received: unknown = JSON.parse(message);
      if (isSaveNow(received)) {
        await this.save();
        return;
      }
      edit = checkedEdit(received, plan);
    } catch (problem) {
      if (!(problem instanceof InvalidPlan || problem instanceof SyntaxError)) throw problem;
      this.send(socket, { type: "refused", message: problem.message });
      return;
    }
    this.take(plan, edit);
    this.send(socket, { type: "ack", seq: this.editCount, run: this.run });
    this.broadcast({ type: "edit", edit }, socket);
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
    this.unsavedEdits = [];
    for (const socket of this.ctx.getWebSockets()) socket.close(ROOM_CLOSE.deleted, "The plan was deleted");
  }

  private take(plan: OpenPlan, edit: PlanEdit): void {
    plan.content = withEdit(plan.content, edit);
    this.editCount += 1;
    this.unsavedEdits.push({ seq: this.editCount, edit });
    this.failedSaves = 0;
    this.saveIn(SAVE_DELAY_MS);
  }

  /** A message within the editor's allowance: a burst, then a steady few a second. */
  private isWithinAllowance(socket: WebSocket): boolean {
    const now = Date.now();
    const allowance = this.allowances.get(socket) ?? { tokens: MESSAGE_BURST, at: now };
    allowance.tokens = Math.min(MESSAGE_BURST, allowance.tokens + ((now - allowance.at) / 1000) * MESSAGES_PER_SECOND);
    allowance.at = now;
    this.allowances.set(socket, allowance);
    if (allowance.tokens < 1) return false;
    allowance.tokens -= 1;
    return true;
  }

  /** Someone's editor closed: the others are told, and if no one is left, the plan is saved. */
  private async left(leaving: WebSocket): Promise<void> {
    const isGoing: IsGoing = (socket) => socket === leaving;
    if (this.connections(isGoing).length === 0) await this.save();
    else this.tellEveryoneWhoIsHere(isGoing);
  }

  /**
   * The plan as D1 has it, with its route's length to check edits against; null if it's gone, or UNAVAILABLE if it
   * couldn't be read. One read, during which nothing else reaches the room, so two messages arriving as it wakes
   * can't each read it and lose an edit.
   */
  private async openPlan(planId: string): Promise<OpenPlan | null | typeof UNAVAILABLE> {
    if (this.plan?.id === planId) return this.plan;
    return this.ctx.blockConcurrencyWhile(async () => {
      if (this.plan?.id === planId) return this.plan;
      try {
        const found = await findPlanForRoom(planId);
        this.plan = found && { id: planId, ...found };
        return this.plan;
      } catch (error) {
        // Caught here: an error thrown from blockConcurrencyWhile resets the whole room.
        console.warn("Couldn't read a plan for its room", error);
        return UNAVAILABLE;
      }
    });
  }

  private saveIn(delayMs: number): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.save(), delayMs);
  }

  /** Saves the plan to D1 (`saveOnce`), after any save under way; a save that fails is tried again, a few times. */
  private save(): Promise<void> {
    this.saving = this.saving.then(() =>
      this.saveOnce().catch((error: unknown) => {
        console.warn("Couldn't save a plan from its room", error);
        this.failedSaves += 1;
        if (this.failedSaves < MOST_SAVE_ATTEMPTS) {
          this.saveIn(Math.min(FIRST_RETRY_DELAY_MS * 2 ** (this.failedSaves - 1), LONGEST_RETRY_DELAY_MS));
          return;
        }
        // Editors keep their unsaved edits and send them again if the room restarts; the next edit tries again.
        this.broadcast({
          type: "save-failed",
          message: "Couldn't save the plan just now. Your changes aren't saved yet.",
        });
      }),
    );
    return this.saving;
  }

  /**
   * Saves the plan to D1, if there's anything to save, and tells everyone what's saved. Anyone no longer on the plan
   * is disconnected first (one read). If the plan was saved some other way since, the room's unsaved edits are applied
   * again on top of the plan as D1 has it, and everyone is sent the result. If it was deleted, the room closes.
   */
  private async saveOnce(): Promise<void> {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    const plan = this.plan;
    if (!plan) return;
    if (this.unsavedEdits.length === 0) {
      this.broadcast({ type: "saved", updatedAt: plan.savedAt, upTo: this.editCount, run: this.run });
      return;
    }
    const wait = this.lastSavedAt + MIN_SAVE_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    await this.disconnectAnyoneNotOnThePlan(plan.id);

    const upTo = this.editCount;
    const updatedAt = await savePlanFromRoom(plan.id, plan.content, plan.savedAt);
    this.lastSavedAt = Date.now();
    if (updatedAt) {
      plan.savedAt = updatedAt;
      this.unsavedEdits = this.unsavedEdits.filter(({ seq }) => seq > upTo);
      this.failedSaves = 0;
      this.broadcast({ type: "saved", updatedAt, upTo, run: this.run });
      return;
    }
    await this.catchUpWithD1(plan.id);
  }

  /** The plan was changed in D1 by something other than the room: the room's edits go on top of it, or it's gone. */
  private async catchUpWithD1(planId: string): Promise<void> {
    const latest = await findPlanForRoom(planId);
    if (!latest) {
      await this.closeRoom();
      return;
    }
    const content = this.unsavedEdits.reduce((current, { edit }) => withEdit(current, edit), latest.content);
    this.plan = { id: planId, ...latest, content };
    for (const [socket, { person }] of this.connections()) this.send(socket, this.welcomeFor(person.accountId));
    this.saveIn(0);
  }

  private async disconnectAnyoneNotOnThePlan(planId: string): Promise<void> {
    const editors = await editorsOf(planId);
    for (const [socket, { person }] of this.connections()) {
      if (!editors.has(person.accountId)) socket.close(ROOM_CLOSE.removed, "No longer on the plan");
    }
  }

  private welcomeFor(accountId: string): RoomMessage {
    return {
      type: "welcome",
      content: this.plan!.content,
      people: this.peopleHere(accountId),
      run: this.run,
      upTo: this.editCount,
    };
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

  /** Tells everyone (but someone who's just joined, whose welcome said who's here) who else is here now. */
  private tellEveryoneWhoIsHere(isGoing?: IsGoing, joiner?: WebSocket): void {
    for (const [socket, { person }] of this.connections(isGoing)) {
      if (socket !== joiner) this.send(socket, { type: "people", people: this.peopleHere(person.accountId, isGoing) });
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
