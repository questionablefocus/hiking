import { DataSourcesFooter } from "./DataSourcesFooter";
import { type SheetPosition, useBottomSheetDrag } from "./use-bottom-sheet-drag";

type SheetHeightStyle = React.CSSProperties & Record<"--sheet-height", string>;

/**
 * The panel for search results, route details and itineraries.
 * A draggable bottom sheet over the map on small screens, a side panel next to the map from `md` up.
 */
export function RoutePanel({
  children,
  footer,
  initialSheetPosition,
}: {
  children: React.ReactNode;
  /**
   * Kept in view at the panel's foot, below what scrolls: the next step, such as saving a plan. A row of the panel's
   * own layout rather than fixed to the screen, so it stays put when a phone's keyboard opens.
   */
  footer?: React.ReactNode;
  /** Where the bottom sheet starts on small screens. Collapsed unless set. */
  initialSheetPosition?: SheetPosition;
}) {
  const { position, isDragging, sheetHeight, handleProps } = useBottomSheetDrag(initialSheetPosition);
  const sheetHeightStyle: SheetHeightStyle = { "--sheet-height": sheetHeight };

  return (
    <section
      data-testid="route-panel"
      // Tells the map which part of it the sheet covers (COVERS_MAP_ATTRIBUTE in map-overlays.client.ts).
      data-covers-map
      data-sheet-position={position}
      aria-label="Route panel"
      style={sheetHeightStyle}
      className={`absolute inset-x-0 bottom-0 z-10 flex h-(--sheet-height) max-h-[calc(100%-var(--sheet-top-clearance))] flex-col rounded-t-2xl bg-white shadow-[0_-4px_16px_rgba(0,0,0,0.15)] md:static md:h-auto md:max-h-none md:w-96 md:shrink-0 md:rounded-none md:border-r md:border-stone-200 md:shadow-none print:static print:h-auto print:max-h-none print:w-full print:rounded-none print:border-none print:shadow-none ${
        isDragging ? "" : "motion-safe:transition-[height] motion-safe:duration-200 motion-safe:ease-out"
      }`}
    >
      <button
        type="button"
        aria-label={position === "full" ? "Collapse panel" : "Expand panel"}
        aria-expanded={position !== "peek"}
        {...handleProps}
        className="flex h-8 w-full shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing md:hidden print:hidden"
      >
        <span className="h-1.5 w-12 rounded-full bg-stone-300" />
      </button>
      {/* The sheet's only scroll container. Positioned, so absolutely positioned content such as visually hidden
          radio buttons scrolls inside it rather than overflowing the page, and focusing them scrolls the sheet, not
          the page. */}
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain print:overflow-visible">
        {children}
        {/* On screen the map credits the data; a printout leaves the map out, so it carries the credits line. */}
        <div className="hidden print:block">
          <DataSourcesFooter />
        </div>
      </div>
      {footer && <div className="shrink-0 border-t border-stone-200 bg-white px-4 py-2 print:hidden">{footer}</div>}
    </section>
  );
}
