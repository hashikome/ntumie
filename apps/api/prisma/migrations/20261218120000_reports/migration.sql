-- What readers report (a collection, a hub or a comment anyone can read), for the team's Reports.
-- Every report names its hub; a collection's and a comment's name the collection too, a comment's
-- the comment. Gone with what it reports.
CREATE TABLE "reports" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "kind" VARCHAR(16) NOT NULL,
  "hub_id" UUID NOT NULL,
  "collection_id" UUID,
  "comment_id" UUID,
  "reason" VARCHAR(16) NOT NULL,
  "details" VARCHAR(500),
  "reporter_user_id" UUID,
  "status" VARCHAR(16) NOT NULL DEFAULT 'open',
  "closed_at" TIMESTAMPTZ(6),
  "closed_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "reports_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reports_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE CASCADE,
  CONSTRAINT "reports_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE,
  CONSTRAINT "reports_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "collection_comments"("id") ON DELETE CASCADE,
  CONSTRAINT "reports_reporter_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "reports_closed_by_user_id_fkey" FOREIGN KEY ("closed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "reports_kind_check" CHECK (
    ("kind" = 'hub' AND "collection_id" IS NULL AND "comment_id" IS NULL)
    OR ("kind" = 'collection' AND "collection_id" IS NOT NULL AND "comment_id" IS NULL)
    OR ("kind" = 'comment' AND "collection_id" IS NOT NULL AND "comment_id" IS NOT NULL)
  ),
  CONSTRAINT "reports_reason_check" CHECK ("reason" IN ('spam', 'harmful', 'impersonation', 'harassment', 'other')),
  -- Open, passed to a manager or an admin; or closed: held, hidden or dismissed.
  CONSTRAINT "reports_status_check" CHECK ("status" IN ('open', 'manager', 'admin', 'held', 'hidden', 'dismissed')),
  CONSTRAINT "reports_closed_check" CHECK (("status" IN ('open', 'manager', 'admin')) = ("closed_at" IS NULL))
);
-- What was reported, as one key: the comment, else the collection, else the hub.
CREATE INDEX "reports_target_idx" ON "reports" ("kind", (COALESCE("comment_id", "collection_id", "hub_id")));
CREATE INDEX "reports_open_idx" ON "reports" ("created_at" DESC) WHERE "closed_at" IS NULL;
-- One open report per person on the same thing.
CREATE UNIQUE INDEX "reports_one_open_key" ON "reports"
  ("reporter_user_id", "kind", (COALESCE("comment_id", "collection_id", "hub_id")))
  WHERE "closed_at" IS NULL;
CREATE INDEX "reports_reporter_idx" ON "reports" ("reporter_user_id", "created_at");
CREATE TRIGGER reports_set_updated_at BEFORE UPDATE ON "reports"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- A comment the team hid: the hub's people see it, marked, and can't show it to readers again.
ALTER TABLE "collection_comments" ADD COLUMN "hidden_by_team" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "collection_comments" ADD CONSTRAINT "collection_comments_hidden_by_team_check"
  CHECK (NOT "hidden_by_team" OR "state" = 'hidden');
