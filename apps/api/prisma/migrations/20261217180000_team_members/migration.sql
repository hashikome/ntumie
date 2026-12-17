-- Slice 5, step 1: the service's team. One row per member with a role (admin, manager, moderator),
-- in place of the operator and admin grants; the one admin is the ntumie. account (Paul, 17 December
-- 2026). The grant tables stay until a held migration drops them; nothing reads them.
CREATE TABLE team_members (
  user_id UUID NOT NULL,
  role VARCHAR(16) NOT NULL,
  since TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  invitation_id UUID,
  CONSTRAINT team_members_pkey PRIMARY KEY (user_id),
  CONSTRAINT team_members_role_check CHECK (role IN ('admin', 'manager', 'moderator'))
);
-- Only one admin, ever at a time.
CREATE UNIQUE INDEX team_members_one_admin ON team_members (role) WHERE role = 'admin';
ALTER TABLE team_members ADD CONSTRAINT team_members_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE NO ACTION;

-- Operators become moderators; an admin grant is kept only for the ntumie. account.
INSERT INTO team_members (user_id, role, since)
  SELECT user_id, 'moderator', granted_at FROM operator_grants;
INSERT INTO team_members (user_id, role, since, invitation_id)
  SELECT user_id, 'admin', granted_at, invitation_id FROM admin_grants
  WHERE user_id = '019af0a0-0000-7000-8000-000000000001'
  ON CONFLICT (user_id) DO UPDATE SET role = 'admin';

-- Invitations name the role they give: an operator's is a moderator's, and an admin invites managers too.
ALTER TABLE service_invitations DROP CONSTRAINT service_invitation_inviter;
ALTER TABLE service_invitations DROP CONSTRAINT service_invitation_role;
UPDATE service_invitations SET role = 'moderator' WHERE role = 'operator';
ALTER TABLE service_invitations ADD CONSTRAINT service_invitation_role
  CHECK (role IN ('admin', 'manager', 'moderator'));
ALTER TABLE service_invitations ADD CONSTRAINT service_invitation_inviter
  CHECK ((role = 'admin' AND invited_by_id IS NULL) OR (role <> 'admin' AND invited_by_id IS NOT NULL));
