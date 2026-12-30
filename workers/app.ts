import type { RequestHandler } from "react-router";

import { handleBasemapRequest } from "./basemap-tiles";
import { servePage } from "./page-cache";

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

function render(request: Request): Promise<Response> {
  handler ??= makeHandler();
  return handler.then((handle) => handle(request));
}

export default {
  fetch(request, env, ctx) {
    return handleBasemapRequest(request, env, ctx) ?? servePage(request, env, ctx, render);
  },
} satisfies ExportedHandler<Env>;
