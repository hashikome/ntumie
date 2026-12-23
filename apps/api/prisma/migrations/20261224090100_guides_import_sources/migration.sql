-- The official guides named Pocket, which Import doesn't read, in two places: the title of the
-- "November 2026" link in What's new, and the title of the Help page's link metadata, which the
-- guides wrote from that same link. The guides are made once and then edited live by the admin, so
-- each changes only where it is still the text first written: an edit made since is kept.
UPDATE "resources" r
SET "title_override" = 'Import from Chrome, Edge, Firefox, Safari or a CSV'
FROM "collections" c
WHERE r."collection_id" = c."id"
  AND c."hub_id" = '019af0a0-0000-7000-8000-000000000002'
  AND r."kind" = 'external_link'
  AND r."title_override" = 'Import from Chrome, Firefox, Safari and Pocket';

UPDATE "link_metadata"
SET "title" = 'Import from Chrome, Edge, Firefox, Safari or a CSV'
WHERE "url" LIKE '%/help/imports'
  AND "title" = 'Import from Chrome, Firefox, Safari and Pocket';
