-- Slice 4, step 3: Ntumie's own sessions, after a sign-in through auth's service. A new table, so
-- the release before it keeps its own; better-auth's tables are dropped by a later migration.

-- The cookie carries a random token; only its SHA-256 is kept. `verified_at` is when a passkey or
-- the authenticator last proved the person; `auth_session` is auth's signed session, ended with
-- this one; `refresh_token` is sealed with the server's key, for Confirm it's you.
CREATE TABLE user_sessions (
  id UUID NOT NULL DEFAULT uuidv7(),
  user_id UUID NOT NULL,
  token_hash VARCHAR(64) NOT NULL,
  method VARCHAR(16) NOT NULL,
  auth_session VARCHAR(512) NOT NULL,
  refresh_token TEXT NOT NULL,
  verified_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT user_sessions_pkey PRIMARY KEY (id),
  CONSTRAINT user_sessions_method_check
    CHECK (method IN ('passkey', 'password', 'authenticator', 'new-account')),
  CONSTRAINT user_sessions_token_hash_check CHECK (token_hash ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX user_sessions_token_hash_key ON user_sessions (token_hash);
CREATE INDEX user_sessions_user_id_idx ON user_sessions (user_id);
ALTER TABLE user_sessions ADD CONSTRAINT user_sessions_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE NO ACTION;
