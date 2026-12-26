-- When anyone but its hub's owner could first read a collection. Verify identity counts only
-- collections never read by anyone else: a past reader still knows a collection's title and links.
-- Set by the triggers below on every path that lets someone else read it; never cleared.
ALTER TABLE "collections" ADD COLUMN "shared_at" TIMESTAMPTZ(6);

-- Existing collections: who read them before is not recorded, so every one counts as shared since
-- it was made. Only collections made from here on, with the triggers below, can count.
UPDATE "collections" SET "shared_at" = "created_at";

-- A collection made public or link, or moved into a hub with someone else in it.
CREATE FUNCTION public.collection_mark_shared() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.shared_at IS NULL AND (
       NEW.visibility <> 'private'
       OR EXISTS (SELECT 1 FROM public.hub_members m WHERE m.hub_id = NEW.hub_id)
     ) THEN
    NEW.shared_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER collections_mark_shared BEFORE INSERT OR UPDATE OF visibility, hub_id ON public.collections
  FOR EACH ROW EXECUTE FUNCTION public.collection_mark_shared();

-- A collection shared with someone or an invitation sent for it.
CREATE FUNCTION public.collection_access_marks_shared() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE public.collections SET shared_at = now() WHERE id = NEW.collection_id AND shared_at IS NULL;
  RETURN NULL;
END;
$$;

CREATE TRIGGER collection_shares_mark_shared AFTER INSERT ON public.collection_shares
  FOR EACH ROW EXECUTE FUNCTION public.collection_access_marks_shared();
CREATE TRIGGER collection_invitations_mark_shared AFTER INSERT ON public.collection_invitations
  FOR EACH ROW EXECUTE FUNCTION public.collection_access_marks_shared();

-- Someone added to a hub reads every collection in it.
CREATE FUNCTION public.hub_member_marks_shared() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE public.collections SET shared_at = now() WHERE hub_id = NEW.hub_id AND shared_at IS NULL;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hub_members_mark_shared AFTER INSERT ON public.hub_members
  FOR EACH ROW EXECUTE FUNCTION public.hub_member_marks_shared();
