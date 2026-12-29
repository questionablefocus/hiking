import { useMemo, useState } from "react";
import { data, Link, useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { ElevationCredit } from "~/components/ElevationCredit";
import { HikingMap } from "~/components/HikingMap";
import { PlanSummary } from "~/components/planner/PlanSummary";
import { TripExports } from "~/components/planner/TripExports";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import { RoutePanel } from "~/components/RoutePanel";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { useDistanceUnits } from "~/lib/distance-units";
import { formatDate, formatDistance, formatWalkingTime } from "~/lib/format";
import { PLACE_CATEGORY_LABELS, type PlaceAlongRoute } from "~/lib/place-data";
import { findSavedPlan, renderSavedPlan } from "~/lib/saved-plans.server";
import { plannedTripGpx } from "~/lib/trip-gpx";
import { tripOverlayOfDays } from "~/lib/trip-overlay";
import { type DayStats, type StarredPlace, starredByNight } from "~/lib/trip-plan";
import { formatTripSummary, tripTotalsOf } from "~/lib/trip-summary";
import { useRouteLines } from "~/lib/use-route-lines";
import { useRouteProfile } from "~/lib/use-route-profile";

import type { Route } from "./+types/saved-plan";

export async function loader({ params, request }: Route.LoaderArgs) {
  const saved = await findSavedPlan(params.id);
  const rendered = saved ? await renderSavedPlan(saved) : null;
  if (!saved || !rendered) throw data(null, { status: 404 });
  return data(
    {
      id: params.id,
      saved,
      route: rendered.route,
      days: rendered.days,
      pageUrl: new URL(`/plans/${params.id}`, request.url).href,
    },
    { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } },
  );
}

export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

function tripTitle(days: DayStats[], routeName: string): string {
  return `${days.length}-day trip on the ${routeName}`;
}

/** One sentence for link previews: length, walking and the places starred. In km (the server can't know units). */
function tripDescription(days: DayStats[], starred: StarredPlace[]): string {
  const { distanceM, walkingSeconds } = tripTotalsOf(days);
  const facts = `${formatDistance(distanceM, "km")} in ${days.length} days, about ${formatWalkingTime(walkingSeconds)} of walking.`;
  const names = starred.map((place) => place.name ?? PLACE_CATEGORY_LABELS[place.category]);
  return names.length > 0 ? `${facts} Places to consider: ${names.join(", ")}.` : facts;
}

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  if (!loaderData) return [{ title: "Plan not found · Hiking" }];
  const { days, saved, route, pageUrl } = loaderData;
  const title = tripTitle(days, route.name);
  const description = tripDescription(days, saved.starred);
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

/** A starred place's snapshot as a map marker. */
function markerOf(place: StarredPlace): PlaceAlongRoute {
  return { ...place, attributes: place.phone ? { phone: place.phone } : {} };
}

export default function SavedPlan() {
  const { id, saved, route, days, pageUrl } = useLoaderData<typeof loader>();
  const [units] = useDistanceUnits();
  const routesOnMap = useMemo(() => [route], [route]);
  const routeLines = useRouteLines(routesOnMap);
  const routeProfile = useRouteProfile(route.slug);
  const locator = routeProfile?.locator ?? null;
  const starred = useMemo(() => starredByNight(saved.days, saved.starred), [saved]);
  const tripOverlay = useMemo(() => (locator ? tripOverlayOfDays(days, locator) : null), [days, locator]);
  const markers = useMemo(() => saved.starred.map(markerOf), [saved]);
  const profileBands = useMemo(
    () => days.flatMap((day) => (day.kind === "walk" ? [{ fromM: day.fromKm * 1000, toM: day.toKm * 1000 }] : [])),
    [days],
  );
  const title = tripTitle(days, route.name);
  const [highlightDistanceM, setHighlightDistanceM] = useState<number | null>(null);

  return (
    <div className="flex h-dvh flex-col print:h-auto">
      <AppHeader />
      <div className="relative flex min-h-0 flex-1 print:block">
        <RoutePanel initialSheetPosition="half">
          <article className="space-y-5 p-4">
            <header className="space-y-1">
              <p className="text-sm print:hidden">
                <Link
                  to={`/routes/${route.slug}`}
                  className="font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
                >
                  {`← ${route.name}`}
                </Link>
              </p>
              <h2 className="text-2xl font-bold text-stone-900">{title}</h2>
              <p className="text-sm text-stone-700">{formatTripSummary(days, units)}</p>
              <p className="text-sm text-stone-700">{`Saved ${formatDate(saved.createdAt)}`}</p>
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
            {routeProfile && (
              <section aria-label="Elevation profile" className="space-y-2 print:hidden">
                <ElevationProfileChart
                  profile={routeProfile.profile}
                  highlightDistanceM={highlightDistanceM}
                  onHighlight={setHighlightDistanceM}
                  days={profileBands}
                />
                <ElevationCredit />
              </section>
            )}
            <PlanSummary days={days} starred={starred} />
            {routeProfile && locator && (
              <TripExports
                slug={route.slug}
                gpxFor={(form) =>
                  plannedTripGpx({
                    title,
                    pageUrl,
                    days,
                    starred,
                    profile: routeProfile.profile,
                    locator,
                    form,
                    generatedAt: new Date(),
                  })
                }
              />
            )}
          </article>
          <DataSourcesFooter />
        </RoutePanel>
        <main className="relative min-w-0 flex-1 print:hidden">
          <HikingMap
            focusBounds={route.bbox}
            routeLines={routeLines}
            highlightedPosition={locator && highlightDistanceM !== null ? locator.positionAt(highlightDistanceM) : null}
            onRoutePointed={(position) =>
              setHighlightDistanceM(locator && position ? locator.distanceNearest(position) : null)
            }
            places={markers}
            tripOverlay={tripOverlay}
          />
        </main>
      </div>
    </div>
  );
}
