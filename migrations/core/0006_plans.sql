-- Saved trip plans (PLAN A4): anonymous, shared by an unguessable link. Saving an edit makes a new plan, so rows
-- are never updated in place. The plan itself is versioned JSON, described in docs/schema.md.
CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  route_id TEXT NOT NULL,
  route_slug TEXT NOT NULL,
  version INTEGER NOT NULL,
  plan TEXT NOT NULL CHECK (json_valid(plan)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX plans_route_id ON plans (route_id);
