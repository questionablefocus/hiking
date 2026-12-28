import { createRequestHandler } from "react-router";

import { handleBasemapRequest } from "./basemap-tiles";

const handleRequest = createRequestHandler(() => import("virtual:react-router/server-build"), import.meta.env.MODE);

export default {
  fetch(request, env, ctx) {
    return handleBasemapRequest(request, env, ctx) ?? handleRequest(request);
  },
} satisfies ExportedHandler<Env>;
