import { isSignInOn } from "~/lib/auth.server";
import { isWithinPlanCreationLimit } from "~/lib/plan-creation-limit.server";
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
 * Who's saving: a signed-in account, or, only where signing in is off (production until go-live), someone signed out,
 * who must pass a Turnstile check. Each is allowed a few saves a minute.
 */
type Saver = { accountId: string } | { ip: string | null };

/** Whether this saver's plan can be kept: an account always (it's limited by its rate), anyone else once Turnstile agrees. */
async function isTrusted(saver: Saver, savePlanRequest: SavePlanRequest): Promise<boolean> {
  if ("accountId" in saver) return true;
  return savePlanRequest.turnstileToken !== null && isHumanVerified(savePlanRequest.turnstileToken, saver.ip);
}

/**
 * Saves a trip plan and returns its share link. Where signing in is on, only a signed-in person can save, from
 * hiking's own pages, and the plan belongs to their account, for "My plans". Where it's off, anyone can, after a
 * Turnstile check.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return error(405, "Use POST to save a plan");
  const session = context.get(sessionContext);
  if (session && !isFromThisSite(request)) return error(403, "Save plans from hiking's own pages");
  if (!session && (await isSignInOn())) return error(401, "Sign in to save a plan");
  const body = await request.text();
  if (body.length > MOST_PLAN_REQUEST_BYTES) return error(413, "That plan is too big to save");

  const saver: Saver = session ? { accountId: session.accountId } : { ip: request.headers.get("CF-Connecting-IP") };
  if (!(await isWithinPlanCreationLimit(saver)))
    return error(429, "Too many plans saved from here just now. Try again in a minute.");

  let savePlanRequest;
  try {
    savePlanRequest = parseSavePlanRequest(JSON.parse(body));
  } catch (problem) {
    if (problem instanceof InvalidPlan || problem instanceof SyntaxError) return error(400, problem.message);
    throw problem;
  }

  if (!(await isTrusted(saver, savePlanRequest))) {
    return error(403, "We couldn't check you're not a robot. Please try again.");
  }
  const route = await findRouteById(savePlanRequest.routeId);
  if (!route) return error(404, "That route doesn't exist");
  if (savePlanRequest.inputs.toKm > route.distanceM / 1000 + ROUTE_LENGTH_SLACK_KM) {
    return error(400, "That plan goes beyond the end of the route");
  }

  const id = await savePlan(savePlanRequest, route, session?.accountId ?? null);
  return Response.json({ id, url: new URL(`/plans/${id}`, request.url).href }, { status: 201 });
}
