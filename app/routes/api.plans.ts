import { isWithinPlanCreationLimit } from "~/lib/plan-creation-limit.server";
import { findRouteById } from "~/lib/routes.server";
import { InvalidPlan, MOST_PLAN_REQUEST_BYTES, parseSavePlanRequest } from "~/lib/saved-plan";
import { savePlan } from "~/lib/saved-plans.server";
import { sessionContext } from "~/lib/session-context";
import { isHumanVerified } from "~/lib/turnstile.server";

import type { Route } from "./+types/api.plans";

/** The route's length and its profile's can differ a little. */
const ROUTE_LENGTH_SLACK_KM = 1;

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * Saves a trip plan and returns its share link. Needs a Turnstile token, and allows a few saves a minute from one
 * IP address. Saved by someone signed in, it belongs to their account, for "My plans".
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return error(405, "Use POST to save a plan");
  const body = await request.text();
  if (body.length > MOST_PLAN_REQUEST_BYTES) return error(413, "That plan is too big to save");

  const remoteIp = request.headers.get("CF-Connecting-IP");
  if (!(await isWithinPlanCreationLimit({ ip: remoteIp })))
    return error(429, "Too many plans saved from here just now. Try again in a minute.");

  let savePlanRequest;
  try {
    savePlanRequest = parseSavePlanRequest(JSON.parse(body));
  } catch (problem) {
    if (problem instanceof InvalidPlan || problem instanceof SyntaxError) return error(400, problem.message);
    throw problem;
  }

  if (!(await isHumanVerified(savePlanRequest.turnstileToken, remoteIp))) {
    return error(403, "We couldn't check you're not a robot. Please try again.");
  }
  const route = await findRouteById(savePlanRequest.routeId);
  if (!route) return error(404, "That route doesn't exist");
  if (savePlanRequest.inputs.toKm > route.distanceM / 1000 + ROUTE_LENGTH_SLACK_KM) {
    return error(400, "That plan goes beyond the end of the route");
  }

  const id = await savePlan(savePlanRequest, route, context.get(sessionContext)?.accountId ?? null);
  return Response.json({ id, url: new URL(`/plans/${id}`, request.url).href }, { status: 201 });
}
