-- Imports match collections, are reviewed once and can be undone. Unfinished drafts can't be
-- carried into the new shape and expire after 30 days anyway: they are deleted (rows cascade).
-- Links already imported are resources and are untouched.
DELETE FROM "import_drafts";

-- DropForeignKey
ALTER TABLE "import_folders" DROP CONSTRAINT "import_folders_draft_id_fkey";

-- DropForeignKey
ALTER TABLE "import_folders" DROP CONSTRAINT "import_folders_draft_id_parent_id_fkey";

-- DropForeignKey
ALTER TABLE "import_rows" DROP CONSTRAINT "import_rows_draft_id_folder_id_fkey";

-- DropIndex
DROP INDEX "import_drafts_user_id_closed_expires_at_idx";

-- AlterTable
ALTER TABLE "import_drafts" DROP COLUMN "closed",
ADD COLUMN     "descriptions" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "empty_sections" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "failed_job" VARCHAR(16),
ADD COLUMN     "file_name" VARCHAR(255) NOT NULL,
ADD COLUMN     "job" VARCHAR(16),
ADD COLUMN     "job_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "made_collections" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "made_sections" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "stage" VARCHAR(16) NOT NULL DEFAULT 'found',
ADD COLUMN     "undoable" BOOLEAN NOT NULL DEFAULT true,
ALTER COLUMN "hub_id" SET NOT NULL;

-- AlterTable
ALTER TABLE "import_rows" DROP COLUMN "dropped",
DROP COLUMN "folder_id",
ADD COLUMN     "collection_id" UUID,
ADD COLUMN     "file_title" VARCHAR(255) NOT NULL DEFAULT '',
ADD COLUMN     "folded" VARCHAR(1000) NOT NULL DEFAULT '',
ADD COLUMN     "folder" VARCHAR(255) NOT NULL,
ADD COLUMN     "left_out" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "new_collection" VARCHAR(255),
ADD COLUMN     "new_section" VARCHAR(255),
ADD COLUMN     "note" VARCHAR(280) NOT NULL DEFAULT '',
ADD COLUMN     "section" VARCHAR(255) NOT NULL DEFAULT '',
ADD COLUMN     "section_id" UUID,
ADD COLUMN     "use_file_title" BOOLEAN NOT NULL DEFAULT false;

-- DropTable
DROP TABLE "import_folders";

-- CreateIndex
CREATE INDEX "import_drafts_user_id_hub_id_expires_at_idx" ON "import_drafts"("user_id", "hub_id", "expires_at");

-- Rules the schema can't state.
ALTER TABLE "import_drafts" DROP CONSTRAINT IF EXISTS import_drafts_source_check;
ALTER TABLE "import_drafts" ADD CONSTRAINT import_drafts_source_check CHECK (source_kind IN ('csv', 'bookmarks'));
ALTER TABLE "import_drafts" ADD CONSTRAINT import_drafts_stage_check CHECK (stage IN ('found', 'review', 'done'));
ALTER TABLE "import_drafts" ADD CONSTRAINT import_drafts_job_check CHECK (job IS NULL OR job IN ('commit', 'undo'));
ALTER TABLE "import_drafts" ADD CONSTRAINT import_drafts_failed_job_check CHECK (failed_job IS NULL OR failed_job IN ('commit', 'undo'));
ALTER TABLE "import_drafts" ADD CONSTRAINT import_drafts_job_attempts_check CHECK (job_attempts >= 0);
ALTER TABLE "import_rows" ADD CONSTRAINT import_rows_one_collection_check CHECK (collection_id IS NULL OR new_collection IS NULL);
ALTER TABLE "import_rows" ADD CONSTRAINT import_rows_one_section_check CHECK (section_id IS NULL OR new_section IS NULL);
ALTER TABLE "import_rows" ADD CONSTRAINT import_rows_new_collection_check CHECK (new_collection IS NULL OR btrim(new_collection) <> '');
ALTER TABLE "import_rows" ADD CONSTRAINT import_rows_new_section_check CHECK (new_section IS NULL OR btrim(new_section) <> '');

-- An import is audited when it completes and when it is undone (earlier imports wrote items.imported).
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
    'import.complete',
    'import.undo',
    'collections.export',
    'comment.hidden',
    'comment.shown',
    'comment.answer_marked',
    'comment.answer_unmarked'
)));
