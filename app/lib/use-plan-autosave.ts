import { useEffect, useRef, useState } from "react";

import type { PlanContent } from "./saved-plan";

/** Changes in quick succession (dragging a day's end, typing a distance) are saved once, this long after the last. */
const SAVE_DELAY_MS = 2000;
/** After a save fails for a reason that may pass (offline, the server busy), it's tried again this long after. */
const RETRY_DELAY_MS = 10_000;
/** Browsers send a request that outlives its page (`keepalive`) only up to 64 KB. */
const MOST_KEEPALIVE_BYTES = 64 * 1024;

export type AutosaveStatus =
  | { state: "saved" }
  | { state: "unsaved" }
  | { state: "saving" }
  | { state: "failed"; message: string; willRetry: boolean };

type Failure = Extract<AutosaveStatus, { state: "failed" }>;

/** Why a save didn't happen, from the server's answer, and whether trying again could help. */
async function failureOf(response: Response | null): Promise<Failure> {
  if (!response) return { state: "failed", message: "Couldn't reach hiking to save your changes.", willRetry: true };
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  const message = body?.error ?? "Couldn't save your changes.";
  return { state: "failed", message, willRetry: response.status === 429 || response.status >= 500 };
}

/**
 * Saves one plan's changes to its own link (`PUT /api/plans/:id`): a while after the last change, or now. One save at a
 * time, always of the latest changes; a change that couldn't be saved is kept, and tried again if that could help.
 */
class PlanSaver {
  private unsaved: PlanContent | null = null;
  private saving: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly planId: string,
    private readonly onStatus: (status: AutosaveStatus) => void,
  ) {}

  get hasUnsavedChanges(): boolean {
    return this.unsaved !== null;
  }

  change(content: PlanContent): void {
    this.unsaved = content;
    this.onStatus({ state: "unsaved" });
    this.saveIn(SAVE_DELAY_MS);
  }

  /** Saves any changes now, after a save already under way. */
  saveNow(): Promise<void> {
    clearTimeout(this.timer);
    this.saving = this.saving.then(() => this.sendUnsaved());
    return this.saving;
  }

  /** Sends any changes in a request that outlives the page, as the page goes away. Their answer is never seen. */
  sendAsThePageGoes(): void {
    clearTimeout(this.timer);
    if (!this.unsaved) return;
    const body = JSON.stringify(this.unsaved);
    if (body.length <= MOST_KEEPALIVE_BYTES) void this.put(body, true);
  }

  private saveIn(delayMs: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.saveNow(), delayMs);
  }

  private async sendUnsaved(): Promise<void> {
    const changes = this.unsaved;
    if (!changes) return;
    this.unsaved = null;
    this.onStatus({ state: "saving" });
    const response = await this.put(JSON.stringify(changes));
    if (response?.ok) {
      if (!this.unsaved) this.onStatus({ state: "saved" });
      return;
    }
    const failure = await failureOf(response);
    // Kept to try again, unless a newer change came along meanwhile.
    this.unsaved ??= changes;
    this.onStatus(failure);
    if (failure.willRetry) this.saveIn(RETRY_DELAY_MS);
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
 * Saves a plan's changes to its own link as they're made (PLAN A10b), `SAVE_DELAY_MS` after the last one. Changes
 * still waiting when the editor closes (or the page goes away) are sent as it goes. The content the editor opened
 * with counts as saved. One editor per plan: give it a `key` of the plan's ID.
 */
export function usePlanAutosave(planId: string, content: PlanContent): PlanAutosave {
  const [status, setStatus] = useState<AutosaveStatus>({ state: "saved" });
  const [saver] = useState(() => new PlanSaver(planId, setStatus));
  const openedWith = useRef(content);

  useEffect(() => {
    if (content !== openedWith.current) saver.change(content);
  }, [content, saver]);

  useEffect(() => {
    const sendAsThePageGoes = () => saver.sendAsThePageGoes();
    window.addEventListener("pagehide", sendAsThePageGoes);
    return () => {
      window.removeEventListener("pagehide", sendAsThePageGoes);
      saver.sendAsThePageGoes();
    };
  }, [saver]);

  return {
    status,
    saveNow: async () => {
      await saver.saveNow();
      return !saver.hasUnsavedChanges;
    },
  };
}
