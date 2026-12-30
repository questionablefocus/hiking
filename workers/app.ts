import { createRequestHandler, type RequestHandler } from "react-router";

import { handleBasemapRequest } from "./basemap-tiles";

const loadServerBuild = () => import("virtual:react-router/server-build");

/**
 * React Router's handler. Given the build as a function, it works its routes and handlers out again on every request
 * (about 2 ms of CPU per page), so that development can reload them. In production the build never changes, so the
 * handler is made from it once per isolate (kept as a promise, so requests arriving together share it).
 */
const developmentHandler = createRequestHandler(loadServerBuild, import.meta.env.MODE);
let productionHandler: Promise<RequestHandler> | undefined;

function handleRequest(request: Request): Promise<Response> {
  if (import.meta.env.DEV) return developmentHandler(request);
  productionHandler ??= loadServerBuild().then((build) => createRequestHandler(build, import.meta.env.MODE));
  return productionHandler.then((handler) => handler(request));
}

export default {
  fetch(request, env, ctx) {
    return handleBasemapRequest(request, env, ctx) ?? handleRequest(request);
  },
} satisfies ExportedHandler<Env>;
