-- Person profiles are gone (the owner's go, 8 December 2026): their saved-collections switch and their
-- share records go with them. A share's opens are deleted with it (ON DELETE CASCADE).
DELETE FROM share_entries WHERE kind = 'profile';
ALTER TABLE share_entries DROP CONSTRAINT share_entries_target_check;
ALTER TABLE share_entries ADD CONSTRAINT share_entries_target_check CHECK (
  (kind = 'site' AND resource_id IS NULL) OR
  (kind IN ('hub', 'collection') AND resource_id IS NOT NULL)
);
ALTER TABLE users DROP COLUMN show_saved_collections;
