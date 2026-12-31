import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "react-router";

import { type EditorMessage, editsBetween, type PlanEdit, ROOM_CLOSE, type RoomMessage, withEdit } from "./live-plan";
import type { PlanContent } from "./saved-plan";
import type { TripPlanState } from "./use-trip-plan";

/** A trip being dragged changes many times a second; it's shared at most this often, and always as it ends up. */
const INPUTS_SEND_INTERVAL_MS = 150;
/** Keeps the connection open through quiet spells. The room answers without waking (no cost on the free plan). */
const PING_INTERVAL_MS = 30_000;
const FIRST_RECONNECT_DELAY_MS = 1000;
const LONGEST_RECONNECT_DELAY_MS = 30_000;
/** How long "save now" waits for the room to say it's saved. */
const SAVE_NOW_TIMEOUT_MS = 5000;

export type LiveStatus =
  | { state: "connecting" }
  /** Connected: `people` are the others here now, by name. */
  | { state: "live"; people: string[] }
  | { state: "reconnecting" }
  /** The connection is over for good: the person was taken off the plan, or it was deleted. */
  | { state: "ended"; message: string };

export interface LivePlan {
  status: LiveStatus;
  /** Asks the room to save the plan to its link now, and waits until it has. True once it's saved. */
  saveNow: () => Promise<boolean>;
  /** A change of someone else's that just arrived, to say who's editing. */
  lastEditBy: string | null;
}

/**
 * The browser's side of a plan's room (PLAN A10d, `live-plan.ts`): sends each change as it's made, takes in everyone
 * else's as they arrive, and keeps the connection up, reconnecting if it drops. Changes made while it's down are sent
 * once it's back. `plan` is the planner's state; this keeps it and the room in step.
 */
class LiveConnection {
  private socket: WebSocket | null = null;
  /**
   * The plan as the room has it, as far as this editor knows: everything received, and everything this editor changed
   * (sent, or waiting to be). Null until the room first says hello.
   */
  private shared: PlanContent | null = null;
  /** Whether the room has said hello on this connection. */
  private isWelcomed = false;
  /** Changes made while disconnected, sent once the room says hello again. */
  private unsent: PlanEdit[] = [];
  private inputsTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectDelayMs = FIRST_RECONNECT_DELAY_MS;
  private waitingForSave: ((isSaved: boolean) => void)[] = [];
  private isClosed = false;

  constructor(
    private readonly planId: string,
    private readonly plan: { current: TripPlanState },
    private readonly onStatus: (status: LiveStatus) => void,
    private readonly onEditBy: (name: string) => void,
  ) {}

  open(): void {
    this.isClosed = false;
    this.connect();
  }

  close(): void {
    this.isClosed = true;
    clearTimeout(this.inputsTimer);
    clearInterval(this.pingTimer);
    clearTimeout(this.reconnectTimer);
    this.socket?.close(1000, "Editor closed");
    this.socket = null;
    this.settleSaves(false);
  }

  /** The planner's state changed: shares what this editor changed (not what it took in from others). */
  noticeChanges(content: PlanContent): void {
    if (!this.shared) return;
    const edits = editsBetween(this.shared, content);
    for (const edit of edits) {
      if (edit.type === "inputs") this.sendInputsSoon();
      else this.share(edit);
    }
  }

  /** Whether there are changes the room hasn't been sent (the connection is down). */
  get hasUnsentChanges(): boolean {
    return this.unsent.length > 0 || this.inputsTimer !== undefined;
  }

