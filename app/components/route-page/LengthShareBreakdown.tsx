import type { LengthShare } from "~/lib/route-data";

const MOST_TAGGED_ROWS_SHOWN = 5;
const OTHER_KEY = "\0other";
const OTHER_LABEL = "Other";
/** The share of the route with no value for the tag (`unknown` in the import's breakdowns). */
const NOT_RECORDED = "unknown";
/** A breakdown that leaves more than this share of the route unrecorded says too little to be worth showing. */
const MOST_NOT_RECORDED_PERCENT = 50;

/** A tag value and its share of the route's length, in percent. */
type ShareRow = [tagValue: string, percent: number];

function largestFirst(rows: ShareRow[]): ShareRow[] {
  return rows.toSorted(([, a], [, b]) => b - a);
}

/**
 * The rows to show: the biggest tagged values, largest first, with the unrecorded share in its place among them,
 * and any tagged values beyond the first few added together as "Other" at the end.
 */
function breakdownRows(shares: LengthShare): ShareRow[] {
  const { [NOT_RECORDED]: notRecordedPercent, ...tagged } = shares;
  const taggedRows = largestFirst(Object.entries(tagged));
  const notRecordedRows: ShareRow[] = notRecordedPercent === undefined ? [] : [[NOT_RECORDED, notRecordedPercent]];
  if (taggedRows.length <= MOST_TAGGED_ROWS_SHOWN + 1) return largestFirst([...taggedRows, ...notRecordedRows]);

  const otherPercent = taggedRows.slice(MOST_TAGGED_ROWS_SHOWN).reduce((total, [, percent]) => total + percent, 0);
  return [
    ...largestFirst([...taggedRows.slice(0, MOST_TAGGED_ROWS_SHOWN), ...notRecordedRows]),
    [OTHER_KEY, otherPercent],
  ];
}

/** The rows worth showing: none when the tag is missing from more than half of the route, or nothing's left. */
export function shownBreakdownRows(shares: LengthShare): ShareRow[] {
  if ((shares[NOT_RECORDED] ?? 0) > MOST_NOT_RECORDED_PERCENT) return [];
  return breakdownRows(shares).filter(([, percent]) => percent >= 0.5);
}

/**
 * How much of the route has each value of an OSM tag (difficulty or surface), as labelled bars. Nothing when there
 * are no rows worth showing (shownBreakdownRows).
 */
export function LengthShareBreakdown({
  title,
  shares,
  labelFor,
}: {
  title: string;
  shares: LengthShare;
  labelFor: (tagValue: string) => string;
}) {
  const rows = shownBreakdownRows(shares);
  if (rows.length === 0) return null;

  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="font-semibold text-stone-900">{title}</h3>
      <ul className="space-y-1.5">
        {rows.map(([tagValue, percent]) => {
          const clampedPercent = Math.min(100, Math.max(0, percent));
          return (
            <li key={tagValue} className="text-sm">
              <div className="flex justify-between gap-2 text-stone-800">
                <span>{tagValue === OTHER_KEY ? OTHER_LABEL : labelFor(tagValue)}</span>
                <span className="font-semibold tabular-nums">{`${Math.round(clampedPercent)}%`}</span>
              </div>
              <div className="mt-0.5 h-2 rounded-full bg-stone-200" aria-hidden="true">
                <div className="h-2 rounded-full bg-accent-600" style={{ width: `${clampedPercent}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
