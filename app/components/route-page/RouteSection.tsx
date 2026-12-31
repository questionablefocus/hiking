import type { ReactNode } from "react";

/**
 * A part of the route page folded away behind its title, so the page stays short: closed until someone opens it.
 * `count` or `hint` says what's inside without opening it.
 */
export function FoldedRouteSection({
  title,
  count,
  hint,
  children,
}: {
  title: string;
  count?: number;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <details className="group -mx-4 border-t border-stone-200 px-4">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 font-semibold text-stone-900 focus-visible:outline-2 focus-visible:outline-accent-600 [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <span className="flex items-center gap-2 text-sm font-normal text-stone-600">
          {count === undefined ? hint : count}
          <span aria-hidden="true" className="transition-transform group-open:rotate-90">
            ›
          </span>
        </span>
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}
