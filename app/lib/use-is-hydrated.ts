import { useSyncExternalStore } from "react";

function subscribeToNothing() {
  return () => {};
}

/**
 * False in the server's HTML and while the page hydrates, true from then on. A control that only works once the page
 * has hydrated can stay disabled until then, so an early tap isn't shown as done when nothing happened.
 */
export function useIsHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}
