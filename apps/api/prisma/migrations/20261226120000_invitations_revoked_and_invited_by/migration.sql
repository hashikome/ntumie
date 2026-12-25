-- A revoked invitation stays listed (30 days, then it goes); who invited a member, and when they
-- joined the team. Additive and nullable: nothing existing is rewritten but the team's backfill.

ALTER TABLE "service_invitations" ADD COLUMN "revoked_at" TIMESTAMPTZ(6);
ALTER TABLE "hub_invitations" ADD COLUMN "revoked_at" TIMESTAMPTZ(6);

ALTER TABLE "hub_members" ADD COLUMN "invited_by_id" UUID;
ALTER TABLE "hub_members" ADD CONSTRAINT "hub_members_invited_by_id_fkey"
  FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "team_members" ADD COLUMN "invited_by_id" UUID;
ALTER TABLE "team_members" ADD COLUMN "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now();
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_invited_by_id_fkey"
  FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "hubs" ADD COLUMN "owner_since" TIMESTAMPTZ(6) NOT NULL DEFAULT now();
UPDATE "hubs" SET "owner_since" = "created_at";

-- Today's team: joined when their role began unless an accepted invitation says otherwise, and
-- invited by whoever sent the invitation they accepted.
UPDATE "team_members" t SET "joined_at" = t."since";
UPDATE "team_members" t
   SET "invited_by_id" = i."invited_by_id", "joined_at" = LEAST(t."since", i."updated_at")
  FROM "service_invitations" i
 WHERE i."id" = t."invitation_id" AND i."state" = 'accepted';
