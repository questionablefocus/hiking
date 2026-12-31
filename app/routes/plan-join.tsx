import { data, Form, redirect, useLoaderData } from "react-router";

import { TextLink } from "~/components/TextLink";
import { TextPage } from "~/components/TextPage";
import { displayName, MOST_COLLABORATORS, planPersonOf } from "~/lib/plan-people";
import { checkInvite, joinPlan } from "~/lib/plan-sharing.server";
import { findStoredPlan } from "~/lib/saved-plans.server";
import { requireSignInToPlan } from "~/lib/sign-in-to-plan.server";
import { requireSignedInPostFromThisSite } from "~/lib/signed-in-post.server";
import { tripTitleOf } from "~/lib/trip-summary";

import type { Route } from "./+types/plan-join";

export function meta(): Route.MetaDescriptors {
  return [{ title: "Join a plan · Hiking" }, { name: "robots", content: "noindex, nofollow" }];
}

const PERSONAL = { "Cache-Control": "private, no-store" };

/**
 * An owner's "invite to edit" link (PLAN A10c). Someone signed out signs in first and comes back here. It asks before
 * joining: joining means editing the owner's plan with them, which isn't the same as saving a copy of your own, so the
 * page says which is which. The owner, or someone already on the plan, goes straight to its editor. Where signing in
 * is off, nobody can join anything.
 */
export async function loader({ params, request, context }: Route.LoaderArgs) {
  const session = await requireSignInToPlan(request, context);
  if (!session) throw data(null, { status: 404 });
  const invite = await checkInvite(params.id, params.token, session.accountId);
  if (invite.outcome === "already-on-it") throw redirect(`/plans/${params.id}/edit`, { headers: PERSONAL });
  const stored = invite.outcome === "not-valid" ? null : await findStoredPlan(params.id);
  const title = stored && tripTitleOf(stored.plan.inputs.days.length, stored.plan.route.name);
  return data({ id: params.id, invite, title }, { headers: PERSONAL });
}

export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

/** "Join and edit": joins the plan, if the link still invites them, and opens its editor. */
export async function action({ params, request, context }: Route.ActionArgs) {
  const session = requireSignedInPostFromThisSite(request, context);
  if (!(await joinPlan(params.id, params.token, planPersonOf(session)))) {
    throw redirect(`/plans/${params.id}/join/${params.token}`);
  }
  return redirect(`/plans/${params.id}/edit`);
}

const PRIMARY_BUTTON_CLASS_NAME =
  "flex min-h-11 w-full items-center justify-center rounded-lg bg-accent-700 px-4 font-semibold text-white hover:bg-accent-800";
const SECONDARY_BUTTON_CLASS_NAME =
  "flex min-h-11 w-full items-center justify-center rounded-lg border border-stone-300 px-4 font-semibold text-stone-800 hover:bg-stone-100";

export default function JoinPlan() {
  const { id, invite, title } = useLoaderData<typeof loader>();
  if (invite.outcome === "not-valid" || !title) {
    return (
      <TextPage>
        <h2 className="text-2xl font-bold text-stone-900">This invite link doesn&apos;t work any more</h2>
        <p>Its plan&apos;s owner may have turned it off or made a new one. Ask them for the new link.</p>
        <p>
          <TextLink href="/">Find a route to plan a trip on</TextLink>
        </p>
      </TextPage>
    );
  }
  const owner = displayName(invite.ownerName);
  if (invite.outcome === "full") {
    return (
      <TextPage>
        <h2 className="text-2xl font-bold text-stone-900">{`${owner}'s plan is full`}</h2>
        <p>{`A plan can be shared with ${MOST_COLLABORATORS} people, and this one has as many as it can take.`}</p>
        <p>
          <TextLink href={`/plans/${id}`}>See the plan</TextLink>
        </p>
      </TextPage>
    );
  }
  return (
    <TextPage>
      <h2 className="text-2xl font-bold text-stone-900">{`${owner} invited you to plan with them`}</h2>
      <p className="font-semibold text-stone-900">{title}</p>
      <p>
        Join to edit the plan together: everyone on it sees each other&apos;s changes, and it&apos;s listed under Shared
        with me in your My plans.
      </p>
      <Form method="post">
        <button type="submit" className={PRIMARY_BUTTON_CLASS_NAME}>
          Join and edit
        </button>
      </Form>
      <p>Or make a copy of your own, which only you change:</p>
      <Form method="post" action={`/plans/${id}`}>
        <input type="hidden" name="intent" value="save-copy" />
        <button type="submit" className={SECONDARY_BUTTON_CLASS_NAME}>
          Save a copy to My plans instead
        </button>
      </Form>
    </TextPage>
  );
}
