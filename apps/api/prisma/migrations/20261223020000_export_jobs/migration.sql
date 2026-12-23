-- Prepared files: a hub export too big to download at once, or a person's Download your data. The
-- file is kept gzipped, at most 50 MB, for 7 days; deleting the person or the hub deletes it.
CREATE TABLE "export_jobs" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "hub_id" UUID,
    "kind" VARCHAR(8) NOT NULL,
    "label" VARCHAR(300) NOT NULL,
    "format" VARCHAR(16) NOT NULL,
    "collection_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    "refs" BOOLEAN NOT NULL DEFAULT false,
    "file_name" VARCHAR(200),
    "time_zone" VARCHAR(100) NOT NULL,
    "state" VARCHAR(12) NOT NULL DEFAULT 'preparing',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leased_until" TIMESTAMPTZ(6),
    "file" BYTEA,
    "size" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ready_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "export_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "export_jobs_kind_check" CHECK ("kind" IN ('export', 'data')),
    CONSTRAINT "export_jobs_state_check" CHECK ("state" IN ('preparing', 'ready', 'failed')),
    -- A hub export belongs to its hub; Download your data to no hub.
    CONSTRAINT "export_jobs_hub_check" CHECK (("kind" = 'export') = ("hub_id" IS NOT NULL)),
    -- A ready job holds its file and its name, and only a ready one does.
    CONSTRAINT "export_jobs_file_check" CHECK (("state" = 'ready') = ("file" IS NOT NULL)),
    CONSTRAINT "export_jobs_file_name_check" CHECK (("state" = 'ready') = ("file_name" IS NOT NULL)),
    CONSTRAINT "export_jobs_size_check" CHECK ("size" IS NULL OR "size" BETWEEN 0 AND 52428800)
);

CREATE INDEX "export_jobs_user_id_created_at_idx" ON "export_jobs"("user_id", "created_at" DESC);

CREATE INDEX "export_jobs_state_created_at_idx" ON "export_jobs"("state", "created_at");

CREATE INDEX "export_jobs_expires_at_idx" ON "export_jobs"("expires_at");

ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Manage's export of a hub joins the content actions.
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
    'collections.export',
    'comment.hidden',
    'comment.shown',
    'comment.answer_marked',
    'comment.answer_unmarked'
)));
