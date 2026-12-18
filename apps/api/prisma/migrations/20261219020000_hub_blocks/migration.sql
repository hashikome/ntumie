-- Blocking in a hub: a blocked account can't subscribe to it, comment in it, or be given access to
-- it or invited into it. Its public and link-only collections stay readable. Keyed by IDs.
CREATE TABLE hub_blocks (
  hub_id uuid NOT NULL REFERENCES hubs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (hub_id, user_id)
);
CREATE INDEX idx_hub_blocks_user_id ON hub_blocks (user_id);
CREATE INDEX idx_hub_blocks_hub_created ON hub_blocks (hub_id, created_at DESC);

-- Blocking and unblocking join the content actions.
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
    'hub.hidden',
    'hub.shown',
    'hub.deleted',
    'hub.restored',
    'hub.transfer_started',
    'hub.transfer_cancelled',
    'hub.transfer_accepted',
    'hub.block',
    'hub.unblock',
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
