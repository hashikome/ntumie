-- Notifications as stored events, in the app only: one row per recipient per event, written in the
-- event's own transaction (a publish fans out to its hub's subscribers in one statement). A row holds
-- ids and a small detail, never names, titles or authored text; its sentence is drawn when read.
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  recipient_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind varchar(32) NOT NULL CHECK (kind IN (
    'question',
    'reply',
    'share',
    'publish',
    'subscriber',
    'import_ready',
    'import_done',
    'collection_held',
    'collection_released',
    'hub_held',
    'hub_released',
    'hub_handed',
    'hub_closed',
    'hub_reopened',
    'hub_hidden',
    'hub_deleting',
    'report_closed',
    'account_restored'
  )),
  -- A deleted account's notices go with it, to it and from it.
  actor_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  -- What's gone reads as "a hub" or "a collection": an outcome notice outlives what it's about.
  hub_id uuid REFERENCES hubs(id) ON DELETE SET NULL,
  collection_id uuid REFERENCES collections(id) ON DELETE SET NULL,
  -- The thread a question or reply belongs to.
  comment_id uuid REFERENCES collection_comments(id) ON DELETE CASCADE,
  report_id uuid REFERENCES reports(id) ON DELETE SET NULL,
  -- The team's action, whose reason is read from the audit row, never copied.
  audit_log_id uuid REFERENCES audit_logs(id) ON DELETE SET NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object'),
  -- One notice per recurring fact (a subscriber per hub), whatever it repeats.
  dedupe_key varchar(120),
  created_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_recipient_created ON notifications (recipient_user_id, created_at DESC, id DESC);
CREATE UNIQUE INDEX uq_notifications_recipient_dedupe ON notifications (recipient_user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
CREATE INDEX idx_notifications_created ON notifications (created_at);

-- A collection reaches its hub's subscribers once, the first time it becomes Public.
ALTER TABLE collections ADD COLUMN published_at timestamptz(6);
UPDATE collections SET published_at = created_at WHERE visibility = 'public';

-- Clear all goes: the list is the history of who did what, and the badge already resets.
ALTER TABLE users DROP COLUMN notifications_cleared_at;
