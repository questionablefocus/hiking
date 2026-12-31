import { useCallback, useEffect, useRef } from "react";

/** Changes made in quick succession are saved once, this long after the last. */
const SAVE_DELAY_MS = 1000;

/**
 * Posts `body` as JSON to `url`, keeping the request alive if the page is going away. A failure is let go: the next
 * change tries again.
 */
export function postPreference(url: string, body: unknown) {
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => {});
}

/**
 * Wraps `save` (a function that never changes, such as a module's own) so that only the latest of several quick
 * changes is saved, a second after the last, or at once if the page is going away.
 */
export function useSaveSoon<T>(save: (value: T) => void): (value: T) => void {
  const unsaved = useRef<{ value: T } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const saveNow = useCallback(() => {
    clearTimeout(saveTimer.current);
    if (unsaved.current) save(unsaved.current.value);
    unsaved.current = null;
  }, [save]);

  useEffect(() => {
    window.addEventListener("pagehide", saveNow);
    return () => window.removeEventListener("pagehide", saveNow);
  }, [saveNow]);

  return useCallback(
    (value: T) => {
      unsaved.current = { value };
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(saveNow, SAVE_DELAY_MS);
    },
    [saveNow],
  );
}
