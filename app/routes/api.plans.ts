import { mustSignInToPlan } from "~/lib/auth.server";
import { isWithinPlanCreationLimit, type PlanCreator } from "~/lib/plan-creation-limit.server";
import { type PlanPerson, planPersonOf } from "~/lib/plan-people";
import { goesBeyondRoute, planError as error, readPlanRequest } from "~/lib/plan-request.server";
import { findRouteById } from "~/lib/routes.server";
import { parseSavePlanRequest, type SavePlanRequest } from "~/lib/saved-plan";
import { savePlan } from "~/lib/saved-plans.server";
import { sessionContext } from "~/lib/session-context";
import { isFromThisSite } from "~/lib/signed-in-post.server";
import { isHumanVerified } from "~/lib/turnstile.server";

import type { Route } from "./+types/api.plans";

/**
 * Who's saving, or why they can't: a signed-in person, from hiking's own pages; or, only where signing in is off
 * (PR previews), someone signed out, who must pass a Turnstile check.
 */
async function creatorOf(
  request: Request,
  context: Route.ActionArgs["context"],
): Promise<(PlanCreator & PlanPerson) | { ip: string | null } | Response> {
  const session = context.get(sessionContext);
  if (await mustSignInToPlan(session)) return error(401, "Sign in to save a plan");
  if (!session) return { ip: request.headers.get("CF-Connecting-IP") };
  return isFromThisSite(request) ? planPersonOf(session) : error(403, "Save plans from hiking's own pages");
}

/** Whether the saver needn't prove they're human: an account never does (its rate limit stands in), anyone else by Turnstile. */
async function passesRobotCheck(creator: PlanCreator, { turnstileToken }: SavePlanRequest): Promise<boolean> {
  if ("accountId" in creator) return true;
  return turnstileToken !== null && isHumanVerified(turnstileToken, creator.ip);
}

export function loader() {
  return error(405, "Use POST to save a plan", { Allow: "POST" });
}

/**
 * Saves a trip plan and returns its share link. Where signing in is on, only a signed-in person can save, and the plan
 * belongs to their account, for "My plans". Where it's off, anyone can, after a Turnstile check. Either way, a few
 * saves a minute.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return error(405, "Use POST to save a plan", { Allow: "POST" });
  const creator = await creatorOf(request, context);
  if (creator instanceof Response) return creator;
  const savePlanRequest = await readPlanRequest(request, parseSavePlanRequest);
  if (savePlanRequest instanceof Response) return savePlanRequest;
  if (!(await isWithinPlanCreationLimit(creator)))
    return error(429, "Too many plans saved from here just now. Try again in a minute.");

  if (!(await passesRobotCheck(creator, savePlanRequest))) {
    return error(403, "We couldn't check you're not a robot. Please try again.");
  }
  const route = await findRouteById(savePlanRequest.routeId);
  if (!route) return error(404, "That route doesn't exist");
  if (goesBeyondRoute(savePlanRequest.inputs.toKm, route.distanceM / 1000)) {
    return error(400, "That plan goes beyond the end of the route");
  }

  const id = await savePlan(savePlanRequest, route, "accountId" in creator ? creator : null);
  return Response.json({ id, url: new URL(`/plans/${id}`, request.url).href }, { status: 201 });
}
