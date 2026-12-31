import { useCallback, useEffect, useRef } from "react";

/** Changes made in quick succession are saved once, this long after the last. */
const SAVE_DELAY_MS = 1000;

/**
 * Runs `save` a second after the last of several quick calls, or at once if the page is going away (and only if
 * something is waiting to be saved). `save` is always the latest one given.
 */
export function useSaveSoon(save: () => void): () => void {
  const latestSave = useRef(save);
  const isWaiting = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    latestSave.current = save;
  });

  const saveNow = useCallback(() => {
    clearTimeout(saveTimer.current);
    if (isWaiting.current) latestSave.current();
    isWaiting.current = false;
  }, []);

  useEffect(() => {
    window.addEventListener("pagehide", saveNow);
    return () => window.removeEventListener("pagehide", saveNow);
  }, [saveNow]);

  return useCallback(() => {
    isWaiting.current = true;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(saveNow, SAVE_DELAY_MS);
  }, [saveNow]);
}
