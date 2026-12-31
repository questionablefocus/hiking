import { ROOM_CLOSE } from "../app/lib/live-plan";
import { PLAN_PERSON_HEADER } from "./plan-room";

/** A shared plan's live connection: `/plans/<id>/live`, a WebSocket to its room (PLAN A10d). */
const LIVE_PLAN_PATH = /^\/plans\/([A-Za-z0-9_-]{22})\/live$/;

/** The plan a live connection is for, if the request is one. */
export function livePlanIdOf(request: Request): string | null {
  return LIVE_PLAN_PATH.exec(new URL(request.url).pathname)?.[1] ?? null;
}

/**
 * Refuses an editor's connection as a WebSocket that closes at once with `ROOM_CLOSE.notAllowed`, so the editor can
 * say why and stop trying (a refusal by HTTP status reaches it only as a dropped connection).
 */
function notAllowed(reason: string): Response {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.close(ROOM_CLOSE.notAllowed, reason);
  return new Response(null, { status: 101, webSocket: client });
}

/**
 * Connects an editor to its plan's room, once it's checked they may edit the plan: signed in (where signing in is
 * on), its owner or someone they invited, from one of hiking's own pages. One read for the check. If checking the
 * session refreshed it, the refreshed cookies go back with the handshake, as with any page: dropped, the old session
 * would be refused next time, and the person signed out.
 */
export async function connectToPlanRoom(request: Request, env: Env, planId: string): Promise<Response> {
  if (request.headers.get("Upgrade") !== "websocket") return new Response("This is a WebSocket", { status: 426 });
  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    return new Response("Connect from hiking's own pages", { status: 403 });
  }
  const [{ authClient }, { planPersonOf }, { canEditPlan }, { addSessionCookies }] = await Promise.all([
    import("../app/lib/auth.server"),
    import("../app/lib/plan-people"),
    import("../app/lib/saved-plans.server"),
    import("@questionablefocus/auth-client/cookies"),
  ]);
  const auth = await authClient();
  if (!auth) return new Response("Plans aren't edited together here", { status: 404 });
  const check = await auth.getSession(request);
  const session = check?.session;
  if (!session) return notAllowed("Signed out");
  const person = planPersonOf(session);
  if (!(await canEditPlan(planId, person.accountId))) return notAllowed("Not on this plan");
  const room = env.PLAN_ROOMS.getByName(planId);
  const headers = { Upgrade: "websocket", [PLAN_PERSON_HEADER]: JSON.stringify(person) };
  const joined = await room.fetch(new Request(request.url, { headers }));
  if (!joined.webSocket || !check.headers) return joined;
  return addSessionCookies(new Response(null, { status: 101, webSocket: joined.webSocket }), check.headers);
}
