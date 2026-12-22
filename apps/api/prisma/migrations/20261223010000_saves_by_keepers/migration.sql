-- Whether a save was made by someone who keeps the collection (a role in its hub, or a direct
-- contributor), decided when it is made. Counts of readers' saves leave these out, and a role given
-- or taken later never changes a count, so a count can't reveal whether someone saved.
ALTER TABLE collection_saves ADD COLUMN by_keeper boolean NOT NULL DEFAULT false;

UPDATE collection_saves s SET by_keeper = true
FROM collections c JOIN hubs h ON h.id = c.hub_id
WHERE c.id = s.collection_id
  AND (h.owner_user_id = s.user_id
    OR EXISTS (SELECT 1 FROM hub_members m WHERE m.hub_id = h.id AND m.user_id = s.user_id)
    OR EXISTS (SELECT 1 FROM collection_shares cs
      WHERE cs.collection_id = s.collection_id AND cs.user_id = s.user_id AND cs.role = 'contributor'));
