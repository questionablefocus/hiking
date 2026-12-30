-- Accounts (PLAN A9b): a plan saved by someone signed in belongs to their account, and "My plans" lists them. The
-- owner is the shared Questionable Focus sign-in's account ID (never an email). Anonymous plans have none, and nothing
-- records who made them, so they can't be claimed. Columns are documented in docs/schema.md.
ALTER TABLE plans ADD COLUMN owner_account_id TEXT;

CREATE INDEX plans_owner_created_at ON plans (owner_account_id, created_at) WHERE owner_account_id IS NOT NULL;
