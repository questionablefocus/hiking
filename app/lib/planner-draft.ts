import { useEffect, useRef } from "react";

import type { PlanContent } from "./saved-plan";

/**
 * An unsaved trip kept in the browser (`localStorage`), so leaving the planner (a link, a reload, a closed tab) doesn't
 * lose it: the planner starts from it next time, until the trip is saved to a link of its own, which is then its record.
 */
export interface PlannerDraft extends PlanContent {
  /** When it was last changed: ISO 8601. */
  keptAt: string;
}

const STORAGE_PREFIX = "hiking:planner-draft:";

/** Reads a kept draft, or null if there's none (or it can't be read: storage off, or a draft from an older planner). */
export function readPlannerDraft(key: string): PlannerDraft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(STORAGE_PREFIX + key) ?? "null") as PlannerDraft | null;
    return draft?.inputs && Array.isArray(draft.starred) && typeof draft.keptAt === "string" ? draft : null;
  } catch {
    return null;
  }
}

function keepPlannerDraft(key: string, content: PlanContent): void {
  try {
    const draft: PlannerDraft = { ...content, keptAt: new Date().toISOString() };
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(draft));
  } catch {
    // Storage is off or full: the draft lives only as long as the page, as before.
  }
}

/** Forgets a kept draft: the trip was saved, or the person started afresh. */
export function forgetPlannerDraft(key: string): void {
  try {
    localStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    // Storage is off: there was nothing kept.
  }
}

/** Keeps the trip as a draft each time it changes. The trip it opened with isn't kept until it's changed. */
export function useKeptPlannerDraft(key: string | null, content: PlanContent): void {
  const openedWith = useRef(content);
  useEffect(() => {
    if (key && content !== openedWith.current) keepPlannerDraft(key, content);
  }, [key, content]);
}
