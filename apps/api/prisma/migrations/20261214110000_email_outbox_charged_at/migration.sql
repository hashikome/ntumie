-- A message is charged to the daily share once, however many tries it takes.
ALTER TABLE "email_outbox" ADD COLUMN "charged_at" TIMESTAMPTZ(6);
