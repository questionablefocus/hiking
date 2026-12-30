/**
 * The frame shared by every map page (home, route, planner, saved plan): the header above a map area holding the
 * route panel and the map.
 *
 * The frame is exactly the screen's height and clips anything that overflows it, so the page itself never scrolls:
 * only the route panel's content does. Clipping, unlike hiding, makes the frame no scroll container at all, so not
 * even focusing an element inside it can scroll it. Printing lets the panel run over pages and leaves out the map.
 */
export const MAP_PAGE_CLASS_NAME = "flex h-dvh flex-col overflow-clip print:h-auto print:overflow-visible";

/** Below the header: the route panel beside (or, on phones, over) the map. */
export const MAP_PAGE_BODY_CLASS_NAME = "relative flex min-h-0 flex-1 print:block";

/** Holds the map, which fills it. */
export const MAP_PANE_CLASS_NAME = "relative min-w-0 flex-1 print:hidden";
