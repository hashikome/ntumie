-- Slice 3, step 6 (ADR-0079): a hub's owner hides it, deletes it (30 days, restorable) or transfers
-- it to a manager; an import draft waits on its person until its first collection is committed.

-- Hidden: out of sight for everyone outside the hub until its owner shows it again.
-- Deleting: out of sight for everyone but its owner until delete_after, when the purge job deletes it.
ALTER TABLE hubs
  ADD COLUMN hidden_at TIMESTAMPTZ(6),
  ADD COLUMN hidden_by_user_id UUID,
  ADD COLUMN deleted_at TIMESTAMPTZ(6),
  ADD COLUMN delete_after TIMESTAMPTZ(6),
  ADD COLUMN deleted_by_user_id UUID,
  ADD CONSTRAINT hubs_deleting_check CHECK ((deleted_at IS NULL) = (delete_after IS NULL));
ALTER TABLE hubs ADD CONSTRAINT hubs_hidden_by_user_id_fkey
  FOREIGN KEY (hidden_by_user_id) REFERENCES users (id) ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE hubs ADD CONSTRAINT hubs_deleted_by_user_id_fkey
  FOREIGN KEY (deleted_by_user_id) REFERENCES users (id) ON DELETE SET NULL ON UPDATE NO ACTION;
-- The purge job reads the hubs being deleted, oldest deadline first.
CREATE INDEX hubs_delete_after_idx ON hubs (delete_after);

-- At most one transfer waits per hub, with no expiry; only its token's hash is kept. Either person's
-- account going takes the transfer with it.
CREATE TABLE hub_transfers (
  hub_id UUID NOT NULL,
  from_user_id UUID NOT NULL,
  to_user_id UUID NOT NULL,
  token_hash VARCHAR(64) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT hub_transfers_pkey PRIMARY KEY (hub_id),
  CONSTRAINT hub_transfers_people_check CHECK (from_user_id <> to_user_id)
);
CREATE UNIQUE INDEX hub_transfers_token_hash_key ON hub_transfers (token_hash);
CREATE INDEX hub_transfers_to_user_id_idx ON hub_transfers (to_user_id);
ALTER TABLE hub_transfers ADD CONSTRAINT hub_transfers_hub_id_fkey
  FOREIGN KEY (hub_id) REFERENCES hubs (id) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE hub_transfers ADD CONSTRAINT hub_transfers_from_user_id_fkey
  FOREIGN KEY (from_user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE hub_transfers ADD CONSTRAINT hub_transfers_to_user_id_fkey
  FOREIGN KEY (to_user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE NO ACTION;

-- A hub is never empty (decision Q3): a draft made by someone with no hub waits on its person, and
-- its hub is chosen (or made) with the first committed collection. Existing drafts keep their hub.
ALTER TABLE import_drafts ALTER COLUMN hub_id DROP NOT NULL;

-- Hiding, showing, deleting, restoring and transferring a hub join the content actions.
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
