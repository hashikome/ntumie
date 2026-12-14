-- Start a hub is audited (slice 3): the content actions gain hub.started.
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
