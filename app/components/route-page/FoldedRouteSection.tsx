import { type ReactNode, useEffect, useRef } from "react";

import { type RouteSection, routeSectionAttribute } from "~/lib/route-sections";

/**
 * Opens a fold for printing, so the paper has what's inside it, and closes it again afterwards if it was closed.
 * Browsers print a closed `<details>` closed.
 */
function useOpenForPrinting() {
  const foldRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    let wasClosed = false;
    const openForPrinting = () => {
      const fold = foldRef.current;
      wasClosed = fold !== null && !fold.open;
      if (fold) fold.open = true;
    };
    const closeAgain = () => {
      if (wasClosed && foldRef.current) foldRef.current.open = false;
    };
    window.addEventListener("beforeprint", openForPrinting);
    window.addEventListener("afterprint", closeAgain);
    return () => {
      window.removeEventListener("beforeprint", openForPrinting);
      window.removeEventListener("afterprint", closeAgain);
    };
  }, []);
  return foldRef;
}

/**
 * A part of the route page folded away behind its title, so the page stays short: closed until someone opens it,
 * and open on paper. `count` says how many things are inside without opening it.
 */
export function FoldedRouteSection({
  title,
  count,
  section,
  children,
}: {
  title: string;
  count?: number;
  /** Which section it is, for someone who hides it in settings; always shown if not given. */
  section?: RouteSection;
  children: ReactNode;
}) {
  const foldRef = useOpenForPrinting();
  return (
    <details
      ref={foldRef}
      {...(section && routeSectionAttribute(section))}
      className="group -mx-4 border-t border-stone-200 px-4"
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-accent-600 [&::-webkit-details-marker]:hidden">
        <h3 className="font-semibold text-stone-900">{title}</h3>
        <span className="flex items-center gap-2 text-sm text-stone-600">
          {count}
          <span aria-hidden="true" className="transition-transform group-open:rotate-90 print:hidden">
            ›
          </span>
        </span>
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}
