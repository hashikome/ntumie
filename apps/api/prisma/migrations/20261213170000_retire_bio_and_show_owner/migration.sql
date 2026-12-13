-- Slice 2 retires the profile bio and the hub's "Show owner" (Paul, 13 December 2026: "if they are
-- not in the new design then we retire them"). A comment's author links to their hub whenever it's public.
ALTER TABLE "users" DROP COLUMN "bio";
ALTER TABLE "hubs" DROP COLUMN "show_owner";
