-- A hold keeps what the public saw when it was placed: the collection's title, its hub's handle and
-- how many links it had. The team's held list shows these, never the collection itself.
ALTER TABLE collection_holds
  ADD COLUMN title VARCHAR(255),
  ADD COLUMN hub_handle VARCHAR(60),
  ADD COLUMN links INTEGER;

UPDATE collection_holds hold
SET title = c.title,
    hub_handle = h.handle,
    links = (SELECT count(*) FROM resources r
             WHERE r.collection_id = c.id AND r.kind = 'external_link')
FROM collections c
JOIN hubs h ON h.id = c.hub_id
WHERE c.id = hold.collection_id;

ALTER TABLE collection_holds
  ALTER COLUMN title SET NOT NULL,
  ALTER COLUMN hub_handle SET NOT NULL,
  ALTER COLUMN links SET NOT NULL,
  ADD CONSTRAINT collection_holds_links_check CHECK (links >= 0);
