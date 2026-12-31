import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { type EditorMessage, editsBetween, type PlanEdit, ROOM_CLOSE, type RoomMessage, withEdit } from "./live-plan";
import type { PlanContent } from "./saved-plan";
import { useLeaveGuard } from "./use-leave-guard";
import type { TripPlanState } from "./use-trip-plan";

/** A trip being dragged changes many times a second; it's shared at most this often, and always as it ends up. */
const INPUTS_SEND_INTERVAL_MS = 150;
/** Keeps the connection open through quiet spells. The room answers without waking (no cost on the free plan). */
const PING_INTERVAL_MS = 30_000;
const FIRST_RECONNECT_DELAY_MS = 1000;
const LONGEST_RECONNECT_DELAY_MS = 30_000;
/** How long "save now" waits for the room to say this editor's changes are saved. */
const SAVE_NOW_TIMEOUT_MS = 5000;

export type LiveStatus =
  | { state: "connecting" }
  /** Connected: `people` are the others here now, by name; `problem` says if saving isn't working just now. */
  | { state: "live"; people: string[]; problem: string | null }
  | { state: "reconnecting" }
  /** The connection is over for good: the person was taken off the plan, signed out, or it was deleted. */
  | { state: "ended"; message: string };

/** Why the room (or the Worker) ended the connection for good, if it did. */
const ENDINGS: Partial<Record<number, string>> = {
  [ROOM_CLOSE.removed]: "You're no longer on this plan, so your changes aren't shared.",
  [ROOM_CLOSE.deleted]: "This plan was deleted.",
  [ROOM_CLOSE.notAllowed]: "You can't edit this plan just now (you may have been signed out). Reload the page.",
};

/**
 * The browser's side of a plan's room (PLAN A10d, `live-plan.ts`). It sends each change as it's made and takes in
 * everyone else's as they arrive, and keeps the connection up, reconnecting if it drops. It holds on to its own
 * changes until the room says they're saved: changes made while connecting or disconnected are sent once it's back,
 * and changes the room took in but lost (it restarted before saving them) are sent again.
 */
class LiveConnection {
  private socket: WebSocket | null = null;
  /** The plan as the room has it, as far as this editor knows: everything received, and everything this editor sent. */
  private shared: PlanContent;
  private isWelcomed = false;
  /** The room's run this editor's edit numbers are from. */
  private run: string | null = null;
  /** This editor's changes: not sent yet, sent but not taken in, and taken in (numbered) but not saved. */
  private unsent: PlanEdit[] = [];
  private inFlight: PlanEdit[] = [];
  private unsaved: { seq: number; edit: PlanEdit }[] = [];
  private inputsTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectDelayMs = FIRST_RECONNECT_DELAY_MS;
  private waitingForSave: (() => void)[] = [];
  private isClosed = false;
  private people: string[] = [];

  constructor(
    private readonly planId: string,
    openedWith: PlanContent,
    private readonly plan: { current: TripPlanState },
    private readonly onStatus: (status: LiveStatus) => void,
  ) {
    this.shared = openedWith;
  }

  /** Whether any of this editor's changes aren't saved yet. */
  get hasUnsavedChanges(): boolean {
    return this.unsent.length + this.inFlight.length + this.unsaved.length > 0 || this.inputsTimer !== undefined;
  }

  /** Whether closing the page now would lose changes: ones the room hasn't taken in. (It saves what it has.) */
  get wouldLoseChangesOnUnload(): boolean {
    return this.unsent.length + this.inFlight.length > 0 || this.inputsTimer !== undefined;
  }

  open(): void {
    this.isClosed = false;
    this.connect();
  }

  close(): void {
    this.isClosed = true;
    clearTimeout(this.inputsTimer);
    this.inputsTimer = undefined;
    clearInterval(this.pingTimer);
    clearTimeout(this.reconnectTimer);
    this.socket?.close(1000, "Editor closed");
    this.socket = null;
    this.settleSaves();
  }

  /** The planner's state changed: shares what this editor changed (not what it took in from others). */
  noticeChanges(content: PlanContent): void {
    for (const edit of editsBetween(this.shared, content)) {
      if (edit.type === "inputs") this.sendInputsSoon();
      else this.share(edit);
    }
  }

  /** Asks the room to save this editor's changes now, and waits until it says they are (or gives up after a while). */
  async saveNow(): Promise<boolean> {
    this.flushInputs();
    if (!this.hasUnsavedChanges) return true;
    if (this.isWelcomed) this.send({ type: "save-now" });
    await new Promise<void>((resolve) => {
      this.waitingForSave.push(resolve);
      setTimeout(resolve, SAVE_NOW_TIMEOUT_MS);
    });
    return !this.hasUnsavedChanges;
  }

