import { isWithinPlanEditLimit } from "~/lib/plan-edit-limit.server";
import { InvalidPlan, MOST_PLAN_REQUEST_BYTES, parsePlanContent } from "~/lib/saved-plan";
import { planEditing, updatePlan } from "~/lib/saved-plans.server";
import { sessionContext } from "~/lib/session-context";
import { isFromThisSite } from "~/lib/signed-in-post.server";

import type { Route } from "./+types/api.plan";

/** The route's length and its profile's can differ a little. */
const ROUTE_LENGTH_SLACK_KM = 1;

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * Saves changes to a plan at its own link (PLAN A10b): its days and starred places, replaced as a whole. Only its
 * owner, signed in, from hiking's own pages, up to 60 saves a minute (the editor saves a couple of seconds after each
 * change). One row written per save. Answers with the plan's new `updatedAt`.
 */
export async function action({ params, request, context }: Route.ActionArgs) {
  if (request.method !== "PUT") return error(405, "Use PUT to save changes to a plan");
  const session = context.get(sessionContext);
  if (!session) return error(401, "You've been signed out. Sign in again to keep editing.");
  if (!isFromThisSite(request)) return error(403, "Save changes from hiking's own pages");
  const body = await request.text();
  if (body.length > MOST_PLAN_REQUEST_BYTES) return error(413, "That plan is too big to save");
  if (!(await isWithinPlanEditLimit(session.accountId))) {
    return error(429, "Too many changes saved just now. Try again in a minute.");
  }

  let content;
  try {
    content = parsePlanContent(JSON.parse(body));
  } catch (problem) {
    if (problem instanceof InvalidPlan || problem instanceof SyntaxError) return error(400, problem.message);
    throw problem;
  }

  const editing = await planEditing(params.id, session.accountId);
  if (!editing) return error(404, "This plan was deleted, or doesn't exist");
  if (!editing.canEdit) return error(403, "Only the plan's owner can change it");
  if (content.inputs.toKm > editing.routeLengthKm + ROUTE_LENGTH_SLACK_KM) {
    return error(400, "That plan goes beyond the end of the route");
  }

  const updatedAt = await updatePlan(params.id, session.accountId, content);
  if (!updatedAt) return error(404, "This plan was deleted, or doesn't exist");
  return Response.json({ updatedAt });
}
