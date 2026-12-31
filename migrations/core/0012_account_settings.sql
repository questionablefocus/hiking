-- Settings (PLAN A11): what a signed-in person chooses on /settings, kept with their account so it follows them to any
-- device. One JSON object, so a new setting needs no migration; unknown or invalid keys are dropped when read.
-- Columns are documented in docs/schema.md.
ALTER TABLE account_preferences ADD COLUMN settings TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(settings));
