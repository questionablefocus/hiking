import type { RequestHandler, RouterContextProvider } from "react-router";

import type { SignedInAdmin } from "../app/lib/admin.server";
import { isAdminRequest, serveAdminRequest } from "./admin-gate";
import { handleBasemapRequest } from "./basemap-tiles";
import { connectToPlanRoom, livePlanIdOf } from "./live-plans";
import { servePage } from "./page-cache";

export { PlanRoom } from "./plan-room";

const loadServerBuild = () => import("virtual:react-router/server-build");

/**
 * React Router's handler, made once per isolate from the build (given the build as a function, React Router works
 * its routes out again on every request, about 2 ms of CPU a page; only development needs that, to reload). Both
 * React Router and the app are imported only when a page has to be rendered, so a page served from the edge cache
 * by a newly started isolate costs only this small entry module.
 */
let handler: Promise<RequestHandler> | undefined;

async function makeHandler(): Promise<RequestHandler> {
  const { createRequestHandler } = await import("react-router");
  return createRequestHandler(import.meta.env.DEV ? loadServerBuild : await loadServerBuild(), import.meta.env.MODE);
}

function render(request: Request, context?: RouterContextProvider): Promise<Response> {
  handler ??= makeHandler().catch((error: unknown) => {
    handler = undefined;
    throw error;
  });
  return handler.then((handle) => handle(request, context));
}

/** Renders an admin page with the signed-in admin for its loaders and actions (app/lib/admin.server.ts). */
async function renderForAdmin(request: Request, admin: SignedInAdmin): Promise<Response> {
  const { adminRequestContext } = await import("../app/lib/admin.server");
  return render(request, adminRequestContext(admin));
}

export default {
  fetch(request, env, ctx) {
    if (isAdminRequest(request)) return serveAdminRequest(request, env, renderForAdmin);
    const livePlanId = livePlanIdOf(request);
    if (livePlanId) return connectToPlanRoom(request, env, livePlanId);
    return handleBasemapRequest(request, env, ctx) ?? servePage(request, env, ctx, render);
  },
} satisfies ExportedHandler<Env>;
