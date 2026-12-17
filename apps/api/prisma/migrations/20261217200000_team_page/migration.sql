-- Slice 5, step 2: Manage › Team. A team action's free-text reason (written by the team member,
-- at most 500 characters, kept with the action and never written to the application's logs).
ALTER TABLE audit_logs ADD COLUMN note VARCHAR(500);

-- The team's events, named for the team rather than its old operator role; each means what it did.
UPDATE audit_logs SET action = 'team.remove' WHERE action = 'operator.revoke';
UPDATE audit_logs SET action = 'team.read' WHERE action IN ('operators.list', 'invitations.list');
