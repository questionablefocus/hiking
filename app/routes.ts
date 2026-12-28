import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("data", "routes/data.tsx"),
  route("api/health", "routes/api.health.ts"),
] satisfies RouteConfig;
