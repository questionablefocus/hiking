import { useEffect, useRef } from "react";
import { useBlocker } from "react-router";

/** How an editor's changes stand, for leaving it: what's still to be saved, and what would be lost by going. */
export interface LeaveGuard {
  /** Whether leaving for another page of hiking should wait for a save first. */
  hasUnsavedChanges: () => boolean;
  saveNow: () => Promise<unknown>;
  /** After trying to save: whether going now would lose changes. */
  wouldLoseChanges: () => boolean;
  /** Whether closing the tab (or a reload) now would lose changes. */
  wouldLoseChangesOnUnload: () => boolean;
}

/**
 * Leaving an editor for another page of hiking waits for its changes to be saved, so the next page shows them; if they
 * can't be, it asks first. Leaving hiking (closing the tab, a reload) asks first only if changes would be lost.
 */
export function useLeaveGuard(guard: LeaveGuard): void {
  const guardRef = useRef(guard);
  useEffect(() => {
    guardRef.current = guard;
  });
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname && guardRef.current.hasUnsavedChanges(),
  );
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    void guardRef.current.saveNow().then(() => {
      const isLosingChanges = guardRef.current.wouldLoseChanges();
      if (!isLosingChanges || window.confirm("Your latest changes aren't saved. Leave anyway?")) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker]);
  useEffect(() => {
    const askBeforeLeaving = (event: BeforeUnloadEvent) =>
      guardRef.current.wouldLoseChangesOnUnload() && event.preventDefault();
    window.addEventListener("beforeunload", askBeforeLeaving);
    return () => window.removeEventListener("beforeunload", askBeforeLeaving);
  }, []);
}
