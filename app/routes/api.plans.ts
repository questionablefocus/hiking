import { mustSignInToPlan } from "~/lib/auth.server";
import { isWithinPlanCreationLimit, type PlanCreator } from "~/lib/plan-creation-limit.server";
import { findRouteById } from "~/lib/routes.server";
import { InvalidPlan, MOST_PLAN_REQUEST_BYTES, parseSavePlanRequest, type SavePlanRequest } from "~/lib/saved-plan";
import { savePlan } from "~/lib/saved-plans.server";
import { sessionContext } from "~/lib/session-context";
import { isFromThisSite } from "~/lib/signed-in-post.server";
import { isHumanVerified } from "~/lib/turnstile.server";

import type { Route } from "./+types/api.plans";

/** The route's length and its profile's can differ a little. */
const ROUTE_LENGTH_SLACK_KM = 1;

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * Who's saving, or why they can't: a signed-in person, from hiking's own pages; or, only where signing in is off
 * (production until go-live), someone signed out, who must pass a Turnstile check.
 */
async function creatorOf(request: Request, context: Route.ActionArgs["context"]): Promise<PlanCreator | Response> {
  const session = context.get(sessionContext);
  if (await mustSignInToPlan(session)) return error(401, "Sign in to save a plan");
  if (!session) return { ip: request.headers.get("CF-Connecting-IP") };
  return isFromThisSite(request) ? { accountId: session.accountId } : error(403, "Save plans from hiking's own pages");
}

/** Whether the saver needn't prove they're human: an account never does (its rate limit stands in), anyone else by Turnstile. */
async function passesRobotCheck(creator: PlanCreator, { turnstileToken }: SavePlanRequest): Promise<boolean> {
  if ("accountId" in creator) return true;
  return turnstileToken !== null && isHumanVerified(turnstileToken, creator.ip);
}

/**
 * Saves a trip plan and returns its share link. Where signing in is on, only a signed-in person can save, and the plan
 * belongs to their account, for "My plans". Where it's off, anyone can, after a Turnstile check. Either way, a few
 * saves a minute.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return error(405, "Use POST to save a plan");
  const creator = await creatorOf(request, context);
  if (creator instanceof Response) return creator;
  const body = await request.text();
  if (body.length > MOST_PLAN_REQUEST_BYTES) return error(413, "That plan is too big to save");
  if (!(await isWithinPlanCreationLimit(creator)))
    return error(429, "Too many plans saved from here just now. Try again in a minute.");

  let savePlanRequest;
  try {
    savePlanRequest = parseSavePlanRequest(JSON.parse(body));
  } catch (problem) {
    if (problem instanceof InvalidPlan || problem instanceof SyntaxError) return error(400, problem.message);
    throw problem;
  }

  if (!(await passesRobotCheck(creator, savePlanRequest))) {
    return error(403, "We couldn't check you're not a robot. Please try again.");
  }
  const route = await findRouteById(savePlanRequest.routeId);
  if (!route) return error(404, "That route doesn't exist");
  if (savePlanRequest.inputs.toKm > route.distanceM / 1000 + ROUTE_LENGTH_SLACK_KM) {
    return error(400, "That plan goes beyond the end of the route");
  }

  const id = await savePlan(savePlanRequest, route, "accountId" in creator ? creator.accountId : null);
  return Response.json({ id, url: new URL(`/plans/${id}`, request.url).href }, { status: 201 });
}
