import { createRequestHandler, type ServerBuild } from "react-router";

import { handleBasemapRequest } from "./basemap-tiles";

const loadServerBuild = () => import("virtual:react-router/server-build") as Promise<ServerBuild>;

/**
 * React Router's handler. Given the build as a function, it works its routes and handlers out again on every request
 * (about 2 ms of CPU per page), so that development can reload them; in production the build never changes, so it's
 * loaded once and the handler made from it once per isolate.
 */
let productionHandler: ReturnType<typeof createRequestHandler> | null = null;

async function handleRequest(request: Request): Promise<Response> {
  if (import.meta.env.DEV) return createRequestHandler(loadServerBuild, import.meta.env.MODE)(request);
  productionHandler ??= createRequestHandler(await loadServerBuild(), import.meta.env.MODE);
  return productionHandler(request);
}

export default {
  fetch(request, env, ctx) {
    return handleBasemapRequest(request, env, ctx) ?? handleRequest(request);
  },
} satisfies ExportedHandler<Env>;
