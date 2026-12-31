import { RouteList, RouteListLink } from "~/components/RouteList";
import type { StageSummary } from "~/lib/route-data";

function sectionCount(count: number): string {
  return count === 1 ? "1 section" : `${count} sections`;
}

/**
 * A route's stages in walking order. A stage with sections inside it (smaller routes of its own, such as the
 * Three Choirs Way's sections within its three legs) shows them behind a disclosure, so the list stays one level.
 */
/** Under its fold's title (FoldedRouteSection), which `title` names the list after. */
export function StageList({ title, stages }: { title: string; stages: StageSummary[] }) {
  if (stages.length === 0) return null;
  return (
    <section className="-mx-4">
      <ul aria-label={title} className="divide-y divide-stone-200">
        {stages.map((stage) => (
          <li key={stage.slug}>
            <RouteListLink route={stage} walkingEstimate="hours" />
            {stage.sections.length > 0 && (
              <details className="px-4 pb-3">
                <summary className="cursor-pointer text-sm font-medium text-accent-700 hover:text-accent-800">
                  {sectionCount(stage.sections.length)}
                </summary>
                <div className="-mx-4 mt-1 border-l-2 border-stone-200 pl-2">
                  <RouteList routes={stage.sections} label={`Sections of ${stage.name}`} walkingEstimate="hours" />
                </div>
              </details>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
