import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

/** CI sets APP_COMMIT_SHA (GITHUB_SHA is the merge commit on PRs and can't be overridden). Locally, use git. */
function commitShaBeingBuilt(): string {
  if (process.env.APP_COMMIT_SHA) return process.env.APP_COMMIT_SHA;
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

/**
 * React's `react-dom/server` entry for workerd loads its edge renderer and, unused, its legacy browser renderer
 * (191 KB) with CommonJS `require`, which can't be tree-shaken. React Router only calls `renderToReadableStream`, so
 * production builds take it from the edge renderer alone, and a cold isolate has less to parse (checked with React
 * 19.3). So in production builds `renderToString` and `renderToStaticMarkup` don't exist (they'd be undefined).
 */
const EDGE_RENDERER_ONLY = {
  find: /^react-dom\/server$/,
  replacement: fileURLToPath(
    new URL("./node_modules/react-dom/cjs/react-dom-server.edge.production.js", import.meta.url),
  ),
};

export default defineConfig(({ command, mode }) => ({
  define: {
    "import.meta.env.APP_COMMIT_SHA": JSON.stringify(commitShaBeingBuilt()),
  },
  plugins: [cloudflare({ viteEnvironment: { name: "ssr" } }), tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
    alias: command === "build" && mode === "production" ? [EDGE_RENDERER_ONLY] : [],
  },
}));
