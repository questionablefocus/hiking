import { useEffect, useState } from "react";

/**
 * JSON from one of our API paths, fetched again whenever the path changes, with any earlier request cancelled.
 * A plain fetch rather than a navigation, so it can never cancel the visitor's click through to another page.
 * Keeps the last value while a new one loads, and if loading fails. Null until the first value arrives.
 */
export function useApiJson<T>(path: string | null): { data: T | null; isLoading: boolean } {
  const [data, setData] = useState<T | null>(null);
  const [settledPath, setSettledPath] = useState<string | null>(null);

  useEffect(() => {
    if (path === null) return;
    const request = new AbortController();
    fetch(path, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Couldn't load ${path} (${response.status})`);
        setData((await response.json()) as T);
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) console.warn(error);
      })
      .finally(() => {
        if (!request.signal.aborted) setSettledPath(path);
      });
    return () => request.abort();
  }, [path]);

  return { data, isLoading: path !== null && path !== settledPath };
}
