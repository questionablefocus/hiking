import { useEffect, useRef } from "react";

import { InvalidPlan, type PlanContent, parsePlanContent, PLAN_VERSION, ROUTE_LENGTH_SLACK_KM } from "./saved-plan";

/**
 * An unsaved trip kept in the browser (`localStorage`), so leaving the planner (a link, a reload, a closed tab) doesn't
 * lose it: the planner starts from it next time, until the trip is saved to a link of its own, which is then its
 * record. Browser only: read it once the page has hydrated.
 */
export interface PlannerDraft extends PlanContent {
  /** When it was last changed: ISO 8601. */
  keptAt: string;
}

interface StoredDraft extends PlannerDraft {
  version: typeof PLAN_VERSION;
}

const STORAGE_PREFIX = "hiking:planner-draft:";
/** A draft not changed for this long is forgotten: by then it's more likely a surprise than a help. */
const LONGEST_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Where the planner keeps an unsaved trip: per account (or for anyone, where signing in is off), so someone else
 * signing in on the same browser doesn't get it; and per route, or per saved plan it was started from ("Edit a copy",
 * where signing in is off), so neither overwrites the other.
 */
export function plannerDraftKey(accountId: string | null, routeId: string, fromPlanId: string | null): string {
  return [accountId ?? "anyone", routeId, fromPlanId ? `from ${fromPlanId}` : null].filter(Boolean).join(" ");
}

/**
 * The draft kept under `key`, if it's still one the planner can start from: from this version of the planner, a valid
 * plan, within its route as it is now (`routeLengthKm`), and not too old. Anything else is forgotten.
 */
export function readPlannerDraft(key: string, routeLengthKm: number): PlannerDraft | null {
  let text: string | null;
  try {
    text = localStorage.getItem(STORAGE_PREFIX + key);
  } catch {
    return null;
  }
  if (!text) return null;
  const draft = draftFrom(text, routeLengthKm);
  if (!draft) forgetPlannerDraft(key);
  return draft;
}

function draftFrom(text: string, routeLengthKm: number): PlannerDraft | null {
  try {
    const stored = JSON.parse(text) as Partial<StoredDraft>;
    const keptAt = Date.parse(stored.keptAt ?? "");
    if (stored.version !== PLAN_VERSION || !(Date.now() - keptAt < LONGEST_KEPT_MS)) return null;
    const content = parsePlanContent(stored);
    if (content.inputs.toKm > routeLengthKm + ROUTE_LENGTH_SLACK_KM) return null;
    return { ...content, keptAt: new Date(keptAt).toISOString() };
  } catch (problem) {
    if (problem instanceof InvalidPlan || problem instanceof SyntaxError) return null;
    throw problem;
  }
}

function keepPlannerDraft(key: string, content: PlanContent): void {
  const stored: StoredDraft = { version: PLAN_VERSION, ...content, keptAt: new Date().toISOString() };
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(stored));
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

/** Keeps the trip as the draft under `key` each time it changes. The trip it opened with isn't kept until it's changed. */
export function useKeptAsDraft(key: string, content: PlanContent): void {
  const openedWith = useRef(content);
  useEffect(() => {
    if (content !== openedWith.current) keepPlannerDraft(key, content);
  }, [key, content]);
}
