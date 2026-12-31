-- Plans with others (PLAN A10c): the owner shares an "invite to edit" link, and whoever opens it, signed in, joins the
-- plan as a collaborator, who edits it too. Names are display names from the shared sign-in (its `name`), shown as
-- "Shared with you by Alex"; never emails. Columns are documented in docs/schema.md.

-- The owner's display name, null if their account has none (shown as "Someone").
ALTER TABLE plans ADD COLUMN owner_name TEXT;
-- The invite link's secret: 128 random bits, URL-safe base64. Null while the owner has no invite link on.
ALTER TABLE plans ADD COLUMN invite_token TEXT;
-- For a copy of someone else's plan: the plan copied, and its owner's display name then ("Your copy of Alex's plan").
ALTER TABLE plans ADD COLUMN copied_from_plan_id TEXT;
ALTER TABLE plans ADD COLUMN copied_from_name TEXT;

CREATE TABLE plan_collaborators (
  plan_id TEXT NOT NULL REFERENCES plans (id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  name TEXT,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (plan_id, account_id)
);

-- "Shared with me": the plans an account collaborates on, newest first.
CREATE INDEX plan_collaborators_account_joined_at ON plan_collaborators (account_id, joined_at);
