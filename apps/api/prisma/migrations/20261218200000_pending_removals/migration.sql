-- An account deleted here whose account at the sign-in service is still to remove: people/remove is
-- retried until it answers (it answers the same for one already gone). Only the subject is kept.
CREATE TABLE "pending_removals" (
    "auth_subject" VARCHAR(32) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "pending_removals_pkey" PRIMARY KEY ("auth_subject"),
    CONSTRAINT "pending_removals_attempts_check" CHECK ("attempts" >= 0)
);

CREATE INDEX "pending_removals_next_attempt_at_idx" ON "pending_removals"("next_attempt_at");
