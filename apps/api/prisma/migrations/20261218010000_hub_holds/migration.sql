-- A hub held by the service's team: its page and every collection out of sight for everyone outside
-- the hub until it's released (availability.ts). One row per hub; a release keeps it, inactive.
CREATE TABLE "hub_holds" (
  "hub_id" UUID NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "reason" VARCHAR(500) NOT NULL,
  "actor_user_id" UUID NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "hub_holds_pkey" PRIMARY KEY ("hub_id"),
  CONSTRAINT "hub_holds_version_check" CHECK ("version" > 0),
  CONSTRAINT "hub_holds_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE CASCADE
);
CREATE TRIGGER hub_holds_set_updated_at BEFORE UPDATE ON "hub_holds"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- A hub the team's admin closed (a held hub whose owner is gone or abusive): deleted like any hub
-- (deleted_at, delete_after, purged with its content), but out of sight for its owner too, who can't
-- restore it; only the admin reopens it within the 30 days.
ALTER TABLE "hubs" ADD COLUMN "closed_by_team" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "hubs" ADD CONSTRAINT "hubs_closed_by_team_check"
  CHECK (NOT "closed_by_team" OR "deleted_at" IS NOT NULL);
