-- Old slugs that now point at a route under a new slug, so /routes/<old-slug> can redirect when a route is renamed.
-- Kept up to date by the routes import job (docs/schema.md). Sits next to route_aliases, which maps old IDs.
CREATE TABLE route_slug_aliases (
  old_slug TEXT PRIMARY KEY,
  route_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX route_slug_aliases_route_id ON route_slug_aliases (route_id);
