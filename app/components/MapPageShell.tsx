import type { ReactNode } from "react";

import { AppHeader } from "./AppHeader";
import { MAP_PAGE_BODY_CLASS_NAME, MAP_PAGE_CLASS_NAME, MAP_PANE_CLASS_NAME } from "./map-page-layout";
import { RoutePanel } from "./RoutePanel";
import type { SheetPosition } from "./use-bottom-sheet-drag";

/** Shared shell for every map page: the header above the route panel and map pane. */
export function MapPageShell({
  header,
  initialSheetPosition,
  footer,
  panel,
  map,
}: {
  header?: ReactNode;
  initialSheetPosition?: SheetPosition;
  footer?: ReactNode;
  panel: ReactNode;
  map: ReactNode;
}) {
  return (
    <div className={MAP_PAGE_CLASS_NAME}>
      {header ?? <AppHeader />}
      <div className={MAP_PAGE_BODY_CLASS_NAME}>
        <RoutePanel initialSheetPosition={initialSheetPosition} footer={footer}>
          {panel}
        </RoutePanel>
        <main className={MAP_PANE_CLASS_NAME}>{map}</main>
      </div>
    </div>
  );
}
