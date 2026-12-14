-- Slice 3, step 4: a hub's people. Its owner stays hubs.owner_user_id and is never a member; managers
-- and editors are members (ADR-0079). `since` is when the person took their current role (it restarts
-- when the role changes). People join only by an emailed invitation, one per hub and address, that
-- lasts 30 days; only its token's hash is kept.
CREATE TABLE hub_members (
  hub_id UUID NOT NULL,
  user_id UUID NOT NULL,
  role VARCHAR(16) NOT NULL,
  since TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT hub_members_pkey PRIMARY KEY (hub_id, user_id),
  CONSTRAINT hub_members_role_check CHECK (role IN ('manager', 'editor'))
);
CREATE INDEX hub_members_user_id_idx ON hub_members (user_id);
ALTER TABLE hub_members ADD CONSTRAINT hub_members_hub_id_fkey
  FOREIGN KEY (hub_id) REFERENCES hubs (id) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE hub_members ADD CONSTRAINT hub_members_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE NO ACTION;
CREATE TRIGGER trg_set_updated_at_hub_members BEFORE UPDATE ON hub_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE hub_invitations (
  id UUID NOT NULL DEFAULT uuidv7(),
  hub_id UUID NOT NULL,
  email VARCHAR(255) NOT NULL,
  role VARCHAR(16) NOT NULL,
  invited_by_id UUID,
  token_hash VARCHAR(64) NOT NULL,
  sent_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ(6) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT hub_invitations_pkey PRIMARY KEY (id),
  CONSTRAINT hub_invitations_role_check CHECK (role IN ('manager', 'editor')),
  CONSTRAINT hub_invitations_email_check CHECK (email = lower(btrim(email)) AND length(email) > 0)
);
CREATE UNIQUE INDEX hub_invitations_token_hash_key ON hub_invitations (token_hash);
CREATE UNIQUE INDEX hub_invitations_hub_id_email_key ON hub_invitations (hub_id, email);
ALTER TABLE hub_invitations ADD CONSTRAINT hub_invitations_hub_id_fkey
  FOREIGN KEY (hub_id) REFERENCES hubs (id) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE hub_invitations ADD CONSTRAINT hub_invitations_invited_by_id_fkey
  FOREIGN KEY (invited_by_id) REFERENCES users (id) ON DELETE SET NULL ON UPDATE NO ACTION;
CREATE TRIGGER trg_set_updated_at_hub_invitations BEFORE UPDATE ON hub_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- The audit log records a hub role (manager, editor) as well as a collection one.
ALTER TABLE audit_logs DROP CONSTRAINT audit_role_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_role_check
  CHECK (role IS NULL OR role IN ('viewer', 'contributor', 'manager', 'editor'));

-- The hub's people changes join the content actions.
ALTER TABLE audit_logs DROP CONSTRAINT audit_content_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_content_check CHECK (
  category <> 'content' OR (hub_id IS NOT NULL AND actor_user_id IS NOT NULL
    AND action IN (
    'collection.published',
    'collection.unpublished',
    'collection.visibility_changed',
    'collection.deleted',
    'collection.transferred_out',
    'collection.transferred_in',
    'share.granted',
    'share.revoked',
    'share.invited',
    'share.invitation_changed',
    'share.invitation_revoked',
    'link.enabled',
    'link.rotated',
    'link.disabled',
    'link.reset',
    'hub.handle_changed',
    'hub.name_changed',
    'hub.started',
    'hub.description_changed',
    'hub.picture_changed',
    'hub.member_invited',
    'hub.member_invitation_resent',
    'hub.member_invitation_revoked',
    'hub.member_joined',
    'hub.member_role_changed',
    'hub.member_removed',
    'hub.member_left',
    'audit.read',
    'collection.created',
    'collection.updated',
    'item.link_added',
    'item.reference_added',
    'item.section_added',
    'item.updated',
    'item.removed',
    'items.reordered',
    'items.imported',
    'comment.hidden',
    'comment.shown',
    'comment.answer_marked',
    'comment.answer_unmarked'
)));
