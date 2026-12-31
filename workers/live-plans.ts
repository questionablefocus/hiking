import { PLAN_PERSON_HEADER } from "./plan-room";

/** A shared plan's live connection: `/plans/<id>/live`, a WebSocket to its room (PLAN A10d). */
const LIVE_PLAN_PATH = /^\/plans\/([A-Za-z0-9_-]{22})\/live$/;

/** The plan a live connection is for, if the request is one. */
export function livePlanIdOf(request: Request): string | null {
  return LIVE_PLAN_PATH.exec(new URL(request.url).pathname)?.[1] ?? null;
}

function refused(status: number, message: string): Response {
  return new Response(message, { status });
}

/**
 * Connects an editor to its plan's room, once it's checked they may edit the plan: signed in (where signing in is
 * on), its owner or someone they invited, from one of hiking's own pages. One read for the check. A session refreshed
 * by the check isn't passed on (a WebSocket's answer can't set cookies here); the next page load refreshes it.
 */
export async function connectToPlanRoom(request: Request, env: Env, planId: string): Promise<Response> {
  if (request.headers.get("Upgrade") !== "websocket") return refused(426, "This is a WebSocket");
  if (request.headers.get("Origin") !== new URL(request.url).origin)
    return refused(403, "Connect from hiking's own pages");
  const [{ authClient }, { planPersonOf }, { canEditPlan }] = await Promise.all([
    import("../app/lib/auth.server"),
    import("../app/lib/plan-people"),
    import("../app/lib/saved-plans.server"),
  ]);
  const auth = await authClient();
  if (!auth) return refused(404, "Plans aren't edited together here");
  const session = (await auth.getSession(request))?.session;
  if (!session) return refused(401, "Sign in to edit the plan");
  const person = planPersonOf(session);
  if (!(await canEditPlan(planId, person.accountId))) return refused(403, "Only the people on this plan can edit it");
  const room = env.PLAN_ROOMS.getByName(planId);
  const headers = { Upgrade: "websocket", [PLAN_PERSON_HEADER]: JSON.stringify(person) };
  return room.fetch(new Request(request.url, { headers }));
}
