import { useLocation, useNavigation, useSearchParams } from "react-router";

/**
 * Sets or clears query string parameters in place (replacing the history entry). On the home page, once the browsing
 * overview has loaded, `shouldRevalidate` skips the loader and filters in the browser instead. An empty or null value
 * removes the parameter.
 *
 * Updates are dropped while the visitor is leaving for another page, so a late one (a map that finishes
 * loading, a search that was still waiting for typing to pause) can't pull them back.
 */
export function useSearchParamUpdater() {
  const [, setSearchParams] = useSearchParams();
  const { pathname } = useLocation();
  const pendingNavigation = useNavigation().location;
  const isLeavingPage = pendingNavigation !== undefined && pendingNavigation.pathname !== pathname;

  return (changes: Record<string, string | null>) => {
    if (isLeavingPage) return;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [name, value] of Object.entries(changes)) {
          if (value) next.set(name, value);
          else next.delete(name);
        }
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  };
}
