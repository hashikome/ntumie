-- Settings › Sign-in and security (slice 4, step 5). Additive: nothing is dropped or deleted.

-- The flow that may change a person's sign-in, kept with the session that proved it, and until when.
ALTER TABLE "user_sessions" ADD COLUMN "change_flow" TEXT;
ALTER TABLE "user_sessions" ADD COLUMN "changes_until" TIMESTAMPTZ(6);
-- A Confirm it's you under way has a flow and no time yet; a time always has its flow.
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_changes_flow"
  CHECK ("changes_until" IS NULL OR "change_flow" IS NOT NULL);

-- Each passkey's name, as Ntumie gave it to auth; rows made before this are named "Passkey".
ALTER TABLE "sign_in_passkeys" ADD COLUMN "name" VARCHAR(200) NOT NULL DEFAULT 'Passkey';
ALTER TABLE "sign_in_passkeys" ALTER COLUMN "name" DROP DEFAULT;

-- When the account's password last changed, as auth said.
ALTER TABLE "users" ADD COLUMN "password_changed_at" TIMESTAMPTZ(6);

-- Leaving deletes at once, and nobody deactivates themselves any more: someone who did is an
-- ordinary account again (the owner's decision of 16 December 2026). Accounts waiting for deletion
-- stay as they are until the held migration deletes them.
UPDATE "users"
SET "account_state" = 'active', "self_deactivated" = false, "operations_version" = "operations_version" + 1
WHERE "self_deactivated" = true AND "deletion_scheduled_for" IS NULL;
