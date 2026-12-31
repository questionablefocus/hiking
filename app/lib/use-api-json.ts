import { useEffect, useState } from "react";

/** Parsed JSON kept for this visit by path (used for content-hashed overview files so returning to `/` has no gap). */
const cachedJsonByPath = new Map<string, unknown>();

function cachedFor<T>(path: string | null): { path: string; data: T } | null {
  if (typeof window === "undefined" || path === null || !cachedJsonByPath.has(path)) return null;
  return { path, data: cachedJsonByPath.get(path) as T };
}

/**
 * JSON from one of our API paths, fetched again whenever the path changes, with any earlier request cancelled.
 * A plain fetch rather than a navigation, so it can never cancel the visitor's click through to another page.
 * Keeps the last value while a new one loads, and if loading fails. Null until the first value arrives.
 */
export function useApiJson<T>(path: string | null): { data: T | null } {
  const [loaded, setLoaded] = useState<{ path: string; data: T } | null>(() => cachedFor<T>(path));

  useEffect(() => {
    if (path === null || cachedJsonByPath.has(path)) return;
    const request = new AbortController();
    fetch(path, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Couldn't load ${path} (${response.status})`);
        const data = (await response.json()) as T;
        cachedJsonByPath.set(path, data);
        setLoaded({ path, data });
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) console.warn(error);
      });
    return () => request.abort();
  }, [path]);

  const cached = cachedFor<T>(path);
  return { data: (loaded?.path === path ? loaded.data : cached?.data) ?? loaded?.data ?? null };
}
