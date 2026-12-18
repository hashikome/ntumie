-- The country a team member acted from, as the network reports it (two letters); never an address
-- or device. Only the team's own actions carry it.
ALTER TABLE "audit_logs" ADD COLUMN "country" VARCHAR(2);
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_country_check"
  CHECK ("country" IS NULL OR ("country" ~ '^[A-Z]{2}$' AND "category" = 'operation'));
