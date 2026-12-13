-- Slice 2, step 3: an invitation to a collection for an address with no account yet. Accepted by
-- that address's session, it becomes a share. One per collection and address; it lasts 30 days.
CREATE TABLE collection_invitations (
  id UUID NOT NULL DEFAULT uuidv7(),
  collection_id UUID NOT NULL,
  email VARCHAR(255) NOT NULL,
  role VARCHAR(16) NOT NULL,
  message VARCHAR(1000),
  invited_by_id UUID,
  token_hash VARCHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ(6) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT collection_invitations_pkey PRIMARY KEY (id),
  CONSTRAINT collection_invitations_role_check CHECK (role IN ('viewer', 'contributor')),
  CONSTRAINT collection_invitations_email_check CHECK (email = lower(btrim(email)) AND length(email) > 0)
);

CREATE UNIQUE INDEX collection_invitations_token_hash_key ON collection_invitations (token_hash);
CREATE UNIQUE INDEX collection_invitations_collection_id_email_key
  ON collection_invitations (collection_id, email);
CREATE INDEX idx_collection_invitations_email ON collection_invitations (email);

ALTER TABLE collection_invitations ADD CONSTRAINT collection_invitations_collection_id_fkey
  FOREIGN KEY (collection_id) REFERENCES collections (id) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE collection_invitations ADD CONSTRAINT collection_invitations_invited_by_id_fkey
  FOREIGN KEY (invited_by_id) REFERENCES users (id) ON DELETE SET NULL ON UPDATE NO ACTION;

CREATE TRIGGER trg_set_updated_at_collection_invitations BEFORE UPDATE ON collection_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- The audit log's content actions gain the invitation's three.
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

-- Mail other than codes counts against the product's daily share of the provider allowance.
ALTER TABLE email_outbox ADD COLUMN counted BOOLEAN NOT NULL DEFAULT false;
