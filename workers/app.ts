import type { RequestHandler } from "react-router";

import { handleBasemapRequest } from "./basemap-tiles";
import { cachedPage, isCacheablePageRequest } from "./page-cache";

const loadServerBuild = () => import("virtual:react-router/server-build");

/**
 * React Router's handler, made once per isolate from the build (given the build as a function, React Router works
 * its routes out again on every request, about 2 ms of CPU a page; only development needs that, to reload). Both
 * React Router and the app are imported only when a page has to be rendered, so a page served from the edge cache
 * by a newly started isolate costs only this small entry module.
 */
let handler: Promise<RequestHandler> | undefined;

function makeHandler(): Promise<RequestHandler> {
  return import("react-router").then(async ({ createRequestHandler }) =>
    import.meta.env.DEV
      ? createRequestHandler(loadServerBuild, import.meta.env.MODE)
      : createRequestHandler(await loadServerBuild(), import.meta.env.MODE),
  );
}

function render(request: Request): Promise<Response> {
  handler ??= makeHandler();
  return handler.then((handle) => handle(request));
}

export default {
  fetch(request, env, ctx) {
    const basemapResponse = handleBasemapRequest(request, env, ctx);
    if (basemapResponse) return basemapResponse;
    return isCacheablePageRequest(request, env) ? cachedPage(request, env, ctx, render) : render(request);
  },
} satisfies ExportedHandler<Env>;
