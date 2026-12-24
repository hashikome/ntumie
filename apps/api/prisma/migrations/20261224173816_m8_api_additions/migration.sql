-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "actor_team_role" VARCHAR(16);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "picture_seed" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "accepted_invitations" (
    "token_hash" VARCHAR(64) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "hub_id" UUID NOT NULL,
    "accepted_by_id" UUID,
    "accepted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accepted_invitations_pkey" PRIMARY KEY ("token_hash")
);

-- CreateIndex
CREATE INDEX "accepted_invitations_hub_id_idx" ON "accepted_invitations"("hub_id");

-- AddForeignKey
ALTER TABLE "accepted_invitations" ADD CONSTRAINT "accepted_invitations_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "accepted_invitations" ADD CONSTRAINT "accepted_invitations_accepted_by_id_fkey" FOREIGN KEY ("accepted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- Checks Prisma doesn't model.
ALTER TABLE "audit_logs" ADD CONSTRAINT audit_actor_team_role_check CHECK (
    actor_team_role IS NULL
    OR (category = 'operation' AND actor_team_role IN ('admin', 'manager', 'moderator'))
);

ALTER TABLE "accepted_invitations" ADD CONSTRAINT accepted_invitations_kind_check CHECK (
    kind IN ('hub_invitation', 'hub_transfer')
);

-- A plain top-level comment (no "?") notifies as a comment, not a question.
ALTER TABLE "notifications" DROP CONSTRAINT notifications_kind_check;
ALTER TABLE "notifications" ADD CONSTRAINT notifications_kind_check CHECK (
    kind IN ('question', 'comment', 'reply', 'share', 'publish', 'subscriber', 'import_ready',
        'import_done', 'collection_held', 'collection_released', 'hub_held', 'hub_released',
        'hub_handed', 'hub_closed', 'hub_reopened', 'hub_hidden', 'hub_deleting', 'report_closed',
        'account_restored')
);

-- Where a share went: one of Share's destinations, or none (an entry made without one).
ALTER TABLE "share_entries" ADD CONSTRAINT share_entries_destination_check CHECK (
    context IS NULL
    OR NOT (context ? 'destination')
    OR context ->> 'destination' IN ('copy_link', 'whatsapp', 'x', 'linkedin', 'email', 'native')
);
