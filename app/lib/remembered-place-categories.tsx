import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import type { PlaceCategory } from "./place-data";

/** Switching place categories on and off in quick succession is saved once, this long after the last. */
const SAVE_DELAY_MS = 1000;

interface RememberedPlaceCategories {
  /** The kinds of place to start with: the ones a signed-in person last had on, or none. */
  categories: readonly PlaceCategory[];
  /** Remembers a new choice for the signed-in person's account. Signed out, it does nothing. */
  remember: (categories: readonly PlaceCategory[]) => void;
}

const NOTHING_REMEMBERED: RememberedPlaceCategories = { categories: [], remember: () => {} };
const RememberedPlaceCategoriesContext = createContext<RememberedPlaceCategories>(NOTHING_REMEMBERED);

function save(categories: readonly PlaceCategory[]) {
  fetch("/api/preferences/place-categories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ placeCategories: categories }),
    // So a save sent as the page goes away still arrives.
    keepalive: true,
  }).catch(() => {
    // Not saved this time: the next change tries again.
  });
}

/**
 * A signed-in person's place categories (PLAN A3.1) for every page of the visit: started from the root loader (which
 * isn't reloaded on navigation, so this keeps the latest choice), and saved a second after each change, or at once if
 * the page is going away. `fromServer` is null when signed out: nothing is remembered.
 */
export function RememberedPlaceCategoriesProvider({
  fromServer,
  children,
}: {
  fromServer: PlaceCategory[] | null;
  children: ReactNode;
}) {
  const [categories, setCategories] = useState<readonly PlaceCategory[]>(fromServer ?? []);
  const unsaved = useRef<readonly PlaceCategory[] | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isSignedIn = fromServer !== null;

  const saveNow = useCallback(() => {
    clearTimeout(saveTimer.current);
    if (unsaved.current) save(unsaved.current);
    unsaved.current = null;
  }, []);

  useEffect(() => {
    window.addEventListener("pagehide", saveNow);
    return () => window.removeEventListener("pagehide", saveNow);
  }, [saveNow]);

  const remember = useCallback(
    (next: readonly PlaceCategory[]) => {
      if (!isSignedIn) return;
      setCategories(next);
      unsaved.current = next;
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(saveNow, SAVE_DELAY_MS);
    },
    [isSignedIn, saveNow],
  );

  const value = useMemo(() => ({ categories, remember }), [categories, remember]);
  return <RememberedPlaceCategoriesContext value={value}>{children}</RememberedPlaceCategoriesContext>;
}

export function useRememberedPlaceCategories(): RememberedPlaceCategories {
  return useContext(RememberedPlaceCategoriesContext);
}
