import { useRef, useState } from "react";

export type SheetPosition = "peek" | "half" | "full";

const SHEET_POSITIONS: SheetPosition[] = ["peek", "half", "full"];
const VIEWPORT_FRACTION_FOR_POSITION = { half: 0.5, full: 0.85 } as const;
const PEEK_HEIGHT_CSS_VARIABLE = "--sheet-peek-height";
const TAP_MOVEMENT_TOLERANCE_PX = 6;

interface ActiveDrag {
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

function measureSnapHeightsPx(): Record<SheetPosition, number> {
  const rootStyle = getComputedStyle(document.documentElement);
  const peekHeightRem = Number.parseFloat(rootStyle.getPropertyValue(PEEK_HEIGHT_CSS_VARIABLE));
  return {
    peek: peekHeightRem * Number.parseFloat(rootStyle.fontSize),
    half: window.innerHeight * VIEWPORT_FRACTION_FOR_POSITION.half,
    full: window.innerHeight * VIEWPORT_FRACTION_FOR_POSITION.full,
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
export function useBottomSheetDrag() {
  const activeDragRef = useRef<ActiveDrag | null>(null);
  const [position, setPosition] = useState<SheetPosition>("peek");
  const [dragHeightPx, setDragHeightPx] = useState<number | null>(null);

  function startDrag(event: React.PointerEvent<HTMLElement>) {
    const sheet = event.currentTarget.parentElement;
    if (!sheet) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const sheetHeightPx = sheet.getBoundingClientRect().height;
    activeDragRef.current = {
      pointerStartY: event.clientY,
      sheetStartHeightPx: sheetHeightPx,
      latestHeightPx: sheetHeightPx,
      hasMoved: false,
      snapHeightsPx: measureSnapHeightsPx(),
    };
  }

  function continueDrag(event: React.PointerEvent<HTMLElement>) {
    const drag = activeDragRef.current;
    if (!drag) return;
    const distanceDraggedUp = drag.pointerStartY - event.clientY;
    if (Math.abs(distanceDraggedUp) > TAP_MOVEMENT_TOLERANCE_PX) drag.hasMoved = true;
    if (!drag.hasMoved) return;
    const { peek, full } = drag.snapHeightsPx;
    drag.latestHeightPx = Math.min(full, Math.max(peek, drag.sheetStartHeightPx + distanceDraggedUp));
    setDragHeightPx(drag.latestHeightPx);
  }

  function finishDrag() {
    const drag = activeDragRef.current;
    activeDragRef.current = null;
    setDragHeightPx(null);
    if (!drag) return;
    setPosition(drag.hasMoved ? nearestPosition(drag.latestHeightPx, drag.snapHeightsPx) : nextPosition(position));
  }

  function cancelDrag() {
    activeDragRef.current = null;
    setDragHeightPx(null);
  }

  function moveToNextPositionOnEnterOrSpace(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    setPosition(nextPosition(position));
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
      onKeyDown: moveToNextPositionOnEnterOrSpace,
    },
  };
}
