-- The account's plan: private collections are a premium feature (no plans are sold yet; premium is
-- set in the database only).
ALTER TABLE users ADD COLUMN plan VARCHAR(16) NOT NULL DEFAULT 'free';
ALTER TABLE users ADD CONSTRAINT users_plan_check CHECK (plan IN ('free', 'premium'));
