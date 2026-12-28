import type { LengthShare } from "~/lib/route-data";

const MOST_ROWS_SHOWN = 5;
const OTHER = "Other";

/** The biggest shares, largest first, with any beyond the first few added together as "Other". */
function largestShares(shares: LengthShare): [string, number][] {
  const sorted = Object.entries(shares).toSorted(([, a], [, b]) => b - a);
  if (sorted.length <= MOST_ROWS_SHOWN + 1) return sorted;
  const otherPercent = sorted.slice(MOST_ROWS_SHOWN).reduce((total, [, percent]) => total + percent, 0);
  return [...sorted.slice(0, MOST_ROWS_SHOWN), [OTHER, otherPercent]];
}

/** How much of the route has each value of an OSM tag (difficulty or surface), as labelled bars. */
export function LengthShareBreakdown({
  title,
  shares,
  labelFor,
}: {
  title: string;
  shares: LengthShare;
  labelFor: (tagValue: string) => string;
}) {
  const rows = largestShares(shares).filter(([, percent]) => percent >= 0.5);
  if (rows.length === 0) return null;

  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="font-semibold text-stone-900">{title}</h3>
      <ul className="space-y-1.5">
        {rows.map(([tagValue, percent]) => (
          <li key={tagValue} className="text-sm">
            <div className="flex justify-between gap-2 text-stone-800">
              <span>{tagValue === OTHER ? OTHER : labelFor(tagValue)}</span>
              <span className="font-semibold tabular-nums">{`${Math.round(percent)}%`}</span>
            </div>
            <div className="mt-0.5 h-2 rounded-full bg-stone-200" aria-hidden="true">
              <div className="h-2 rounded-full bg-accent-600" style={{ width: `${percent}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
