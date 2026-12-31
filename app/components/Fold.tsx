import { Children, type ReactNode, useEffect, useRef } from "react";

import { type RouteSection, routeSectionAttribute } from "~/lib/route-sections";

/**
 * Opens a fold for printing, so the paper has what's inside it, and closes it again afterwards if it was closed.
 * Browsers print a closed `<details>` closed.
 */
export function useOpenForPrinting() {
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
 * What a closed fold shows: its title (a heading), how many things are inside, and what's chosen there, with a chevron
 * that turns as it opens. At least 48 px tall. The first child of a `<details>`.
 */
export function FoldSummary({ title, count, detail }: { title: ReactNode; count?: number; detail?: string }) {
  return (
    // A grid rather than a wrapper, as a summary holds only text and headings.
    <summary className="grid min-h-12 cursor-pointer list-none grid-cols-[1fr_auto] content-center items-center gap-x-3 py-1 focus-visible:outline-2 focus-visible:outline-accent-600 [&::-webkit-details-marker]:hidden">
      {title}
      <span className="row-span-2 flex items-center gap-2 text-sm text-stone-600">
        {count}
        {/* Turned by its own fold only, not by a fold around it (a block of days around a day). */}
        <span aria-hidden="true" className="transition-transform print:hidden [details[open]>summary>span>&]:rotate-90">
          ›
        </span>
      </span>
      {detail && <span className="text-sm text-stone-600">{detail}</span>}
    </summary>
  );
}

/**
 * Something folded away behind its title, so the page stays short: closed until someone opens it, and open on paper.
 * `count` says how many things are inside, and `detail` what's chosen there, without opening it.
 */
export function Fold({
  title,
  count,
  detail,
  section,
  children,
}: {
  title: string;
  count?: number;
  detail?: string;
  /** Which route page section it is, for someone who hides it in settings; always shown if not given. */
  section?: RouteSection;
  children: ReactNode;
}) {
  const foldRef = useOpenForPrinting();
  return (
    <details
      ref={foldRef}
      {...(section && routeSectionAttribute(section))}
      className="-mx-4 border-t border-stone-200 px-4"
    >
      <FoldSummary title={<h3 className="font-semibold text-stone-900">{title}</h3>} count={count} detail={detail} />
      <div className="pb-4">{children}</div>
    </details>
  );
}

/**
 * Folds of things to do (settings, downloads, deleting), one after another, edge to edge across the panel, with a line
 * under the last. Nothing if none is shown. Not printed.
 */
export function FoldGroup({ children }: { children: ReactNode }) {
  if (Children.toArray(children).length === 0) return null;
  return <div className="-mx-4 border-b border-stone-200 px-4 print:hidden">{children}</div>;
}
