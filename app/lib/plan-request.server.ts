import { InvalidPlan, MOST_PLAN_REQUEST_BYTES } from "./saved-plan";

/** The route's length and its profile's can differ a little. */
export const ROUTE_LENGTH_SLACK_KM = 1;

/** An API answer saying what went wrong, for the planner and the editor to show. */
export function planError(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * Reads a plan request's body and checks it with `parse`: what it holds, or an answer saying what's wrong with it (too
 * big, not JSON, or not a plan).
 */
export async function readPlanRequest<T>(request: Request, parse: (value: unknown) => T): Promise<T | Response> {
  const body = await request.text();
  if (body.length > MOST_PLAN_REQUEST_BYTES) return planError(413, "That plan is too big to save");
  try {
    return parse(JSON.parse(body));
  } catch (problem) {
    if (problem instanceof InvalidPlan || problem instanceof SyntaxError) return planError(400, problem.message);
    throw problem;
  }
}

/** Whether a plan's stretch runs past the end of its route, give or take the slack between the route and its profile. */
export function goesBeyondRoute(toKm: number, routeLengthKm: number): boolean {
  return toKm > routeLengthKm + ROUTE_LENGTH_SLACK_KM;
}
