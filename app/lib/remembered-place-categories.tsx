import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";

import type { PlaceCategory } from "./place-data";
import { savePreference, useSaveSoon } from "./save-preference";

interface RememberedPlaceCategories {
  /** The kinds of place to start with: the ones a signed-in person last had on, or none. */
  categories: readonly PlaceCategory[];
  /** Remembers a new choice for the signed-in person's account. Signed out, it does nothing. */
  remember: (categories: readonly PlaceCategory[]) => void;
}

const NOTHING_REMEMBERED: RememberedPlaceCategories = { categories: [], remember: () => {} };
const RememberedPlaceCategoriesContext = createContext<RememberedPlaceCategories>(NOTHING_REMEMBERED);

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
  const unsaved = useRef<readonly PlaceCategory[]>([]);
  const saveSoon = useSaveSoon(() =>
    savePreference("/api/preferences/place-categories", { placeCategories: unsaved.current }),
  );
  const isSignedIn = fromServer !== null;

  const remember = useCallback(
    (next: readonly PlaceCategory[]) => {
      if (!isSignedIn) return;
      setCategories(next);
      unsaved.current = next;
      saveSoon();
    },
    [isSignedIn, saveSoon],
  );

  const value = useMemo(() => ({ categories, remember }), [categories, remember]);
  return <RememberedPlaceCategoriesContext value={value}>{children}</RememberedPlaceCategoriesContext>;
}

export function useRememberedPlaceCategories(): RememberedPlaceCategories {
  return useContext(RememberedPlaceCategoriesContext);
}
