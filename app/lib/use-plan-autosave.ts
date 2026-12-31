import { useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";

import type { PlanChanges, PlanContent } from "./saved-plan";

/** Changes in quick succession (dragging a day's end, typing a distance) are saved once, this long after the last. */
const SAVE_DELAY_MS = 2000;
/** After a save fails for a reason that may pass, it's tried again after this long, doubling each time up to the most. */
const FIRST_RETRY_DELAY_MS = 10_000;
const LONGEST_RETRY_DELAY_MS = 5 * 60_000;
/** Browsers send a request that outlives its page (`keepalive`) only up to 64 KB. */
const MOST_KEEPALIVE_BYTES = 64 * 1024;

export type AutosaveStatus =
  | { state: "saved" }
  | { state: "unsaved" }
  | { state: "saving" }
  | {
      state: "failed";
      message: string;
      /** Whether it's being tried again: the failure may pass (offline, the server busy, or signed out meanwhile). */
      isRetrying: boolean;
      /** Signed out meanwhile: signing in again (in another tab) lets the next try save the changes. */
      isSignedOut: boolean;
    };

type Failure = Extract<AutosaveStatus, { state: "failed" }>;

/** Why a save didn't happen, from the server's answer, and whether trying again could help. */
async function failureOf(response: Response | null): Promise<Failure> {
  if (!response) {
    const message = "Couldn't reach hiking to save your changes.";
    return { state: "failed", message, isRetrying: true, isSignedOut: false };
  }
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  const message = body?.error ?? "Couldn't save your changes.";
  const isSignedOut = response.status === 401;
  const isRetrying = isSignedOut || response.status === 429 || response.status >= 500;
  return { state: "failed", message, isRetrying, isSignedOut };
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Saves one plan's changes to its own link (`PUT /api/plans/:id`): a while after the last change, or now. One save at a
 * time, always of the latest changes, each based on the save before (so a plan changed elsewhere meanwhile isn't
 * overwritten). A change that couldn't be saved is kept, and tried again if that could help, less often each time.
 */
class PlanSaver {
  private unsaved: PlanContent | null = null;
  private saving: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retryDelayMs = FIRST_RETRY_DELAY_MS;
  private lastFailure: Failure | null = null;
  private isClosed = false;

  constructor(
    private readonly planId: string,
    /** The `updatedAt` of the latest save this editor knows of. */
    private basedOn: string,
    private readonly onStatus: (status: AutosaveStatus) => void,
  ) {}

  get hasUnsavedChanges(): boolean {
    return this.unsaved !== null;
  }

  /** Whether leaving the page now would lose changes: they can't be saved, or are too big to send as it goes. */
  get wouldLoseChangesOnLeaving(): boolean {
    if (!this.unsaved) return false;
    return this.lastFailure !== null || byteLength(this.bodyOf(this.unsaved)) > MOST_KEEPALIVE_BYTES;
  }

  change(content: PlanContent): void {
    this.unsaved = content;
    this.onStatus({ state: "unsaved" });
    this.saveIn(SAVE_DELAY_MS);
  }

  /** Saves any changes now, after a save already under way. */
  saveNow(): Promise<void> {
    clearTimeout(this.timer);
    this.saving = this.saving.then(() => this.sendUnsaved()).catch(() => {});
    return this.saving;
  }

  /**
   * Sends any changes in a request that outlives the page, as the page goes away (or into the browser's back-forward
   * cache). Its answer is never seen; if the page comes back, `resume` saves them again to be sure.
   */
  sendAsThePageGoes(): void {
    clearTimeout(this.timer);
    if (!this.unsaved) return;
    const body = this.bodyOf(this.unsaved);
    if (byteLength(body) <= MOST_KEEPALIVE_BYTES) void this.put(body, true);
  }

  /** The page came back from the back-forward cache: saves anything left. */
  resume(): void {
    if (this.unsaved) this.saveIn(0);
  }

  /** The editor opened (again: React may close and open it once more as it starts, in development). */
  open(): void {
    this.isClosed = false;
  }

  /** The editor closed: nothing more is scheduled. */
  close(): void {
    this.isClosed = true;
    clearTimeout(this.timer);
  }

  private saveIn(delayMs: number): void {
    clearTimeout(this.timer);
    if (!this.isClosed) this.timer = setTimeout(() => void this.saveNow(), delayMs);
  }

  private bodyOf(content: PlanContent): string {
    const changes: PlanChanges = { ...content, basedOn: this.basedOn };
    return JSON.stringify(changes);
  }

  private async sendUnsaved(): Promise<void> {
    const changes = this.unsaved;
    if (!changes) return;
    this.unsaved = null;
    this.onStatus({ state: "saving" });
    const response = await this.put(this.bodyOf(changes));
    if (response?.ok) {
      this.basedOn = (await response.json<{ updatedAt: string }>()).updatedAt;
      this.lastFailure = null;
      this.retryDelayMs = FIRST_RETRY_DELAY_MS;
      if (!this.unsaved) this.onStatus({ state: "saved" });
      return;
    }
    const failure = await failureOf(response);
    // Kept to try again, unless a newer change came along meanwhile.
    this.unsaved ??= changes;
    this.lastFailure = failure;
    this.onStatus(failure);
    if (!failure.isRetrying) return;
    this.saveIn(this.retryDelayMs);
    this.retryDelayMs = Math.min(this.retryDelayMs * 2, LONGEST_RETRY_DELAY_MS);
  }

  private put(body: string, keepalive = false): Promise<Response | null> {
    return fetch(`/api/plans/${this.planId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive,
    }).catch(() => null);
  }
}

export interface PlanAutosave {
  status: AutosaveStatus;
  /** Saves any changes now. True once everything is saved. */
  saveNow: () => Promise<boolean>;
}

/**
 * Leaving for another page of hiking waits for the changes to be saved, so the next page shows them; if they can't be,
 * it asks first. Leaving hiking (closing the tab, a reload) sends them as the page goes, and asks first only if they'd
 * be lost.
 */
function useSavedBeforeLeaving(saver: PlanSaver) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      saver.hasUnsavedChanges && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    void saver.saveNow().then(() => {
      const isSaved = !saver.hasUnsavedChanges;
      if (isSaved || window.confirm("Your latest changes aren't saved. Leave anyway?")) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker, saver]);

  useEffect(() => {
    const sendAsThePageGoes = () => saver.sendAsThePageGoes();
    const resume = (event: PageTransitionEvent) => event.persisted && saver.resume();
    const askBeforeLeaving = (event: BeforeUnloadEvent) => saver.wouldLoseChangesOnLeaving && event.preventDefault();
    saver.open();
    window.addEventListener("pagehide", sendAsThePageGoes);
    window.addEventListener("pageshow", resume);
    window.addEventListener("beforeunload", askBeforeLeaving);
    return () => {
      window.removeEventListener("pagehide", sendAsThePageGoes);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("beforeunload", askBeforeLeaving);
      saver.close();
    };
  }, [saver]);
}

/**
 * Saves a plan's changes to its own link as they're made (PLAN A10b), `SAVE_DELAY_MS` after the last one, each based on
 * the save before (`savedAt`, the save the editor opened). The content the editor opened with counts as saved. One
 * editor per plan: give it a `key` of the plan's ID.
 */
export function usePlanAutosave(planId: string, savedAt: string, content: PlanContent): PlanAutosave {
  const [status, setStatus] = useState<AutosaveStatus>({ state: "saved" });
  const [saver] = useState(() => new PlanSaver(planId, savedAt, setStatus));
  const openedWith = useRef(content);

  useEffect(() => {
    if (content !== openedWith.current) saver.change(content);
  }, [content, saver]);
  useSavedBeforeLeaving(saver);

  return {
    status,
    saveNow: async () => {
      await saver.saveNow();
      return !saver.hasUnsavedChanges;
    },
  };
}
