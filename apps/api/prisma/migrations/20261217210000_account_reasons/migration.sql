-- Slice 5, step 3: Accounts. Suspending and deactivating keep the team member's free-text reason on the
-- account (at most 500 characters), and a hold keeps its own; the old fixed reasons read as their words.
ALTER TABLE users RENAME COLUMN suspension_reason TO state_reason;
ALTER TABLE users ALTER COLUMN state_reason TYPE VARCHAR(500);
UPDATE users SET state_reason = CASE state_reason WHEN 'spam' THEN 'Spam' WHEN 'harmful_content' THEN 'Harmful content' WHEN 'account_compromise' THEN 'Account compromise' WHEN 'owner_request' THEN 'Owner request' WHEN 'mistake_corrected' THEN 'Mistake corrected' WHEN 'review_completed' THEN 'Review completed' WHEN 'access_administration' THEN 'Access administration' ELSE state_reason END WHERE state_reason IS NOT NULL;

ALTER TABLE collection_holds ALTER COLUMN reason TYPE VARCHAR(500);
UPDATE collection_holds SET reason = CASE reason WHEN 'spam' THEN 'Spam' WHEN 'harmful_content' THEN 'Harmful content' WHEN 'account_compromise' THEN 'Account compromise' WHEN 'owner_request' THEN 'Owner request' WHEN 'mistake_corrected' THEN 'Mistake corrected' WHEN 'review_completed' THEN 'Review completed' WHEN 'access_administration' THEN 'Access administration' ELSE reason END WHERE reason IS NOT NULL;
