-- A save keeps the collection's title as the person last saw it, so a save they can no longer
-- read shows that title and nothing live (slice 2 security review).
ALTER TABLE "collection_saves" ADD COLUMN "title" VARCHAR(255) NOT NULL DEFAULT '';
UPDATE "collection_saves" s SET "title" = c."title" FROM "collections" c WHERE c."id" = s."collection_id";
