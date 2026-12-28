import { useSearchParams } from "react-router";

/**
 * Sets or clears query string parameters in place (replacing the history entry), which re-runs the page's loader.
 * An empty or null value removes the parameter.
 */
export function useSearchParamUpdater() {
  const [, setSearchParams] = useSearchParams();
  return (changes: Record<string, string | null>) =>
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
}
