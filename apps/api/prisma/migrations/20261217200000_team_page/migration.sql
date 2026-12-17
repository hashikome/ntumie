-- Slice 5, step 2: Manage › Team. A team action's reason is free text written by the team member, at
-- most 500 characters, kept with the action and never written to the application's logs; the reasons
-- chosen from the old fixed list read as the words it showed.
ALTER TABLE audit_logs ALTER COLUMN reason TYPE VARCHAR(500);
UPDATE audit_logs SET reason = CASE reason WHEN 'spam' THEN 'Spam' WHEN 'harmful_content' THEN 'Harmful content' WHEN 'account_compromise' THEN 'Account compromise' WHEN 'owner_request' THEN 'Owner request' WHEN 'mistake_corrected' THEN 'Mistake corrected' WHEN 'review_completed' THEN 'Review completed' WHEN 'access_administration' THEN 'Access administration' ELSE reason END WHERE reason IS NOT NULL;

-- The team's events, named for the team rather than its old operator role; each means what it did.
UPDATE audit_logs SET action = 'team.remove' WHERE action = 'operator.revoke';
UPDATE audit_logs SET action = 'team.read' WHERE action IN ('operators.list', 'invitations.list');
