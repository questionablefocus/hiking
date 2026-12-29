import { useMemo, useState } from "react";
import { data, Link, useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { ElevationCredit } from "~/components/ElevationCredit";
import { HikingMap } from "~/components/HikingMap";
import { TripExports } from "~/components/planner/TripExports";
import { TripItinerary } from "~/components/planner/TripItinerary";
import { RoutePanel } from "~/components/RoutePanel";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { formatDate, formatDistance, formatWalkingTime } from "~/lib/format";
import { PLACE_CATEGORY_LABELS } from "~/lib/place-data";
import { findSavedPlan, renderSavedPlan } from "~/lib/saved-plans.server";
import { tripGpx } from "~/lib/trip-gpx";
import { tripOverlayOf } from "~/lib/trip-overlay";
import type { TripPlan, WalkingDay } from "~/lib/trip-planner";
import { useRouteLines } from "~/lib/use-route-lines";
import { useRouteProfile } from "~/lib/use-route-profile";

import type { Route } from "./+types/saved-plan";

const PLAN_ID = /^[A-Za-z0-9_-]{22}$/;

export async function loader({ params, request }: Route.LoaderArgs) {
  const saved = PLAN_ID.test(params.id) ? await findSavedPlan(params.id) : null;
  const rendered = saved ? await renderSavedPlan(saved) : null;
  if (!saved || !rendered) throw data(null, { status: 404 });
  return data(
    {
      id: params.id,
      savedAt: saved.createdAt,
      route: rendered.route,
      plan: rendered.plan,
      pageUrl: new URL(`/plans/${params.id}`, request.url).href,
    },
    { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } },
  );
}

export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

function tripTitle(plan: TripPlan, routeName: string): string {
  return `${plan.days.length}-day trip on the ${routeName}`;
}

/** One sentence for link previews: length, walking and where the nights are. In km (the server can't know units). */
function tripDescription(plan: TripPlan): string {
  const nights = plan.days
    .filter((day): day is WalkingDay => day.kind === "walk" && day.overnight !== null)
    .map((day) => day.overnight!.place.name ?? PLACE_CATEGORY_LABELS[day.overnight!.place.category]);
  const facts = `${formatDistance(plan.distanceM, "km")} in ${plan.days.length} days, about ${formatWalkingTime(plan.walkingSeconds)} of walking.`;
  return nights.length > 0 ? `${facts} Nights at ${nights.join(", ")}.` : facts;
}

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  if (!loaderData) return [{ title: "Plan not found · Hiking" }];
  const { plan, route, pageUrl } = loaderData;
  const title = tripTitle(plan, route.name);
  const description = tripDescription(plan);
  return [
    { title: `${title} · Hiking` },
    { name: "description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: "Hiking" },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: pageUrl },
    { tagName: "link", rel: "canonical", href: pageUrl },
  ];
}

function CopyLinkButton({ url }: { url: string }) {
  const [isCopied, setIsCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard.writeText(url).then(() => setIsCopied(true))}
      className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-stone-300 px-3 font-semibold text-stone-800 hover:bg-stone-100"
    >
      {isCopied ? "Link copied" : "Copy link"}
    </button>
  );
}

export default function SavedPlan() {
  const { id, savedAt, route, plan, pageUrl } = useLoaderData<typeof loader>();
  const routesOnMap = useMemo(() => [route], [route]);
  const routeLines = useRouteLines(routesOnMap);
  const routeProfile = useRouteProfile(route.slug);
  const tripOverlay = useMemo(
    () => (routeProfile?.locator ? tripOverlayOf(plan, routeProfile.locator) : null),
    [plan, routeProfile],
  );

  return (
    <div className="flex h-dvh flex-col print:h-auto">
      <AppHeader />
      <div className="relative flex min-h-0 flex-1 print:block">
        <RoutePanel initialSheetPosition="half">
          <article className="space-y-5 p-4">
            <header className="space-y-1">
              <p className="text-sm">
                <Link
                  to={`/routes/${route.slug}`}
                  className="font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
                >
                  {`← ${route.name}`}
                </Link>
              </p>
              <h2 className="text-2xl font-bold text-stone-900">{tripTitle(plan, route.name)}</h2>
              <p className="text-sm text-stone-700">{`Saved ${formatDate(savedAt)}`}</p>
            </header>
            <div className="flex gap-2 print:hidden">
              <CopyLinkButton url={pageUrl} />
              <Link
                to={`/routes/${route.slug}/plan?from=${id}`}
                className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-accent-700 px-3 font-semibold text-white hover:bg-accent-800"
              >
                Edit a copy
              </Link>
            </div>
            <TripItinerary plan={plan} profile={routeProfile?.profile ?? null} />
            {routeProfile?.locator && (
              <TripExports
                slug={route.slug}
                gpxFor={(form) =>
                  tripGpx({
                    title: tripTitle(plan, route.name),
                    pageUrl,
                    plan,
                    profile: routeProfile.profile,
                    locator: routeProfile.locator!,
                    form,
                    generatedAt: new Date(),
                  })
                }
              />
            )}
            <ElevationCredit />
          </article>
          <DataSourcesFooter />
        </RoutePanel>
        <main className="relative min-w-0 flex-1 print:hidden">
          <HikingMap focusBounds={route.bbox} routeLines={routeLines} tripOverlay={tripOverlay} />
        </main>
      </div>
    </div>
  );
}
