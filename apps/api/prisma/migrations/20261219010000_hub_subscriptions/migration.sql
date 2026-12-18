-- Subscriptions to hubs (slice 6): who follows a hub, muted or not, its count, and each day's gains
-- and losses for the hub's Analytics. Keyed by IDs, so a handle rename never breaks one.

CREATE TABLE hub_subscriptions (
  hub_id uuid NOT NULL REFERENCES hubs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Muted: still subscribed and counted, but its new collections never notify.
  muted boolean NOT NULL DEFAULT false,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  updated_at timestamptz(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (hub_id, user_id)
);
CREATE INDEX idx_hub_subscriptions_user_id ON hub_subscriptions (user_id);
CREATE INDEX idx_hub_subscriptions_hub_created ON hub_subscriptions (hub_id, created_at DESC);
CREATE TRIGGER hub_subscriptions_set_updated_at BEFORE UPDATE ON hub_subscriptions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Counts only, never who: subscribers gained and lost on each UTC day.
CREATE TABLE hub_daily_subscribers (
  hub_id uuid NOT NULL REFERENCES hubs(id) ON DELETE CASCADE,
  day date NOT NULL,
  gained integer NOT NULL DEFAULT 0 CHECK (gained >= 0),
  lost integer NOT NULL DEFAULT 0 CHECK (lost >= 0),
  PRIMARY KEY (hub_id, day)
);

ALTER TABLE hubs ADD COLUMN subscriber_count integer NOT NULL DEFAULT 0;
ALTER TABLE hubs ADD CONSTRAINT hubs_subscriber_count_check CHECK (subscriber_count >= 0);

CREATE FUNCTION public.hub_subscriber_counts() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  hub uuid := CASE WHEN TG_OP = 'INSERT' THEN NEW.hub_id ELSE OLD.hub_id END;
  step integer := CASE WHEN TG_OP = 'INSERT' THEN 1 ELSE -1 END;
BEGIN
  UPDATE public.hubs SET subscriber_count = subscriber_count + step WHERE id = hub;
  -- A hub being deleted takes its subscriptions with it: nothing to count then.
  INSERT INTO public.hub_daily_subscribers (hub_id, day, gained, lost)
  SELECT hub, (now() AT TIME ZONE 'UTC')::date, greatest(step, 0), greatest(-step, 0)
   WHERE EXISTS (SELECT 1 FROM public.hubs WHERE id = hub)
  ON CONFLICT (hub_id, day) DO UPDATE
    SET gained = hub_daily_subscribers.gained + excluded.gained,
        lost = hub_daily_subscribers.lost + excluded.lost;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hub_subscriptions_count
  AFTER INSERT OR DELETE ON public.hub_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.hub_subscriber_counts();

-- The hub's own people never subscribe to it: joining ends a subscription.
CREATE FUNCTION public.hub_member_unsubscribes() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  DELETE FROM public.hub_subscriptions WHERE hub_id = NEW.hub_id AND user_id = NEW.user_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hub_members_unsubscribe
  AFTER INSERT ON public.hub_members
  FOR EACH ROW EXECUTE FUNCTION public.hub_member_unsubscribes();

-- Counts are derived, not hub edits: they never move the hub's updated_at.
CREATE OR REPLACE FUNCTION public.set_hub_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF (to_jsonb(NEW) - 'collection_count' - 'public_collection_count' - 'subscriber_count' - 'updated_at')
     IS DISTINCT FROM
     (to_jsonb(OLD) - 'collection_count' - 'public_collection_count' - 'subscriber_count' - 'updated_at') THEN
    NEW.updated_at = now();
  END IF;
  RETURN NEW;
END;
$$;
