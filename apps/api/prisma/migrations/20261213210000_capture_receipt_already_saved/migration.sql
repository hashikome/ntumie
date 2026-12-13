-- Save a link answers alreadySaved when the link was in the collection; a replay of the same
-- operation answers the same.
ALTER TABLE capture_receipts ADD COLUMN already_saved BOOLEAN NOT NULL DEFAULT false;
