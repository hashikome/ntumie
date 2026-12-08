-- The collection's owner pins one question to the top of its discussion (YouTube's pin). The pin lives
-- on the comment, so pinning never changes the collection's own updated_at.
ALTER TABLE collection_comments ADD COLUMN pinned_at timestamptz(6);
ALTER TABLE collection_comments ADD CONSTRAINT collection_comments_pin_question
  CHECK (pinned_at IS NULL OR (parent_id IS NULL AND state = 'visible'));
CREATE UNIQUE INDEX collection_comments_one_pin ON collection_comments (collection_id)
  WHERE pinned_at IS NOT NULL;
