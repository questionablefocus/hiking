-- Accounts (PLAN A9c): what a signed-in person has chosen to remember, per account (the shared sign-in's account ID,
-- never an email). For now, the kinds of place they switch on along a route. Columns are documented in docs/schema.md.
CREATE TABLE account_preferences (
  account_id TEXT PRIMARY KEY,
  place_categories TEXT NOT NULL CHECK (json_valid(place_categories)),
  updated_at TEXT NOT NULL
);