  private connect(): void {
    const url = new URL(`/plans/${this.planId}/live`, window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      if (typeof event.data === "string" && event.data !== "pong") this.receive(JSON.parse(event.data) as RoomMessage);
    });
    socket.addEventListener("close", (event) => this.closed(socket, event.code));
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send("ping"), PING_INTERVAL_MS);
  }

  private closed(socket: WebSocket, code: number): void {
    if (socket !== this.socket || this.isClosed) return;
    this.socket = null;
    this.isWelcomed = false;
    // Edits sent on that connection may not have arrived: they go again, after the next welcome.
    this.unsent = [...this.inFlight, ...this.unsent];
    this.inFlight = [];
    const ending = ENDINGS[code];
    if (ending) {
      clearInterval(this.pingTimer);
      this.settleSaves();
      this.onStatus({ state: "ended", message: ending });
      return;
    }
    this.onStatus({ state: "reconnecting" });
    this.reconnectTimer = setTimeout(() => this.connect(), this.reconnectDelayMs);
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, LONGEST_RECONNECT_DELAY_MS);
  }

  /** The room restarted (a new run) since it took in some of this editor's edits, without saving them: start over. */
  private reconnectIfRoomRestarted(run: string): boolean {
    if (run === this.run) return false;
    this.socket?.close(4000, "The room restarted");
    return true;
  }

  private receive(message: RoomMessage): void {
    switch (message.type) {
      case "welcome":
        this.welcomed(message);
        return;
      case "ack": {
        if (this.reconnectIfRoomRestarted(message.run)) return;
        const edit = this.inFlight.shift();
        if (edit) this.unsaved.push({ seq: message.seq, edit });
        return;
      }
      case "edit":
        this.shared = withEdit(this.shared, message.edit);
        this.plan.current.applyEdit(message.edit);
        return;
      case "people":
        this.people = message.people;
        if (this.isWelcomed) this.onStatus({ state: "live", people: this.people, problem: null });
        return;
      case "saved":
        if (this.reconnectIfRoomRestarted(message.run)) return;
        this.unsaved = this.unsaved.filter(({ seq }) => seq > message.upTo);
        this.onStatus({ state: "live", people: this.people, problem: null });
        if (!this.hasUnsavedChanges) this.settleSaves();
        return;
      case "save-failed":
        this.onStatus({ state: "live", people: this.people, problem: message.message });
        return;
      case "refused":
        console.warn("The plan's room didn't take a change:", message.message);
        return;
    }
  }

  /**
   * The room's plan, with this editor's changes it doesn't have on top: those it never got, and, if it restarted since,
   * those it took in but didn't save.
   */
  private welcomed(message: Extract<RoomMessage, { type: "welcome" }>): void {
    this.reconnectDelayMs = FIRST_RECONNECT_DELAY_MS;
    const lost = message.run === this.run ? [] : this.unsaved.map(({ edit }) => edit);
    if (message.run !== this.run) this.unsaved = [];
    const toSend = [...lost, ...this.unsent];
    this.unsent = [];
    this.run = message.run;
    this.shared = message.content;
    this.isWelcomed = true;
    this.people = message.people;
    this.plan.current.replaceContent(toSend.reduce(withEdit, message.content));
    for (const edit of toSend) this.share(edit);
    this.onStatus({ state: "live", people: this.people, problem: null });
  }

  private sendInputsSoon(): void {
    if (this.inputsTimer !== undefined) return;
    this.inputsTimer = setTimeout(() => this.flushInputs(), INPUTS_SEND_INTERVAL_MS);
  }

  private flushInputs(): void {
    clearTimeout(this.inputsTimer);
    this.inputsTimer = undefined;
    const { inputs } = this.plan.current;
    if (inputs !== this.shared.inputs) this.share({ type: "inputs", inputs });
  }

  private share(edit: PlanEdit): void {
    this.shared = withEdit(this.shared, edit);
    if (this.socket?.readyState === WebSocket.OPEN && this.isWelcomed) {
      this.inFlight.push(edit);
      this.send(edit);
    } else {
      this.unsent.push(edit);
    }
  }

  private send(message: EditorMessage): void {
    this.socket?.send(JSON.stringify(message));
  }

  private settleSaves(): void {
    const waiting = this.waitingForSave;
    this.waitingForSave = [];
    for (const resolve of waiting) resolve();
  }
}

export interface LivePlan {
  status: LiveStatus;
  /** Asks the room to save this editor's changes now, and waits until it has. True once they're saved. */
  saveNow: () => Promise<boolean>;
}

/**
 * Edits a shared plan live with everyone else on it (PLAN A10d): each change is shared as it's made, and theirs come
 * in as they make them. The room saves the plan to its link (D1). One editor per plan: give it a `key` of the plan's ID.
 */
export function useLivePlan(planId: string, plan: TripPlanState): LivePlan {
  const [status, setStatus] = useState<LiveStatus>({ state: "connecting" });
  const planRef = useRef(plan);
  useLayoutEffect(() => {
    planRef.current = plan;
  });
  const content = useMemo(() => ({ inputs: plan.inputs, starred: plan.starred }), [plan.inputs, plan.starred]);
  const [connection] = useState(() => new LiveConnection(planId, content, planRef, setStatus));

  useEffect(() => {
    connection.open();
    return () => connection.close();
  }, [connection]);
  useEffect(() => connection.noticeChanges(content), [connection, content]);
  useLeaveGuard({
    hasUnsavedChanges: () => connection.hasUnsavedChanges,
    saveNow: () => connection.saveNow(),
    wouldLoseChanges: () => connection.hasUnsavedChanges,
    wouldLoseChangesOnUnload: () => connection.wouldLoseChangesOnUnload,
  });

  return { status, saveNow: () => connection.saveNow() };
}
