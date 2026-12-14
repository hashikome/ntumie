-- A person can own several hubs (slice 3). Each hub still has exactly one owner.
ALTER TABLE hubs DROP CONSTRAINT hubs_owner_user_id_key;
CREATE INDEX hubs_owner_user_id_idx ON hubs (owner_user_id);

-- The hub a person is in: a preference the API checks against their role in it every time.
ALTER TABLE users ADD COLUMN current_hub_id UUID;
ALTER TABLE users ADD CONSTRAINT users_current_hub_id_fkey
  FOREIGN KEY (current_hub_id) REFERENCES hubs(id) ON DELETE SET NULL ON UPDATE NO ACTION;
CREATE INDEX users_current_hub_id_idx ON users (current_hub_id);
-- Until now each person owned at most one hub: it becomes their current hub.
UPDATE users u SET current_hub_id = h.id FROM hubs h WHERE h.owner_user_id = u.id;
