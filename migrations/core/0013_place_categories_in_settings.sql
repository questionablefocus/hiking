-- Settings (PLAN A11): the kinds of place shown along routes are now a setting, kept in `settings` with the rest, so
-- their own column goes. No account had chosen any in production (sign-in wasn't live yet).
ALTER TABLE account_preferences DROP COLUMN place_categories;
