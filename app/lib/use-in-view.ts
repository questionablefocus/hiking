import { type RefObject, useEffect, useEffectEvent } from "react";

/** The panel an element scrolls in (the route panel, on map pages), or null for the page. */
function scrollingAncestorOf(element: Element): Element | null {
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    const { overflowY } = getComputedStyle(ancestor);
    if (overflowY === "auto" || overflowY === "scroll") return ancestor;
  }
  return null;
}

/**
 * Calls back with whether an element is in view in the panel it scrolls in, or within a panel's height above or below
 * it, as it scrolls and when it goes away. Nothing happens on the server.
 */
export function useInView(ref: RefObject<Element | null>, onChange: (isInView: boolean) => void) {
  const report = useEffectEvent(onChange);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => report(entry.isIntersecting), {
      root: scrollingAncestorOf(element),
      rootMargin: "100% 0px",
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      report(false);
    };
  }, [ref]);
}
