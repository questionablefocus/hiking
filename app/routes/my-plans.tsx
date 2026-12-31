import { Link, redirect, useLoaderData } from "react-router";

import { TextLink } from "~/components/TextLink";
import { TextPage } from "~/components/TextPage";
import { signInPath } from "~/lib/account";
import { useDistanceUnits } from "~/lib/distance-units";
import { formatDate, formatDistance } from "~/lib/format";
import { MOST_OWNED_PLANS_LISTED, type OwnedPlan, plansOwnedBy } from "~/lib/saved-plans.server";
import { sessionContext } from "~/lib/session-context";
import { tripTitleOf } from "~/lib/trip-summary";

import type { Route } from "./+types/my-plans";

export function meta(): Route.MetaDescriptors {
  return [{ title: "My plans · Hiking" }, { name: "robots", content: "noindex, nofollow" }];
}

/** The signed-in person's saved plans. Signed out, it's a sign-in that comes back here. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext);
  if (!session) {
    throw redirect(signInPath(new URL(request.url).pathname), { headers: { "Cache-Control": "no-store" } });
  }
  return { plans: await plansOwnedBy(session.accountId), mostListed: MOST_OWNED_PLANS_LISTED };
}

function OwnedPlanLink({ plan }: { plan: OwnedPlan }) {
  const [units] = useDistanceUnits();
  return (
    <Link
      to={`/plans/${plan.id}`}
      className="block px-4 py-3 hover:bg-stone-50 focus-visible:bg-stone-50 focus-visible:outline-none"
    >
      <span className="block font-semibold text-stone-900">{tripTitleOf(plan.dayCount, plan.routeName)}</span>
      <span className="block text-sm text-stone-700">
        {`${formatDistance(plan.distanceKm * 1000, units)} · saved ${formatDate(plan.updatedAt)}`}
      </span>
    </Link>
  );
}

export default function MyPlans() {
  const { plans, mostListed } = useLoaderData<typeof loader>();
  return (
    <TextPage>
      <p>
        <TextLink href="/">← Back to the map</TextLink>
      </p>
      <h2 className="text-2xl font-bold text-stone-900">My plans</h2>
      {plans.length === 0 ? (
        <p>No plans yet. Plan a trip from any route&apos;s page and save it while signed in, and it&apos;ll be here.</p>
      ) : (
        <ul aria-label="My plans" className="-mx-4 divide-y divide-stone-200">
          {plans.map((plan) => (
            <li key={plan.id}>
              <OwnedPlanLink plan={plan} />
            </li>
          ))}
        </ul>
      )}
      {plans.length === mostListed && (
        <p className="text-sm text-stone-700">{`These are your ${mostListed} newest plans.`}</p>
      )}
    </TextPage>
  );
}
