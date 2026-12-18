-- The notice groups a person turned off (Settings › Notifications). Off groups are filtered when
-- read, from the list and the badge alike; the always-on notices have no group here.
ALTER TABLE users ADD COLUMN notifications_off varchar(16)[] NOT NULL DEFAULT '{}'
  CONSTRAINT users_notifications_off_check CHECK (
    notifications_off <@ ARRAY['comments', 'sharing', 'subscriptions', 'subscribers', 'imports']::varchar(16)[]
  );
