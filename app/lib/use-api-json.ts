import { useEffect, useState } from "react";

/**
 * JSON from one of our API paths, fetched again whenever the path changes, with any earlier request cancelled.
 * A plain fetch rather than a navigation, so it can never cancel the visitor's click through to another page.
 * Keeps the last value while a new one loads, and if loading fails. Null until the first value arrives.
 */
export function useApiJson<T>(path: string | null): {
  data: T | null;
  /** The path `data` came from, which differs from `path` while a new value loads. */
  dataPath: string | null;
  isLoading: boolean;
} {
  const [loaded, setLoaded] = useState<{ path: string; data: T } | null>(null);
  const [settledPath, setSettledPath] = useState<string | null>(null);

  useEffect(() => {
    if (path === null) return;
    const request = new AbortController();
    fetch(path, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Couldn't load ${path} (${response.status})`);
        setLoaded({ path, data: (await response.json()) as T });
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) console.warn(error);
      })
      .finally(() => {
        if (!request.signal.aborted) setSettledPath(path);
      });
    return () => request.abort();
  }, [path]);

  return {
    data: loaded?.data ?? null,
    dataPath: loaded?.path ?? null,
    isLoading: path !== null && path !== settledPath,
  };
}
