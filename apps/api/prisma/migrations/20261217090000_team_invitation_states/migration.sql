-- Team invitations are accepted with the invited address's own session (slice 4, step 4): no
-- invitation waits for an emailed code any more, and none is declined, only left to lapse.
-- Those that were waiting can't complete, so they end as cancelled.
UPDATE "service_invitations" SET "state" = 'cancelled', "version" = "version" + 1
WHERE "state" IN ('verifying', 'declined');

ALTER TABLE "service_invitations" DROP CONSTRAINT "service_invitation_state";
ALTER TABLE "service_invitations" ADD CONSTRAINT "service_invitation_state"
    CHECK ("state" IN ('pending', 'accepted', 'cancelled'));

DROP INDEX "service_invitations_pending_email";
CREATE UNIQUE INDEX "service_invitations_pending_email" ON "service_invitations" ("email")
    WHERE "state" = 'pending';
