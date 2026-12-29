import { env } from "cloudflare:workers";

import { findRouteById } from "~/lib/routes.server";
import { InvalidPlan, parseSavePlanRequest } from "~/lib/saved-plan";
import { savePlan } from "~/lib/saved-plans.server";
import { isHumanVerified } from "~/lib/turnstile.server";

import type { Route } from "./+types/api.plans";

/** A saved plan is a few kilobytes; anything much bigger isn't from the planner. */
const MOST_REQUEST_BYTES = 64 * 1024;

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * Saves a trip plan and returns its share link. Needs a Turnstile token, and allows a few saves a minute from one
 * IP address.
 */
export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") return error(405, "Use POST to save a plan");
  const body = await request.text();
  if (body.length > MOST_REQUEST_BYTES) return error(413, "That plan is too big to save");

  const remoteIp = request.headers.get("CF-Connecting-IP");
  const { success: isWithinRateLimit } = await env.PLAN_CREATIONS.limit({ key: remoteIp ?? "unknown" });
  if (!isWithinRateLimit) return error(429, "Too many plans saved from here just now. Try again in a minute.");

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

  const id = await savePlan(savePlanRequest, route);
  return Response.json({ id, url: new URL(`/plans/${id}`, request.url).href }, { status: 201 });
}
