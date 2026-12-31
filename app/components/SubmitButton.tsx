import type { ReactNode } from "react";

import { useIsHydrated } from "~/lib/use-is-hydrated";

/**
 * A form's submit button (styled with one of `button-styles.ts`, which fade it while disabled) that can't be pressed until the page has hydrated: pressed while React is taking the page
 * over, the press can be lost, with nothing to show it was. (Before hydration starts, the form would still post.)
 */
export function SubmitButton({ className, children }: { className: string; children: ReactNode }) {
  const isHydrated = useIsHydrated();
  return (
    <button type="submit" disabled={!isHydrated} className={className}>
      {children}
    </button>
  );
}
