-- Manage › Hub › Profile (slice 3): a hub's generated picture is drawn from its id, or from
-- "<id>#<n>" once Shuffle has drawn another (0 = the id itself); and the hub's description and picture
-- changes are audited with its name and handle.
ALTER TABLE hubs ADD COLUMN picture_seed integer NOT NULL DEFAULT 0;
ALTER TABLE hubs ADD CONSTRAINT hubs_picture_seed_check CHECK (picture_seed >= 0);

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
