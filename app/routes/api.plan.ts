import { isWithinPlanEditLimit } from "~/lib/plan-edit-limit.server";
import { planPersonOf } from "~/lib/plan-people";
import { planError as error, readPlanRequest } from "~/lib/plan-request.server";
import { parsePlanChanges } from "~/lib/saved-plan";
import { updatePlan } from "~/lib/saved-plans.server";
import { sessionContext } from "~/lib/session-context";
import { isFromThisSite } from "~/lib/signed-in-post.server";

import type { Route } from "./+types/api.plan";

/** Why a plan's changes weren't saved, as an answer for its editor. */
const REFUSALS = {
  gone: [404, "This plan was deleted, or doesn't exist"],
  "not-editor": [403, "Only the plan's owner, and the people they've invited, can change it"],
  shared: [
    409,
    "Someone has joined this plan, so it's edited together now. Reload to see it as they do; your last changes here aren't saved.",
  ],
  "changed-elsewhere": [
    409,
    "Someone changed this plan meanwhile (or you did, in another tab). Reload to see the latest; your last changes here aren't saved.",
  ],
  "beyond-route": [400, "That plan goes beyond the end of the route"],
} as const;

/**
 * Saves changes to a plan at its own link (PLAN A10b): its days and starred places, replaced as a whole, if they were
 * made to its latest save. Only its owner and the people they've invited (PLAN A10c), signed in, from hiking's own pages, up to 60 saves a minute (the editor saves
 * a couple of seconds after each change). One row written, and no other read, per save. Answers with the plan's new
 * `updatedAt`, for the editor's next save.
 */
export async function action({ params, request, context }: Route.ActionArgs) {
  if (request.method !== "PUT") return error(405, "Use PUT to save changes to a plan", { Allow: "PUT" });
  const session = context.get(sessionContext);
  if (!session) return error(401, "You've been signed out, so your changes can't be saved.");
  if (!isFromThisSite(request)) return error(403, "Save changes from hiking's own pages");
  if (!(await isWithinPlanEditLimit(session.accountId))) {
    return error(429, "Too many changes saved just now. Trying again shortly.");
  }
  const changes = await readPlanRequest(request, parsePlanChanges);
  if (changes instanceof Response) return changes;

  const outcome = await updatePlan(params.id, planPersonOf(session), changes);
  if ("refused" in outcome) {
    const [status, message] = REFUSALS[outcome.refused];
    return error(status, message);
  }
  return Response.json({ updatedAt: outcome.updatedAt });
}
