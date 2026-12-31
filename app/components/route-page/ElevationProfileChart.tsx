import { useEffect, useMemo, useRef, useState } from "react";

import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight } from "~/lib/format";
import { ROUTE_LINE_COLOUR } from "~/lib/route-colours";
import { heightAt } from "~/lib/route-measure";
import type { ElevationProfile } from "~/lib/walking-time";

const CHART_HEIGHT = 160;
const PLOT_INSET = { top: 10, right: 10, bottom: 22, left: 48 };
const DEFAULT_WIDTH = 320;
const HEIGHT_AXIS_STEP_M = 50;
const POINTS_PER_PIXEL = 1.5;
/** Each arrow key press moves this share of the route. */
const KEYBOARD_STEP_SHARE = 0.005;

interface ElevationProfileChartProps {
  profile: ElevationProfile;
  /** The distance along the route to mark, or null for none. */
  highlightDistanceM: number | null;
  /** Called with the distance under the pointer or finger, or null when it leaves the chart. */
  onHighlight: (distanceM: number | null) => void;
  /** A planned trip's days, as distances along the route: shaded alternately, with each night's stop marked. */
  days?: { fromM: number; toM: number }[];
}

/** Night numbers are drawn at least this far apart, so they never run into each other. */
const LEAST_PX_BETWEEN_NIGHT_LABELS = 24;
const NIGHTS_PER_LABEL_CHOICES = [1, 2, 5, 10, 20, 50, 100];

/** How many nights go to each label (and each shaded band) for the days to be told apart at this width. */
function nightsPerLabel(dayCount: number, plotWidthPx: number): number {
  const pxPerDay = plotWidthPx / Math.max(1, dayCount);
  return (
    NIGHTS_PER_LABEL_CHOICES.find((nights) => nights * pxPerDay >= LEAST_PX_BETWEEN_NIGHT_LABELS) ??
    NIGHTS_PER_LABEL_CHOICES.at(-1)!
  );
}

/**
 * A trip's days drawn behind the profile: days shaded alternately, and a numbered line at each night's stop. On a trip
 * with more days than fit (a long trail), only every 2nd, 5th, 10th… night is numbered, and the bands shade that many
 * days at a time.
 */
