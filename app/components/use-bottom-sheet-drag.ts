import { useRef, useState } from "react";

export type SheetPosition = "peek" | "half" | "full";

const SHEET_POSITIONS: SheetPosition[] = ["peek", "half", "full"];
const VIEWPORT_FRACTION_FOR_POSITION = { half: 0.5, full: 0.85 } as const;
const PEEK_HEIGHT_CSS_VARIABLE = "--sheet-peek-height";
const TOP_CLEARANCE_CSS_VARIABLE = "--sheet-top-clearance";
const TAP_MOVEMENT_TOLERANCE_PX = 6;

interface ActiveDrag {
  pointerId: number;
  pointerStartY: number;
  sheetStartHeightPx: number;
  latestHeightPx: number;
  hasMoved: boolean;
  snapHeightsPx: Record<SheetPosition, number>;
}

function cssHeightFor(position: SheetPosition): string {
  return position === "peek"
    ? `var(${PEEK_HEIGHT_CSS_VARIABLE})`
    : `${VIEWPORT_FRACTION_FOR_POSITION[position] * 100}dvh`;
}

function remCssVariableInPx(variableName: string): number {
  const rootStyle = getComputedStyle(document.documentElement);
  return Number.parseFloat(rootStyle.getPropertyValue(variableName)) * Number.parseFloat(rootStyle.fontSize);
}

/** The fully open sheet stops short of the top of the map area, matching the sheet's CSS max-height. */
function measureSnapHeightsPx(sheet: HTMLElement): Record<SheetPosition, number> {
  const mapAreaHeight = sheet.parentElement?.clientHeight ?? window.innerHeight;
  return {
    peek: remCssVariableInPx(PEEK_HEIGHT_CSS_VARIABLE),
    half: window.innerHeight * VIEWPORT_FRACTION_FOR_POSITION.half,
    full: Math.min(
      window.innerHeight * VIEWPORT_FRACTION_FOR_POSITION.full,
      mapAreaHeight - remCssVariableInPx(TOP_CLEARANCE_CSS_VARIABLE),
    ),
  };
}

function nearestPosition(heightPx: number, snapHeightsPx: Record<SheetPosition, number>): SheetPosition {
  return SHEET_POSITIONS.reduce((nearest, candidate) =>
    Math.abs(snapHeightsPx[candidate] - heightPx) < Math.abs(snapHeightsPx[nearest] - heightPx) ? candidate : nearest,
  );
}

function nextPosition(position: SheetPosition): SheetPosition {
  return SHEET_POSITIONS[(SHEET_POSITIONS.indexOf(position) + 1) % SHEET_POSITIONS.length];
}

/**
 * Drag, tap or press Enter on the handle to move a bottom sheet between its snap positions.
 * Returns the sheet's position, its CSS height and the props for the handle.
 */
export function useBottomSheetDrag(initialPosition: SheetPosition = "peek") {
  const activeDragRef = useRef<ActiveDrag | null>(null);
  const suppressNextClickRef = useRef(false);
  const [position, setPosition] = useState<SheetPosition>(initialPosition);
  const [dragHeightPx, setDragHeightPx] = useState<number | null>(null);

  function startDrag(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (activeDragRef.current) return;
    const sheet = event.currentTarget.parentElement;
    if (!sheet) return;
    suppressNextClickRef.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    const sheetHeightPx = sheet.getBoundingClientRect().height;
    activeDragRef.current = {
      pointerId: event.pointerId,
      pointerStartY: event.clientY,
      sheetStartHeightPx: sheetHeightPx,
      latestHeightPx: sheetHeightPx,
      hasMoved: false,
      snapHeightsPx: measureSnapHeightsPx(sheet),
    };
  }

  function continueDrag(event: React.PointerEvent<HTMLElement>) {
    const drag = activeDragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const distanceDraggedUp = drag.pointerStartY - event.clientY;
    if (Math.abs(distanceDraggedUp) > TAP_MOVEMENT_TOLERANCE_PX) drag.hasMoved = true;
    if (!drag.hasMoved) return;
    const { peek, full } = drag.snapHeightsPx;
    drag.latestHeightPx = Math.min(full, Math.max(peek, drag.sheetStartHeightPx + distanceDraggedUp));
    setDragHeightPx(drag.latestHeightPx);
  }

  function finishDrag(event: React.PointerEvent<HTMLElement>) {
    const drag = activeDragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    activeDragRef.current = null;
    setDragHeightPx(null);
    if (!drag.hasMoved) return;
    // A drag can still trigger a synthetic click on pointerup; suppress that one without blocking later activations.
    suppressNextClickRef.current = true;
    setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 0);
    setPosition(nearestPosition(drag.latestHeightPx, drag.snapHeightsPx));
  }

  function cancelDrag(event: React.PointerEvent<HTMLElement>) {
    const drag = activeDragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    activeDragRef.current = null;
    setDragHeightPx(null);
  }

  function handleClick() {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    setPosition(nextPosition);
  }

  return {
    position,
    isDragging: dragHeightPx !== null,
    sheetHeight: dragHeightPx === null ? cssHeightFor(position) : `${dragHeightPx}px`,
    handleProps: {
      onPointerDown: startDrag,
      onPointerMove: continueDrag,
      onPointerUp: finishDrag,
      onPointerCancel: cancelDrag,
      onClick: handleClick,
    },
  };
}
