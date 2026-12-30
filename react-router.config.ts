import type { Config } from "@react-router/dev/config";

export default {
  ssr: true,
  // Send every route's manifest with the first page, rather than asking the Worker for it ("/__manifest") whenever
  // links to new pages appear, as the home page's list does on every map move. The app has only a dozen routes.
  routeDiscovery: { mode: "initial" },
} satisfies Config;