function DayBands({
  days,
  scale,
  baseline,
}: {
  days: { fromM: number; toM: number }[];
  scale: ChartScale;
  baseline: number;
}) {
  const step = nightsPerLabel(days.length, scale.x(scale.totalM) - scale.x(0));
  return (
    <g data-testid="elevation-profile-days">
      {days.map(({ fromM, toM }, index) => {
        const left = scale.x(Math.min(fromM, toM));
        const right = scale.x(Math.max(fromM, toM));
        const night = index + 1;
        const isLabelled = night % step === 0 && index !== days.length - 1;
        return (
          <g key={`${fromM}-${toM}`}>
            {Math.floor(index / step) % 2 === 1 && (
              <rect
                x={left}
                y={PLOT_INSET.top}
                width={right - left}
                height={baseline - PLOT_INSET.top}
                className="fill-stone-200/60"
              />
            )}
            {isLabelled && (
              <>
                <line
                  x1={scale.x(toM)}
                  x2={scale.x(toM)}
                  y1={PLOT_INSET.top}
                  y2={baseline}
                  className="stroke-stone-800"
                  strokeDasharray="2 2"
                />
                <text
                  x={scale.x(toM)}
                  y={PLOT_INSET.top + 9}
                  textAnchor="middle"
                  className="fill-stone-900 text-[10px] font-semibold"
                >
                  {night}
                </text>
              </>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Tracks an element's width, so the chart can be drawn at its real size. */
function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

interface ChartScale {
  x: (distanceM: number) => number;
  y: (heightM: number) => number;
  totalM: number;
  /** The height axis runs from lowestM to highestM, rounded out to whole steps beyond the profile's own range. */
  lowestM: number;
  highestM: number;
}

function heightRangeOf(elevations: number[]): { minM: number; maxM: number } {
  let minM = Number.POSITIVE_INFINITY;
  let maxM = Number.NEGATIVE_INFINITY;
  for (const heightM of elevations) {
    minM = Math.min(minM, heightM);
    maxM = Math.max(maxM, heightM);
  }
  return { minM, maxM };
}

function chartScale(
  profile: ElevationProfile,
  width: number,
  { minM, maxM }: { minM: number; maxM: number },
): ChartScale {
  const totalM = profile.distances_m.at(-1) || 1;
  const lowestM = Math.floor(minM / HEIGHT_AXIS_STEP_M) * HEIGHT_AXIS_STEP_M;
  const highestM = Math.max(
    lowestM + 2 * HEIGHT_AXIS_STEP_M,
    Math.ceil(maxM / HEIGHT_AXIS_STEP_M) * HEIGHT_AXIS_STEP_M,
  );
  const plotWidth = width - PLOT_INSET.left - PLOT_INSET.right;
  const plotHeight = CHART_HEIGHT - PLOT_INSET.top - PLOT_INSET.bottom;
  return {
    x: (distanceM) => PLOT_INSET.left + (distanceM / totalM) * plotWidth,
    y: (heightM) => PLOT_INSET.top + (1 - (heightM - lowestM) / (highestM - lowestM)) * plotHeight,
    totalM,
    lowestM,
    highestM,
  };
}

/** The outline of the profile as an SVG path, thinned to about as many points as the chart has pixels. */
function profileLine(profile: ElevationProfile, scale: ChartScale, width: number): string {
  const { distances_m: distances, elevations_m: elevations } = profile;
  const step = Math.max(1, Math.floor(distances.length / (width * POINTS_PER_PIXEL)));
  const points: string[] = [];
  for (let index = 0; index < distances.length; index += step) {
    points.push(`${scale.x(distances[index]).toFixed(1)},${scale.y(elevations[index]).toFixed(1)}`);
  }
  points.push(`${scale.x(distances.at(-1)!).toFixed(1)},${scale.y(elevations.at(-1)!).toFixed(1)}`);
  return `M${points.join("L")}`;
}

function highlightReadout(profile: ElevationProfile, distanceM: number, units: DistanceUnits): string {
  return `${formatDistance(distanceM, units)} along: ${formatHeight(heightAt(profile, distanceM), units)}`;
}

/**
 * The route's elevation profile as a small SVG chart. Pointing at it (mouse or finger) or using the arrow keys
 * reports the distance along the route, and the distance given back is marked, so the chart and map stay in step.
 * A transparent range input over the plot does the pointing, so keyboards and screen readers get a native slider.
 */
export function ElevationProfileChart({ profile, highlightDistanceM, onHighlight, days }: ElevationProfileChartProps) {
  const [units] = useDistanceUnits();
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const isPointerDraggingRef = useRef(false);
  const effectiveWidth = width > PLOT_INSET.left + PLOT_INSET.right ? width : DEFAULT_WIDTH;
  const hasSamples = profile.distances_m.length >= 2;
  const geometry = useMemo(() => {
    if (!hasSamples) return null;
    const heightRange = heightRangeOf(profile.elevations_m);
    const scale = chartScale(profile, effectiveWidth, heightRange);
    const line = profileLine(profile, scale, effectiveWidth);
    const baseline = scale.y(scale.lowestM);
    const area = `${line}L${scale.x(scale.totalM)},${baseline}L${scale.x(0)},${baseline}Z`;
    const plotWidth = effectiveWidth - PLOT_INSET.left - PLOT_INSET.right;
    return { heightRange, scale, line, baseline, area, plotWidth };
  }, [hasSamples, profile, effectiveWidth]);

  if (!geometry) return null;
  const {
    heightRange: { minM, maxM },
    scale,
    line,
    baseline,
    area,
    plotWidth,
  } = geometry;
  const label = `Elevation profile, ${formatHeight(minM, units)} to ${formatHeight(maxM, units)} over ${formatDistance(scale.totalM, units)}`;
  const readout = highlightDistanceM === null ? null : highlightReadout(profile, highlightDistanceM, units);

  function distanceUnderPointer(event: React.PointerEvent<HTMLInputElement>): number {
    const { left } = event.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - left) / plotWidth)) * scale.totalM;
  }

  return (
    <div ref={ref} className="space-y-1">
      <div className="relative rounded-md has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-accent-600">
        <svg
          data-testid="elevation-profile"
          aria-hidden="true"
          width={effectiveWidth}
          height={CHART_HEIGHT}
          className="block"
        >
          {days && <DayBands days={days} scale={scale} baseline={baseline} />}
          <path d={area} className="fill-accent-600/15" />
          <path d={line} className="fill-none stroke-accent-700" strokeWidth={1.5} strokeLinejoin="round" />
          <line
            x1={PLOT_INSET.left}
            x2={effectiveWidth - PLOT_INSET.right}
            y1={baseline}
            y2={baseline}
            className="stroke-stone-300"
          />
          {[scale.highestM, scale.lowestM].map((heightM) => (
            <text
              key={heightM}
              x={PLOT_INSET.left - 6}
              y={scale.y(heightM)}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-stone-600 text-[11px]"
            >
              {formatHeight(heightM, units)}
            </text>
          ))}
          {[0, scale.totalM / 2, scale.totalM].map((distanceM, index) => (
            <text
              key={distanceM}
              x={scale.x(distanceM)}
              y={CHART_HEIGHT - 6}
              textAnchor={(["start", "middle", "end"] as const)[index]}
              className="fill-stone-600 text-[11px]"
            >
              {formatDistance(distanceM, units)}
            </text>
          ))}
          {highlightDistanceM !== null && (
            <g data-testid="elevation-profile-highlight">
              <line
                x1={scale.x(highlightDistanceM)}
                x2={scale.x(highlightDistanceM)}
                y1={PLOT_INSET.top}
                y2={baseline}
                className="stroke-stone-900"
                strokeDasharray="3 3"
              />
              <circle
                cx={scale.x(highlightDistanceM)}
                cy={scale.y(heightAt(profile, highlightDistanceM))}
                r={4.5}
                fill={ROUTE_LINE_COLOUR}
                className="stroke-white"
                strokeWidth={2}
              />
            </g>
          )}
        </svg>
        <input
          type="range"
          aria-label={label}
          aria-valuetext={readout ?? "No point chosen"}
          min={0}
          max={Math.round(scale.totalM)}
          step={Math.max(1, Math.round(scale.totalM * KEYBOARD_STEP_SHARE))}
          value={Math.round(highlightDistanceM ?? 0)}
          onChange={(event) => {
            if (!isPointerDraggingRef.current) onHighlight(Number(event.target.value));
          }}
          onPointerDown={(event) => {
            isPointerDraggingRef.current = true;
            onHighlight(distanceUnderPointer(event));
          }}
          onPointerMove={(event) => onHighlight(distanceUnderPointer(event))}
          onPointerUp={() => {
            isPointerDraggingRef.current = false;
          }}
          onPointerCancel={() => {
            isPointerDraggingRef.current = false;
          }}
          onPointerLeave={(event) => {
            isPointerDraggingRef.current = false;
            if (event.pointerType === "mouse") onHighlight(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") onHighlight(null);
          }}
          style={{
            left: PLOT_INSET.left,
            top: PLOT_INSET.top,
            width: plotWidth,
            height: CHART_HEIGHT - PLOT_INSET.top - PLOT_INSET.bottom,
          }}
          className="absolute m-0 cursor-crosshair touch-pan-y appearance-none bg-transparent opacity-0"
        />
      </div>
      <p data-testid="elevation-profile-readout" className="min-h-5 text-sm text-stone-800">
        {readout ?? (
          // On a touchscreen, touching the profile is plain enough; the hint stays for screen readers.
          <span className="pointer-coarse:sr-only">
            Point at the profile, or use the arrow keys, to find that spot on the map.
          </span>
        )}
      </p>
    </div>
  );
}