  saveNow(): Promise<boolean> {
    if (this.socket?.readyState !== WebSocket.OPEN || !this.isWelcomed) return Promise.resolve(false);
    this.flushInputs();
    const saved = new Promise<boolean>((resolve) => {
      this.waitingForSave.push(resolve);
      setTimeout(() => resolve(false), SAVE_NOW_TIMEOUT_MS);
    });
    this.send({ type: "save-now" });
    return saved;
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
    this.settleSaves(false);
    if (code === ROOM_CLOSE.removed) {
      this.onStatus({ state: "ended", message: "You're no longer on this plan, so your changes aren't shared." });
      return;
    }
    if (code === ROOM_CLOSE.deleted) {
      this.onStatus({ state: "ended", message: "This plan was deleted." });
      return;
    }
    this.onStatus({ state: "reconnecting" });
    this.reconnectTimer = setTimeout(() => this.connect(), this.reconnectDelayMs);
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, LONGEST_RECONNECT_DELAY_MS);
  }

  private receive(message: RoomMessage): void {
    switch (message.type) {
      case "welcome": {
        this.reconnectDelayMs = FIRST_RECONNECT_DELAY_MS;
        // The room's plan, with this editor's changes made while it was away on top.
        const unsent = this.unsent;
        this.unsent = [];
        this.shared = message.content;
        this.isWelcomed = true;
        this.plan.current.replaceContent(unsent.reduce(withEdit, message.content));
        for (const edit of unsent) this.share(edit);
        this.onStatus({ state: "live", people: message.people });
        return;
      }
      case "edit":
        if (!this.shared) return;
        this.shared = withEdit(this.shared, message.edit);
        this.plan.current.applyEdit(message.edit);
        this.onEditBy(message.by);
        return;
      case "people":
        if (this.isWelcomed) this.onStatus({ state: "live", people: message.people });
        return;
      case "saved":
        this.settleSaves(true);
        return;
      case "refused":
        console.warn("The plan's room didn't take a change:", message.message);
        return;
    }
  }

  private sendInputsSoon(): void {
    if (this.inputsTimer !== undefined) return;
    this.inputsTimer = setTimeout(() => this.flushInputs(), INPUTS_SEND_INTERVAL_MS);
  }

  private flushInputs(): void {
    clearTimeout(this.inputsTimer);
    this.inputsTimer = undefined;
    const { inputs } = this.plan.current;
    if (this.shared && inputs !== this.shared.inputs) this.share({ type: "inputs", inputs });
  }

  private share(edit: PlanEdit): void {
    if (!this.shared) return;
    this.shared = withEdit(this.shared, edit);
    if (this.socket?.readyState === WebSocket.OPEN && this.isWelcomed) this.send(edit);
    else this.unsent.push(edit);
  }

  private send(message: EditorMessage): void {
    this.socket?.send(JSON.stringify(message));
  }

  private settleSaves(isSaved: boolean): void {
    const waiting = this.waitingForSave;
    this.waitingForSave = [];
    for (const resolve of waiting) resolve(isSaved);
  }
}

/**
 * Leaving for another page of hiking waits until the room has saved, so the next page shows every change. If changes
 * couldn't be sent (the connection is down), it asks first; so does leaving hiking altogether.
 */
function useSavedBeforeLeaving(connection: LiveConnection) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    void connection.saveNow().then(() => {
      const isLosingChanges = connection.hasUnsentChanges;
      if (!isLosingChanges || window.confirm("Your latest changes haven't been shared yet. Leave anyway?")) {
        blocker.proceed();
      } else {
        blocker.reset();
      }
    });
  }, [blocker, connection]);
  useEffect(() => {
    const askBeforeLeaving = (event: BeforeUnloadEvent) => connection.hasUnsentChanges && event.preventDefault();
    window.addEventListener("beforeunload", askBeforeLeaving);
    return () => window.removeEventListener("beforeunload", askBeforeLeaving);
  }, [connection]);
}

/**
 * Edits a shared plan live with everyone else on it (PLAN A10d): each change is shared as it's made, and theirs come
 * in as they make them. The room saves the plan to its link (D1). One editor per plan: give it a `key` of the plan's ID.
 */
export function useLivePlan(planId: string, plan: TripPlanState): LivePlan {
  const [status, setStatus] = useState<LiveStatus>({ state: "connecting" });
  const [lastEditBy, setLastEditBy] = useState<string | null>(null);
  const planRef = useRef(plan);
  useLayoutEffect(() => {
    planRef.current = plan;
  });
  const [connection] = useState(() => new LiveConnection(planId, planRef, setStatus, setLastEditBy));
  const content = useMemo(() => ({ inputs: plan.inputs, starred: plan.starred }), [plan.inputs, plan.starred]);

  useEffect(() => {
    connection.open();
    return () => connection.close();
  }, [connection]);
  useEffect(() => connection.noticeChanges(content), [connection, content]);
  useSavedBeforeLeaving(connection);

  return { status, saveNow: () => connection.saveNow(), lastEditBy };
}
