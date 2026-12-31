import { useEffect, useMemo, useRef } from "react";

export type DebouncedCallback<Args extends unknown[]> = ((...args: Args) => void) & {
  /** Drops any pending call that hasn't fired yet. */
  cancel: () => void;
};

/** Wraps `callback` so it runs once calls have stopped for `delayMs`. Pending calls are dropped on unmount. */
export function useDebouncedCallback<Args extends unknown[]>(
  callback: (...args: Args) => void,
  delayMs: number,
): DebouncedCallback<Args> {
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  });

  useEffect(() => () => clearTimeout(timeoutRef.current), []);

  return useMemo(() => {
    const debounced = (...args: Args) => {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => callbackRef.current(...args), delayMs);
    };
    debounced.cancel = () => {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = undefined;
    };
    return debounced;
  }, [delayMs]);
}
