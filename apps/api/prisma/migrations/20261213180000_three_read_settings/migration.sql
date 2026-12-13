-- Slice 2, step 2: three read settings replace published + link sharing (Paul, 13 December 2026).
-- public: anyone can find and read it; link: anyone with its link (?k=<key>); private: only you and
-- the people you add. The link key is derived, never stored: HMAC(server secret, id + link_nonce);
-- Reset link makes a new nonce, and the nonce is kept when the setting changes so Undo restores the
-- same link. Hashed show-once share tokens (?s=) and remembered link shares go.

-- 1. The setting, and the link's nonce.
ALTER TABLE collections ADD COLUMN visibility VARCHAR(16) NOT NULL DEFAULT 'public';
ALTER TABLE collections ADD COLUMN link_nonce VARCHAR(32);
UPDATE collections SET visibility = CASE
  WHEN published THEN 'public'
  WHEN link_sharing_enabled THEN 'link'
  ELSE 'private'
END;
UPDATE collections SET link_nonce = replace(gen_random_uuid()::text, '-', '') WHERE visibility = 'link';
ALTER TABLE collections ADD CONSTRAINT collections_visibility_check
  CHECK (visibility IN ('public', 'link', 'private'));
ALTER TABLE collections ADD CONSTRAINT collections_link_nonce_check
  CHECK (visibility <> 'link' OR link_nonce IS NOT NULL);

-- 2. What depends on published goes before the column: the hub-counts trigger, the search indexes.
DROP TRIGGER collections_hub_counts ON public.collections;
DROP FUNCTION public.hub_collection_counts();
DROP INDEX idx_collections_search;
DROP INDEX idx_collections_title_trgm;
DROP INDEX idx_collections_published_updated_at;
ALTER TABLE collections DROP COLUMN published;
ALTER TABLE collections DROP COLUMN link_sharing_enabled;
ALTER TABLE collections DROP COLUMN share_token_hash;

-- 3. The hub counts its public collections (ADR-0069: a hub is public only with one).
ALTER TABLE hubs DROP CONSTRAINT hubs_collection_counts_check;
ALTER TABLE hubs RENAME COLUMN published_collection_count TO public_collection_count;
ALTER TABLE hubs ADD CONSTRAINT hubs_collection_counts_check
  CHECK (collection_count >= 0 AND public_collection_count >= 0
         AND public_collection_count <= collection_count);

CREATE FUNCTION public.hub_collection_counts() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE public.hubs
       SET collection_count = collection_count - 1,
           public_collection_count = public_collection_count - (CASE WHEN OLD.visibility = 'public' THEN 1 ELSE 0 END)
     WHERE id = OLD.hub_id;
  END IF;
  IF TG_OP IN ('UPDATE', 'INSERT') THEN
    UPDATE public.hubs
       SET collection_count = collection_count + 1,
           public_collection_count = public_collection_count + (CASE WHEN NEW.visibility = 'public' THEN 1 ELSE 0 END)
     WHERE id = NEW.hub_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER collections_hub_counts
  AFTER INSERT OR DELETE OR UPDATE OF hub_id, visibility ON public.collections
  FOR EACH ROW EXECUTE FUNCTION public.hub_collection_counts();

-- Counts are derived, not hub edits: they never move the hub's updated_at.
CREATE OR REPLACE FUNCTION public.set_hub_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF (to_jsonb(NEW) - 'collection_count' - 'public_collection_count' - 'updated_at')
     IS DISTINCT FROM
     (to_jsonb(OLD) - 'collection_count' - 'public_collection_count' - 'updated_at') THEN
    NEW.updated_at = now();
  END IF;
  RETURN NEW;
END;
$$;

UPDATE public.hubs h
   SET collection_count = coalesce(c.total, 0), public_collection_count = coalesce(c.public, 0)
  FROM (SELECT hub.id AS hub_id, count(col.id)::int AS total,
               count(col.id) FILTER (WHERE col.visibility = 'public')::int AS public
          FROM public.hubs hub LEFT JOIN public.collections col ON col.hub_id = hub.id
         GROUP BY hub.id) c
 WHERE c.hub_id = h.id;

-- 4. Visitors only ever search public collections.
CREATE INDEX idx_collections_search ON collections
  USING gin (public.collection_search_vector(title, description)) WHERE visibility = 'public';
CREATE INDEX idx_collections_title_trgm ON collections
  USING gin (lower(title) gin_trgm_ops) WHERE visibility = 'public';
CREATE INDEX idx_collections_visibility_updated_at ON collections (visibility, updated_at DESC);

-- 5. A new collection remembers the person's last choice; imported folders take one of the three.
ALTER TABLE users ADD COLUMN new_collection_visibility VARCHAR(16);
UPDATE users SET new_collection_visibility = CASE
  WHEN new_collection_published IS TRUE THEN 'public'
  WHEN new_collection_published IS FALSE THEN 'private'
END;
ALTER TABLE users DROP COLUMN new_collection_published;
ALTER TABLE users ADD CONSTRAINT users_new_collection_visibility_check
  CHECK (new_collection_visibility IS NULL OR new_collection_visibility IN ('public', 'link', 'private'));

ALTER TABLE import_folders ADD COLUMN visibility VARCHAR(16) NOT NULL DEFAULT 'public';
UPDATE import_folders SET visibility = CASE WHEN published THEN 'public' ELSE 'private' END;
ALTER TABLE import_folders DROP COLUMN published;
ALTER TABLE import_folders ADD CONSTRAINT import_folders_visibility_check
  CHECK (visibility IN ('public', 'link', 'private'));

-- A save made through a link-only collection's key remembers the nonce in force, so it stays open
-- only while that link still works.
ALTER TABLE collection_saves ADD COLUMN link_nonce VARCHAR(32);

-- 6. Shared with me lists only people added (prototype): remembered link shares go, and with them
-- the share's source.
DELETE FROM collection_shares WHERE source = 'link';
ALTER TABLE collection_shares DROP COLUMN source;

-- 7. The audit log keeps every old action (existing rows still pass and render) and adds the new two.
ALTER TABLE audit_logs DROP CONSTRAINT audit_content_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_content_check CHECK (
  category <> 'content' OR (hub_id IS NOT NULL AND actor_user_id IS NOT NULL
    AND action IN (
    'collection.published',
    'collection.unpublished',
    'collection.visibility_changed',
    'collection.deleted',
    'collection.transferred_out',
    'collection.transferred_in',
    'share.granted',
    'share.revoked',
    'link.enabled',
    'link.rotated',
    'link.disabled',
    'link.reset',
    'hub.handle_changed',
    'hub.name_changed',
    'audit.read',
    'collection.created',
    'collection.updated',
    'item.link_added',
    'item.reference_added',
    'item.section_added',
    'item.updated',
    'item.removed',
    'items.reordered',
    'items.imported',
    'comment.hidden',
    'comment.shown',
    'comment.answer_marked',
    'comment.answer_unmarked'
)));
