import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("data", "routes/data.tsx"),
  route("routes/:slug", "routes/route.tsx"),
  route("routes/:slug/plan", "routes/plan.tsx"),
  route("api/health", "routes/api.health.ts"),
  route("api/routes", "routes/api.routes.ts"),
  route("api/routes/:slug", "routes/api.route.ts"),
  route("api/routes/:slug/geometry", "routes/api.route-geometry.ts"),
  route("api/routes/:slug/profile", "routes/api.route-profile.ts"),
  route("api/routes/:slug/gpx", "routes/api.route-gpx.ts"),
  route("api/routes/:slug/places", "routes/api.route-places.ts"),
  route("api/overview/:file", "routes/api.overview-file.ts"),
  route("api/plans", "routes/api.plans.ts"),
  route("plans/:id", "routes/saved-plan.tsx"),
  route("books", "routes/books.tsx"),
  route("books/:slug", "routes/book.tsx"),
  route("admin", "routes/admin.tsx"),
  route("admin/books", "routes/admin.books.tsx"),
  route("admin/books/:id", "routes/admin.book.tsx"),
  route("admin/books/:id/preview", "routes/admin.book-preview.tsx"),
] satisfies RouteConfig;
