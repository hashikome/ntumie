-- Slice 4, step 2: sign-in through auth's service. Each person is linked to their account at auth
-- and keeps that account's own names; Ntumie records when each passkey there was added and last
-- used. Additive: the sign-in in place keeps working beside it until step 3 replaces it.

-- The account at auth: Zitadel's numeric user ID, linked on the person's first sign-in through auth
-- by their proved address, and never reused.
ALTER TABLE users
  ADD COLUMN auth_subject VARCHAR(32),
  ADD COLUMN given_name VARCHAR(200),
  ADD COLUMN family_name VARCHAR(200),
  ADD CONSTRAINT users_auth_subject_check CHECK (auth_subject ~ '^[0-9]{1,32}$'),
  -- Every account at auth has both names, or (an older one) neither.
  ADD CONSTRAINT users_names_check CHECK ((given_name IS NULL) = (family_name IS NULL)),
  ADD CONSTRAINT users_given_name_check CHECK (given_name <> ''),
  ADD CONSTRAINT users_family_name_check CHECK (family_name <> '');
CREATE UNIQUE INDEX users_auth_subject_key ON users (auth_subject);

-- A passkey at auth: auth keeps its ID and name; Ntumie when it was added and last used. The
-- browser's credential ID says which passkey signed in.
CREATE TABLE sign_in_passkeys (
  id UUID NOT NULL DEFAULT uuidv7(),
  user_id UUID NOT NULL,
  passkey_id VARCHAR(64) NOT NULL,
  credential_id VARCHAR(512) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ(6),
  CONSTRAINT sign_in_passkeys_pkey PRIMARY KEY (id),
  CONSTRAINT sign_in_passkeys_passkey_id_check CHECK (passkey_id <> ''),
  CONSTRAINT sign_in_passkeys_credential_id_check CHECK (credential_id <> '')
);
CREATE UNIQUE INDEX sign_in_passkeys_user_id_passkey_id_key ON sign_in_passkeys (user_id, passkey_id);
CREATE UNIQUE INDEX sign_in_passkeys_user_id_credential_id_key
  ON sign_in_passkeys (user_id, credential_id);
ALTER TABLE sign_in_passkeys ADD CONSTRAINT sign_in_passkeys_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE NO ACTION;
