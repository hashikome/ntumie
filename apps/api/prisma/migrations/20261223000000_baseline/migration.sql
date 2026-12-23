-- The schema as one baseline: the database was rebuilt from empty when the complete redesign was
-- released, so no earlier migration exists. Triggers, CHECK constraints and partial unique indexes
-- live only here; a generated diff must never drop them.

--
-- PostgreSQL database dump
--

--
-- Name: pg_trgm; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;

--
-- Name: adjust_collection_tag(uuid, uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adjust_collection_tag(collection uuid, tag uuid, delta integer) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF delta > 0 THEN
    INSERT INTO collection_tags (collection_id, tag_id, item_count)
    VALUES (collection, tag, delta)
    ON CONFLICT (collection_id, tag_id) DO UPDATE
    SET item_count = collection_tags.item_count + EXCLUDED.item_count;
  ELSE
    UPDATE collection_tags SET item_count = item_count + delta
    WHERE collection_id = collection AND tag_id = tag;
    DELETE FROM collection_tags
    WHERE collection_id = collection AND tag_id = tag AND item_count = 0;
  END IF;
END;
$$;

--
-- Name: collection_search_vector(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.collection_search_vector(title text, description text) RETURNS tsvector
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    AS $$
  SELECT setweight(to_tsvector('simple', coalesce(title, '')), 'A')
      || setweight(to_tsvector('simple', coalesce(description, '')), 'B')
$$;

--
-- Name: hub_collection_counts(); Type: FUNCTION; Schema: public; Owner: -
--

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

--
-- Name: hub_member_unsubscribes(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.hub_member_unsubscribes() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  DELETE FROM public.hub_subscriptions WHERE hub_id = NEW.hub_id AND user_id = NEW.user_id;
  RETURN NULL;
END;
$$;

--
-- Name: hub_search_vector(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.hub_search_vector(name text, handle text, description text) RETURNS tsvector
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    AS $$
  SELECT setweight(to_tsvector('simple', coalesce(name, '')), 'A')
      || setweight(to_tsvector('simple', replace(coalesce(handle, ''), '-', ' ')), 'A')
      || setweight(to_tsvector('simple', coalesce(description, '')), 'B')
$$;

--
-- Name: hub_subscriber_counts(); Type: FUNCTION; Schema: public; Owner: -
--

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

--
-- Name: immutable_item_tag_keys(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.immutable_item_tag_keys() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF (OLD.item_id, OLD.tag_id) IS DISTINCT FROM (NEW.item_id, NEW.tag_id) THEN
    RAISE EXCEPTION 'item tag association keys are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

--
-- Name: reserve_hub_handle(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reserve_hub_handle() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Re-saving the current handle neither retires it nor extends the cooldown.
    IF NEW.handle = OLD.handle THEN RETURN NEW; END IF;
    IF OLD.handle_changed_at IS NOT NULL
      AND clock_timestamp() < OLD.handle_changed_at + interval '720 hours' THEN
      RAISE EXCEPTION 'Hub handle change cooldown' USING ERRCODE = '23514',
        CONSTRAINT = 'hub_handle_change_cooldown';
    END IF;
    NEW.handle_changed_at := clock_timestamp();
  ELSE
    -- The initial generated handle can be customized immediately.
    NEW.handle_changed_at := NULL;
  END IF;
  -- Deliberately no ON CONFLICT: even the original hub cannot reuse a retired name.
  INSERT INTO hub_handle_reservations(handle, hub_id) VALUES (NEW.handle, NEW.id);
  RETURN NEW;
END;
$$;

--
-- Name: set_hub_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_hub_updated_at() RETURNS trigger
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

--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

--
-- Name: sync_item_collection_tag(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_item_collection_tag() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE owning_collection uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT collection_id INTO owning_collection FROM resources WHERE id = NEW.item_id;
    PERFORM adjust_collection_tag(owning_collection, NEW.tag_id, 1);
  ELSE
    SELECT collection_id INTO owning_collection FROM resources WHERE id = OLD.item_id;
    -- Resource deletion handles its counts before the parent row disappears.
    IF owning_collection IS NOT NULL THEN
      PERFORM adjust_collection_tag(owning_collection, OLD.tag_id, -1);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

--
-- Name: sync_resource_collection_tags(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_resource_collection_tags() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE assigned_tag uuid;
BEGIN
  IF TG_OP = 'DELETE' OR OLD.collection_id <> NEW.collection_id THEN
    FOR assigned_tag IN SELECT tag_id FROM item_tags WHERE item_id = OLD.id ORDER BY tag_id LOOP
      PERFORM adjust_collection_tag(OLD.collection_id, assigned_tag, -1);
      IF TG_OP = 'UPDATE' THEN
        PERFORM adjust_collection_tag(NEW.collection_id, assigned_tag, 1);
      END IF;
    END LOOP;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    id uuid DEFAULT uuidv7() NOT NULL,
    category character varying(16) DEFAULT 'content'::character varying NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    actor_kind character varying(16) DEFAULT 'user'::character varying NOT NULL,
    actor_user_id uuid,
    authority character varying(128),
    hub_id uuid,
    target_user_id uuid,
    collection_id uuid,
    resource_id uuid,
    invitation_id uuid,
    action character varying(48) NOT NULL,
    role character varying(16),
    reason character varying(500),
    outcome character varying(16),
    before_state character varying(48),
    after_state character varying(48),
    request_id character varying(64),
    operation_id uuid,
    payload_hash character varying(64),
    result_version integer,
    country character varying(2),
    facts jsonb,
    CONSTRAINT audit_actor_check CHECK (((((actor_kind)::text = 'user'::text) AND (actor_user_id IS NOT NULL) AND (authority IS NULL)) OR (((actor_kind)::text = 'deployment'::text) AND (actor_user_id IS NULL) AND (authority IS NOT NULL)) OR (((actor_kind)::text = 'invitee'::text) AND (invitation_id IS NOT NULL) AND (authority IS NOT NULL)) OR (((category)::text = 'authentication'::text) AND ((actor_kind)::text = 'anonymous'::text) AND (actor_user_id IS NULL) AND (authority IS NULL)))),
    CONSTRAINT audit_category_check CHECK (((category)::text = ANY ((ARRAY['content'::character varying, 'operation'::character varying, 'authentication'::character varying])::text[]))),
    CONSTRAINT audit_content_check CHECK ((((category)::text <> 'content'::text) OR ((hub_id IS NOT NULL) AND (actor_user_id IS NOT NULL) AND ((action)::text = ANY ((ARRAY['collection.published'::character varying, 'collection.unpublished'::character varying, 'collection.visibility_changed'::character varying, 'collection.deleted'::character varying, 'collection.transferred_out'::character varying, 'collection.transferred_in'::character varying, 'share.granted'::character varying, 'share.revoked'::character varying, 'share.invited'::character varying, 'share.invitation_changed'::character varying, 'share.invitation_revoked'::character varying, 'link.enabled'::character varying, 'link.rotated'::character varying, 'link.disabled'::character varying, 'link.reset'::character varying, 'hub.handle_changed'::character varying, 'hub.name_changed'::character varying, 'hub.started'::character varying, 'hub.description_changed'::character varying, 'hub.picture_changed'::character varying, 'hub.member_invited'::character varying, 'hub.member_invitation_resent'::character varying, 'hub.member_invitation_revoked'::character varying, 'hub.member_joined'::character varying, 'hub.member_role_changed'::character varying, 'hub.member_removed'::character varying, 'hub.member_left'::character varying, 'hub.hidden'::character varying, 'hub.shown'::character varying, 'hub.deleted'::character varying, 'hub.restored'::character varying, 'hub.transfer_started'::character varying, 'hub.transfer_cancelled'::character varying, 'hub.transfer_accepted'::character varying, 'hub.block'::character varying, 'hub.unblock'::character varying, 'audit.read'::character varying, 'collection.created'::character varying, 'collection.updated'::character varying, 'item.link_added'::character varying, 'item.reference_added'::character varying, 'item.section_added'::character varying, 'item.updated'::character varying, 'item.removed'::character varying, 'items.reordered'::character varying, 'items.imported'::character varying, 'import.complete'::character varying, 'import.undo'::character varying, 'collections.export'::character varying, 'comment.hidden'::character varying, 'comment.shown'::character varying, 'comment.answer_marked'::character varying, 'comment.answer_unmarked'::character varying])::text[]))))),
    CONSTRAINT audit_effect_complete CHECK ((((category)::text <> 'content'::text) OR ((before_state IS NULL) AND (after_state IS NULL) AND (outcome IS NULL)) OR ((before_state IS NOT NULL) AND (after_state IS NOT NULL) AND (outcome IS NOT NULL) AND ((outcome)::text = ANY ((ARRAY['success'::character varying, 'no_change'::character varying])::text[]))))),
    CONSTRAINT audit_logs_country_check CHECK (((country IS NULL) OR (((country)::text ~ '^[A-Z]{2}$'::text) AND ((category)::text = 'operation'::text)))),
    CONSTRAINT audit_logs_facts_bounded CHECK (((facts IS NULL) OR ((jsonb_typeof(facts) = 'object'::text) AND ((facts - ARRAY['format'::text, 'source'::text, 'scope'::text, 'delivery'::text, 'collections'::text, 'referenced'::text, 'links'::text, 'madeCollections'::text, 'madeSections'::text, 'attention'::text, 'removedCollections'::text, 'keptCollections'::text]) = '{}'::jsonb)))),
    CONSTRAINT audit_outcome_check CHECK ((((category)::text = 'content'::text) OR (outcome IS NOT NULL))),
    CONSTRAINT audit_role_check CHECK (((role IS NULL) OR ((role)::text = ANY ((ARRAY['viewer'::character varying, 'contributor'::character varying, 'manager'::character varying, 'editor'::character varying])::text[]))))
);

--
-- Name: capture_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.capture_receipts (
    user_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    collection_id uuid NOT NULL,
    fingerprint character varying(64) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    resource_ids uuid[] DEFAULT ARRAY[]::uuid[] NOT NULL,
    already_saved boolean DEFAULT false NOT NULL
);

--
-- Name: collection_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collection_comments (
    id uuid DEFAULT uuidv7() NOT NULL,
    collection_id uuid NOT NULL,
    author_user_id uuid,
    parent_id uuid,
    body text NOT NULL,
    state character varying(16) DEFAULT 'visible'::character varying NOT NULL,
    accepted boolean DEFAULT false NOT NULL,
    hidden_by_user_id uuid,
    version bigint DEFAULT 1 NOT NULL,
    edited_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    item_id uuid,
    section_id uuid,
    pinned_at timestamp(6) with time zone,
    hidden_by_team boolean DEFAULT false NOT NULL,
    CONSTRAINT collection_comments_accepted_reply_check CHECK (((NOT accepted) OR (parent_id IS NOT NULL))),
    CONSTRAINT collection_comments_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 2000))),
    CONSTRAINT collection_comments_hidden_by_team_check CHECK (((NOT hidden_by_team) OR ((state)::text = 'hidden'::text))),
    CONSTRAINT collection_comments_pin_question CHECK (((pinned_at IS NULL) OR ((parent_id IS NULL) AND ((state)::text = 'visible'::text)))),
    CONSTRAINT collection_comments_scope_check CHECK (((parent_id IS NULL) OR ((section_id IS NULL) AND (item_id IS NULL)))),
    CONSTRAINT collection_comments_state_check CHECK (((state)::text = ANY (ARRAY[('visible'::character varying)::text, ('hidden'::character varying)::text, ('deleted'::character varying)::text]))),
    CONSTRAINT collection_comments_version_check CHECK ((version > 0))
);

--
-- Name: collection_daily_views; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collection_daily_views (
    collection_id uuid NOT NULL,
    day date NOT NULL,
    source character varying(16) NOT NULL,
    count integer DEFAULT 0 NOT NULL,
    CONSTRAINT collection_daily_views_count_check CHECK ((count >= 0)),
    CONSTRAINT collection_daily_views_source_check CHECK (((source)::text = ANY ((ARRAY['discover'::character varying, 'search'::character varying, 'hub'::character varying, 'shared'::character varying, 'other'::character varying])::text[])))
);

--
-- Name: collection_holds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collection_holds (
    collection_id uuid NOT NULL,
    active boolean DEFAULT true NOT NULL,
    reason character varying(500) NOT NULL,
    actor_user_id uuid NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    title character varying(255) NOT NULL,
    hub_handle character varying(60) NOT NULL,
    links integer NOT NULL,
    CONSTRAINT collection_holds_links_check CHECK ((links >= 0)),
    CONSTRAINT collection_holds_version_check CHECK ((version > 0))
);

--
-- Name: collection_invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collection_invitations (
    id uuid DEFAULT uuidv7() NOT NULL,
    collection_id uuid NOT NULL,
    email character varying(255) NOT NULL,
    role character varying(16) NOT NULL,
    message character varying(1000),
    invited_by_id uuid,
    token_hash character varying(64) NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT collection_invitations_email_check CHECK ((((email)::text = lower(btrim((email)::text))) AND (length((email)::text) > 0))),
    CONSTRAINT collection_invitations_role_check CHECK (((role)::text = ANY ((ARRAY['viewer'::character varying, 'contributor'::character varying])::text[])))
);

--
-- Name: collection_saves; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collection_saves (
    collection_id uuid NOT NULL,
    user_id uuid NOT NULL,
    saved_at timestamp with time zone DEFAULT now() NOT NULL,
    link_nonce character varying(32),
    title character varying(255) DEFAULT ''::character varying NOT NULL,
    by_keeper boolean DEFAULT false NOT NULL
);

--
-- Name: collection_shares; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collection_shares (
    collection_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role character varying(16) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT collection_shares_role_check CHECK (((role)::text = ANY ((ARRAY['viewer'::character varying, 'contributor'::character varying])::text[])))
);

--
-- Name: collection_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collection_tags (
    collection_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    item_count integer NOT NULL,
    CONSTRAINT collection_tags_item_count_check CHECK ((item_count >= 0))
);

--
-- Name: collections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collections (
    id uuid DEFAULT uuidv7() NOT NULL,
    hub_id uuid NOT NULL,
    title character varying(255) NOT NULL,
    description text,
    creator_user_id uuid,
    version bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    visibility character varying(16) DEFAULT 'public'::character varying NOT NULL,
    link_nonce character varying(32),
    published_at timestamp(6) with time zone,
    CONSTRAINT collections_link_nonce_check CHECK ((((visibility)::text <> 'link'::text) OR (link_nonce IS NOT NULL))),
    CONSTRAINT collections_visibility_check CHECK (((visibility)::text = ANY ((ARRAY['public'::character varying, 'link'::character varying, 'private'::character varying])::text[])))
);

--
-- Name: email_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_outbox (
    id uuid DEFAULT uuidv7() NOT NULL,
    challenge_key character varying(64) NOT NULL,
    recipient_key character varying(64) NOT NULL,
    payload text,
    state character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    available_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    lease_until timestamp(6) with time zone,
    lease_token uuid,
    provider_id text,
    outcome character varying(24),
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    counted boolean DEFAULT false NOT NULL,
    charged_at timestamp(6) with time zone,
    CONSTRAINT email_outbox_attempts CHECK ((attempts >= 0)),
    CONSTRAINT email_outbox_state CHECK (((state)::text = ANY (ARRAY[('pending'::character varying)::text, ('sent'::character varying)::text, ('failed'::character varying)::text, ('expired'::character varying)::text, ('cancelled'::character varying)::text, ('suppressed'::character varying)::text]))),
    CONSTRAINT email_outbox_terminal_payload CHECK ((((state)::text = 'pending'::text) OR (payload IS NULL)))
);

--
-- Name: email_suppressions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_suppressions (
    recipient_key character varying(64) NOT NULL,
    reason character varying(24) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: email_webhooks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_webhooks (
    id text NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: export_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.export_jobs (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    hub_id uuid,
    kind character varying(8) NOT NULL,
    label character varying(300) NOT NULL,
    format character varying(16) NOT NULL,
    collection_ids uuid[] DEFAULT ARRAY[]::uuid[] NOT NULL,
    refs boolean DEFAULT false NOT NULL,
    file_name character varying(200),
    time_zone character varying(100) NOT NULL,
    state character varying(12) DEFAULT 'preparing'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    leased_until timestamp(6) with time zone,
    file bytea,
    size integer,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    ready_at timestamp(6) with time zone,
    expires_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT export_jobs_file_check CHECK ((((state)::text = 'ready'::text) = (file IS NOT NULL))),
    CONSTRAINT export_jobs_file_name_check CHECK ((((state)::text = 'ready'::text) = (file_name IS NOT NULL))),
    CONSTRAINT export_jobs_hub_check CHECK ((((kind)::text = 'export'::text) = (hub_id IS NOT NULL))),
    CONSTRAINT export_jobs_kind_check CHECK (((kind)::text = ANY ((ARRAY['export'::character varying, 'data'::character varying])::text[]))),
    CONSTRAINT export_jobs_size_check CHECK (((size IS NULL) OR ((size >= 0) AND (size <= 52428800)))),
    CONSTRAINT export_jobs_state_check CHECK (((state)::text = ANY ((ARRAY['preparing'::character varying, 'ready'::character varying, 'failed'::character varying])::text[])))
);

--
-- Name: feature_interest; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feature_interest (
    id uuid DEFAULT uuidv7() NOT NULL,
    feature character varying(48) NOT NULL,
    user_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT feature_interest_feature_check CHECK (((feature)::text ~ '^[a-z][a-z_]{1,47}$'::text))
);

--
-- Name: hub_blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hub_blocks (
    hub_id uuid NOT NULL,
    user_id uuid NOT NULL,
    blocked_by_user_id uuid,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL
);

--
-- Name: hub_daily_subscribers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hub_daily_subscribers (
    hub_id uuid NOT NULL,
    day date NOT NULL,
    gained integer DEFAULT 0 NOT NULL,
    lost integer DEFAULT 0 NOT NULL,
    CONSTRAINT hub_daily_subscribers_gained_check CHECK ((gained >= 0)),
    CONSTRAINT hub_daily_subscribers_lost_check CHECK ((lost >= 0))
);

--
-- Name: hub_handle_reservations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hub_handle_reservations (
    id uuid DEFAULT uuidv7() NOT NULL,
    handle character varying(60) NOT NULL,
    hub_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: hub_holds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hub_holds (
    hub_id uuid NOT NULL,
    active boolean DEFAULT true NOT NULL,
    reason character varying(500) NOT NULL,
    actor_user_id uuid NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT hub_holds_version_check CHECK ((version > 0))
);

--
-- Name: hub_invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hub_invitations (
    id uuid DEFAULT uuidv7() NOT NULL,
    hub_id uuid NOT NULL,
    email character varying(255) NOT NULL,
    role character varying(16) NOT NULL,
    invited_by_id uuid,
    token_hash character varying(64) NOT NULL,
    sent_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hub_invitations_email_check CHECK ((((email)::text = lower(btrim((email)::text))) AND (length((email)::text) > 0))),
    CONSTRAINT hub_invitations_role_check CHECK (((role)::text = ANY ((ARRAY['manager'::character varying, 'editor'::character varying])::text[])))
);

--
-- Name: hub_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hub_members (
    hub_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role character varying(16) NOT NULL,
    since timestamp(6) with time zone DEFAULT now() NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hub_members_role_check CHECK (((role)::text = ANY ((ARRAY['manager'::character varying, 'editor'::character varying])::text[])))
);

--
-- Name: hub_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hub_subscriptions (
    hub_id uuid NOT NULL,
    user_id uuid NOT NULL,
    muted boolean DEFAULT false NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL
);

--
-- Name: hub_transfers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hub_transfers (
    hub_id uuid NOT NULL,
    from_user_id uuid NOT NULL,
    to_user_id uuid NOT NULL,
    token_hash character varying(64) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hub_transfers_people_check CHECK ((from_user_id <> to_user_id))
);

--
-- Name: hubs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hubs (
    id uuid DEFAULT uuidv7() NOT NULL,
    owner_user_id uuid NOT NULL,
    handle character varying(60) NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    first_capture_collection_id uuid,
    name character varying(255) DEFAULT 'My hub'::character varying NOT NULL,
    handle_changed_at timestamp(6) with time zone,
    collection_count integer DEFAULT 0 NOT NULL,
    public_collection_count integer DEFAULT 0 CONSTRAINT hubs_published_collection_count_not_null NOT NULL,
    picture_seed integer DEFAULT 0 NOT NULL,
    hidden_at timestamp(6) with time zone,
    hidden_by_user_id uuid,
    deleted_at timestamp(6) with time zone,
    delete_after timestamp(6) with time zone,
    deleted_by_user_id uuid,
    closed_by_team boolean DEFAULT false NOT NULL,
    subscriber_count integer DEFAULT 0 NOT NULL,
    CONSTRAINT hubs_closed_by_team_check CHECK (((NOT closed_by_team) OR (deleted_at IS NOT NULL))),
    CONSTRAINT hubs_collection_counts_check CHECK (((collection_count >= 0) AND (public_collection_count >= 0) AND (public_collection_count <= collection_count))),
    CONSTRAINT hubs_deleting_check CHECK (((deleted_at IS NULL) = (delete_after IS NULL))),
    CONSTRAINT hubs_handle_format_check CHECK (((char_length((handle)::text) >= 3) AND (char_length((handle)::text) <= 60) AND ((handle)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text))),
    CONSTRAINT hubs_name_nonempty CHECK ((length(btrim((name)::text)) > 0)),
    CONSTRAINT hubs_picture_seed_check CHECK ((picture_seed >= 0)),
    CONSTRAINT hubs_subscriber_count_check CHECK ((subscriber_count >= 0))
);

--
-- Name: import_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.import_drafts (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    hub_id uuid NOT NULL,
    source_kind character varying(24) NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    descriptions jsonb DEFAULT '{}'::jsonb NOT NULL,
    empty_sections jsonb DEFAULT '[]'::jsonb NOT NULL,
    failed_job character varying(16),
    file_name character varying(255) NOT NULL,
    job character varying(16),
    job_attempts integer DEFAULT 0 NOT NULL,
    made_collections uuid[] DEFAULT ARRAY[]::uuid[],
    made_sections uuid[] DEFAULT ARRAY[]::uuid[],
    stage character varying(16) DEFAULT 'found'::character varying NOT NULL,
    undoable boolean DEFAULT true NOT NULL,
    undone_links integer DEFAULT 0 NOT NULL,
    CONSTRAINT import_drafts_failed_job_check CHECK (((failed_job IS NULL) OR ((failed_job)::text = ANY ((ARRAY['commit'::character varying, 'undo'::character varying])::text[])))),
    CONSTRAINT import_drafts_job_attempts_check CHECK ((job_attempts >= 0)),
    CONSTRAINT import_drafts_job_check CHECK (((job IS NULL) OR ((job)::text = ANY ((ARRAY['commit'::character varying, 'undo'::character varying])::text[])))),
    CONSTRAINT import_drafts_source_check CHECK (((source_kind)::text = ANY ((ARRAY['csv'::character varying, 'bookmarks'::character varying])::text[]))),
    CONSTRAINT import_drafts_stage_check CHECK (((stage)::text = ANY ((ARRAY['found'::character varying, 'review'::character varying, 'done'::character varying])::text[]))),
    CONSTRAINT import_drafts_undone_links_check CHECK ((undone_links >= 0)),
    CONSTRAINT import_drafts_version_check CHECK ((version > 0))
);

--
-- Name: import_rows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.import_rows (
    id uuid DEFAULT uuidv7() NOT NULL,
    draft_id uuid NOT NULL,
    "position" integer NOT NULL,
    source_location character varying(100) NOT NULL,
    address character varying(8192) NOT NULL,
    url character varying(2048),
    tags text[] DEFAULT ARRAY[]::text[],
    failure character varying(32),
    resource_id uuid,
    collection_id uuid,
    file_title character varying(255) DEFAULT ''::character varying NOT NULL,
    folded character varying(1000) DEFAULT ''::character varying NOT NULL,
    folder character varying(255) NOT NULL,
    left_out boolean DEFAULT false NOT NULL,
    new_collection character varying(255),
    new_section character varying(255),
    note character varying(280) DEFAULT ''::character varying NOT NULL,
    section character varying(255) DEFAULT ''::character varying NOT NULL,
    section_id uuid,
    use_file_title boolean DEFAULT false NOT NULL,
    CONSTRAINT import_rows_new_collection_check CHECK (((new_collection IS NULL) OR (btrim((new_collection)::text) <> ''::text))),
    CONSTRAINT import_rows_new_section_check CHECK (((new_section IS NULL) OR (btrim((new_section)::text) <> ''::text))),
    CONSTRAINT import_rows_one_collection_check CHECK (((collection_id IS NULL) OR (new_collection IS NULL))),
    CONSTRAINT import_rows_one_section_check CHECK (((section_id IS NULL) OR (new_section IS NULL))),
    CONSTRAINT import_rows_position_check CHECK (("position" >= 0)),
    CONSTRAINT import_rows_tags_check CHECK ((cardinality(tags) <= 30))
);

--
-- Name: item_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.item_tags (
    item_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    "position" integer NOT NULL,
    CONSTRAINT item_tags_position_check CHECK (("position" >= 0))
);

--
-- Name: link_metadata; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.link_metadata (
    id uuid DEFAULT uuidv7() NOT NULL,
    url text NOT NULL,
    title character varying(255),
    description character varying(500),
    site_name character varying(120),
    state character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    available_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    lease_until timestamp(6) with time zone,
    lease_token uuid,
    fetched_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT link_metadata_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT link_metadata_state_check CHECK (((state)::text = ANY ((ARRAY['pending'::character varying, 'ready'::character varying, 'failed'::character varying])::text[])))
);

--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid DEFAULT uuidv7() NOT NULL,
    recipient_user_id uuid NOT NULL,
    kind character varying(32) NOT NULL,
    actor_user_id uuid,
    hub_id uuid,
    collection_id uuid,
    comment_id uuid,
    report_id uuid,
    audit_log_id uuid,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    dedupe_key character varying(120),
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notifications_detail_check CHECK ((jsonb_typeof(detail) = 'object'::text)),
    CONSTRAINT notifications_kind_check CHECK (((kind)::text = ANY ((ARRAY['question'::character varying, 'reply'::character varying, 'share'::character varying, 'publish'::character varying, 'subscriber'::character varying, 'import_ready'::character varying, 'import_done'::character varying, 'collection_held'::character varying, 'collection_released'::character varying, 'hub_held'::character varying, 'hub_released'::character varying, 'hub_handed'::character varying, 'hub_closed'::character varying, 'hub_reopened'::character varying, 'hub_hidden'::character varying, 'hub_deleting'::character varying, 'report_closed'::character varying, 'account_restored'::character varying])::text[])))
);

--
-- Name: pending_action_payloads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pending_action_payloads (
    token_hash character varying(64) NOT NULL,
    payload text NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT pending_action_payload_size CHECK (((octet_length(payload) >= 1) AND (octet_length(payload) <= 65536)))
);

--
-- Name: pending_removals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pending_removals (
    auth_subject character varying(32) NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pending_removals_attempts_check CHECK ((attempts >= 0))
);

--
-- Name: reading_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reading_events (
    event_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL
);

--
-- Name: reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reports (
    id uuid DEFAULT uuidv7() NOT NULL,
    kind character varying(16) NOT NULL,
    hub_id uuid NOT NULL,
    collection_id uuid,
    comment_id uuid,
    reason character varying(16) NOT NULL,
    details character varying(500),
    reporter_user_id uuid,
    status character varying(16) DEFAULT 'open'::character varying NOT NULL,
    closed_at timestamp(6) with time zone,
    closed_by_user_id uuid,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reports_closed_check CHECK ((((status)::text = ANY ((ARRAY['open'::character varying, 'manager'::character varying, 'admin'::character varying])::text[])) = (closed_at IS NULL))),
    CONSTRAINT reports_kind_check CHECK (((((kind)::text = 'hub'::text) AND (collection_id IS NULL) AND (comment_id IS NULL)) OR (((kind)::text = 'collection'::text) AND (collection_id IS NOT NULL) AND (comment_id IS NULL)) OR (((kind)::text = 'comment'::text) AND (collection_id IS NOT NULL) AND (comment_id IS NOT NULL)))),
    CONSTRAINT reports_reason_check CHECK (((reason)::text = ANY ((ARRAY['spam'::character varying, 'harmful'::character varying, 'impersonation'::character varying, 'harassment'::character varying, 'other'::character varying])::text[]))),
    CONSTRAINT reports_status_check CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'manager'::character varying, 'admin'::character varying, 'held'::character varying, 'hidden'::character varying, 'dismissed'::character varying])::text[])))
);

--
-- Name: request_budgets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.request_budgets (
    key character varying(80) NOT NULL,
    count integer NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT request_budget_count_check CHECK ((count > 0))
);

--
-- Name: resource_daily_clicks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.resource_daily_clicks (
    resource_id uuid NOT NULL,
    day date NOT NULL,
    count integer DEFAULT 0 NOT NULL,
    CONSTRAINT resource_daily_clicks_count_check CHECK ((count >= 0))
);

--
-- Name: resources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.resources (
    id uuid DEFAULT uuidv7() NOT NULL,
    collection_id uuid NOT NULL,
    kind character varying(24) NOT NULL,
    url text,
    linked_collection_id uuid,
    title_override character varying(255),
    "position" integer NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    added_by_user_id uuid,
    section_description character varying(500),
    note character varying(280),
    CONSTRAINT resources_collection_link_requirements_check CHECK ((((kind)::text <> 'collection_link'::text) OR (url IS NULL))),
    CONSTRAINT resources_external_requirements_check CHECK ((((kind)::text <> 'external_link'::text) OR ((url IS NOT NULL) AND (linked_collection_id IS NULL)))),
    CONSTRAINT resources_heading_requirements_check CHECK ((((kind)::text <> 'heading'::text) OR ((url IS NULL) AND (linked_collection_id IS NULL) AND (title_override IS NOT NULL) AND (length(btrim((title_override)::text)) > 0)))),
    CONSTRAINT resources_kind_check CHECK (((kind)::text = ANY (ARRAY[('external_link'::character varying)::text, ('collection_link'::character varying)::text, ('heading'::character varying)::text]))),
    CONSTRAINT resources_note_check CHECK (((note IS NULL) OR (((kind)::text <> 'heading'::text) AND (length(btrim((note)::text)) > 0)))),
    CONSTRAINT resources_section_description_check CHECK (((section_description IS NULL) OR (((kind)::text = 'heading'::text) AND (length(btrim((section_description)::text)) > 0))))
);

--
-- Name: service_invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.service_invitations (
    id uuid DEFAULT uuidv7() NOT NULL,
    role character varying(16) NOT NULL,
    email character varying(254) NOT NULL,
    invitee_user_id uuid,
    invited_by_id uuid,
    accepted_by_id uuid,
    state character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    delivery_id uuid,
    expires_at timestamp(6) with time zone NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    token_hash character varying(64),
    CONSTRAINT service_invitation_inviter CHECK (((((role)::text = 'admin'::text) AND (invited_by_id IS NULL)) OR (((role)::text <> 'admin'::text) AND (invited_by_id IS NOT NULL)))),
    CONSTRAINT service_invitation_role CHECK (((role)::text = ANY ((ARRAY['admin'::character varying, 'manager'::character varying, 'moderator'::character varying])::text[]))),
    CONSTRAINT service_invitation_state CHECK (((state)::text = ANY ((ARRAY['pending'::character varying, 'accepted'::character varying, 'cancelled'::character varying])::text[]))),
    CONSTRAINT service_invitation_version CHECK ((version > 0))
);

--
-- Name: share_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.share_entries (
    id uuid DEFAULT uuidv7() NOT NULL,
    created_by_user_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    resource_id uuid,
    message character varying(1000) NOT NULL,
    operation_id uuid,
    payload_hash character varying(64),
    open_count integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    context jsonb,
    CONSTRAINT share_entries_context_object CHECK (((context IS NULL) OR (jsonb_typeof(context) = 'object'::text))),
    CONSTRAINT share_entries_message_check CHECK ((length(btrim((message)::text)) > 0)),
    CONSTRAINT share_entries_open_count_check CHECK ((open_count >= 0)),
    CONSTRAINT share_entries_operation_check CHECK ((((operation_id IS NULL) AND (payload_hash IS NULL)) OR ((operation_id IS NOT NULL) AND (payload_hash IS NOT NULL)))),
    CONSTRAINT share_entries_target_check CHECK (((((kind)::text = 'site'::text) AND (resource_id IS NULL)) OR (((kind)::text = ANY ((ARRAY['hub'::character varying, 'collection'::character varying])::text[])) AND (resource_id IS NOT NULL))))
);

--
-- Name: share_opens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.share_opens (
    id uuid DEFAULT uuidv7() NOT NULL,
    share_id uuid NOT NULL,
    event_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    attribution jsonb,
    context jsonb,
    occurred_at timestamp(6) with time zone,
    payload_hash character varying(64),
    CONSTRAINT share_opens_attribution_object CHECK (((attribution IS NULL) OR (jsonb_typeof(attribution) = 'object'::text))),
    CONSTRAINT share_opens_context_object CHECK (((context IS NULL) OR (jsonb_typeof(context) = 'object'::text)))
);

--
-- Name: sign_in_passkeys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sign_in_passkeys (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    passkey_id character varying(64) NOT NULL,
    credential_id character varying(512) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp(6) with time zone,
    name character varying(200) NOT NULL,
    CONSTRAINT sign_in_passkeys_credential_id_check CHECK (((credential_id)::text <> ''::text)),
    CONSTRAINT sign_in_passkeys_passkey_id_check CHECK (((passkey_id)::text <> ''::text))
);

--
-- Name: tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tags (
    id uuid DEFAULT uuidv7() NOT NULL,
    name character varying(80) NOT NULL,
    CONSTRAINT tags_name_normalized_check CHECK ((((name)::text <> ''::text) AND ((name)::text = lower(btrim(regexp_replace((name)::text, '\s+'::text, ' '::text, 'g'::text))))))
);

--
-- Name: team_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_members (
    user_id uuid NOT NULL,
    role character varying(16) NOT NULL,
    since timestamp(6) with time zone DEFAULT now() NOT NULL,
    invitation_id uuid,
    CONSTRAINT team_members_role_check CHECK (((role)::text = ANY ((ARRAY['admin'::character varying, 'manager'::character varying, 'moderator'::character varying])::text[])))
);

--
-- Name: user_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_sessions (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    token_hash character varying(64) NOT NULL,
    method character varying(16) NOT NULL,
    auth_session character varying(512) NOT NULL,
    refresh_token text NOT NULL,
    verified_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    change_flow text,
    changes_until timestamp(6) with time zone,
    CONSTRAINT user_sessions_changes_flow CHECK (((changes_until IS NULL) OR (change_flow IS NOT NULL))),
    CONSTRAINT user_sessions_method_check CHECK (((method)::text = ANY ((ARRAY['passkey'::character varying, 'password'::character varying, 'authenticator'::character varying, 'new-account'::character varying])::text[]))),
    CONSTRAINT user_sessions_token_hash_check CHECK (((token_hash)::text ~ '^[0-9a-f]{64}$'::text))
);

--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT uuidv7() NOT NULL,
    name character varying(255) NOT NULL,
    email character varying(255) NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    image text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    account_state character varying(16) DEFAULT 'active'::character varying NOT NULL,
    operations_version integer DEFAULT 1 NOT NULL,
    suspended_at timestamp(6) with time zone,
    state_reason character varying(500),
    notifications_seen_at timestamp(6) with time zone,
    username character varying(20) NOT NULL,
    deletion_scheduled_for timestamp(6) with time zone,
    last_login_at timestamp(6) with time zone,
    self_deactivated boolean DEFAULT false NOT NULL,
    time_zone character varying(100),
    new_collection_visibility character varying(16),
    plan character varying(16) DEFAULT 'free'::character varying NOT NULL,
    current_hub_id uuid,
    auth_subject character varying(32),
    given_name character varying(200),
    family_name character varying(200),
    password_changed_at timestamp(6) with time zone,
    notifications_off character varying(16)[] DEFAULT '{}'::character varying[] NOT NULL,
    CONSTRAINT users_account_state_check CHECK (((account_state)::text = ANY ((ARRAY['active'::character varying, 'inactive'::character varying, 'suspended'::character varying])::text[]))),
    CONSTRAINT users_auth_subject_check CHECK (((auth_subject)::text ~ '^[0-9]{1,32}$'::text)),
    CONSTRAINT users_deletion_requires_inactive CHECK (((deletion_scheduled_for IS NULL) OR ((account_state)::text = 'inactive'::text))),
    CONSTRAINT users_family_name_check CHECK (((family_name)::text <> ''::text)),
    CONSTRAINT users_given_name_check CHECK (((given_name)::text <> ''::text)),
    CONSTRAINT users_names_check CHECK (((given_name IS NULL) = (family_name IS NULL))),
    CONSTRAINT users_new_collection_visibility_check CHECK (((new_collection_visibility IS NULL) OR ((new_collection_visibility)::text = ANY ((ARRAY['public'::character varying, 'link'::character varying, 'private'::character varying])::text[])))),
    CONSTRAINT users_notifications_off_check CHECK ((notifications_off <@ ARRAY['comments'::character varying(16), 'sharing'::character varying(16), 'subscriptions'::character varying(16), 'subscribers'::character varying(16), 'imports'::character varying(16)])),
    CONSTRAINT users_operations_version_check CHECK ((operations_version > 0)),
    CONSTRAINT users_plan_check CHECK (((plan)::text = ANY ((ARRAY['free'::character varying, 'premium'::character varying])::text[]))),
    CONSTRAINT users_username_format CHECK ((((char_length((username)::text) >= 3) AND (char_length((username)::text) <= 20)) AND ((username)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text))),
    CONSTRAINT users_username_reserved CHECK ((replace((username)::text, '-'::text, ''::text) <> ALL (ARRAY['about'::text, 'account'::text, 'accounts'::text, 'admin'::text, 'api'::text, 'assets'::text, 'auth'::text, 'billing'::text, 'c'::text, 'capture'::text, 'collections'::text, 'confirm'::text, 'discover'::text, 'explore'::text, 'exports'::text, 'forms'::text, 'h'::text, 'health'::text, 'help'::text, 'home'::text, 'hub'::text, 'hubs'::text, 'imports'::text, 'invitations'::text, 'login'::text, 'logout'::text, 'manage'::text, 'me'::text, 'notifications'::text, 'ops'::text, 'people'::text, 'platform'::text, 'pricing'::text, 'privacy'::text, 'profile'::text, 'register'::text, 'resources'::text, 'robots'::text, 'saved'::text, 'search'::text, 'settings'::text, 'share'::text, 'shared'::text, 'signin'::text, 'signout'::text, 'signup'::text, 'sitemap'::text, 'static'::text, 'status'::text, 'support'::text, 'tags'::text, 'terms'::text, 'users'::text])))
);

--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);

--
-- Name: capture_receipts capture_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.capture_receipts
    ADD CONSTRAINT capture_receipts_pkey PRIMARY KEY (user_id, operation_id);

--
-- Name: collection_comments collection_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_comments
    ADD CONSTRAINT collection_comments_pkey PRIMARY KEY (id);

--
-- Name: collection_daily_views collection_daily_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_daily_views
    ADD CONSTRAINT collection_daily_views_pkey PRIMARY KEY (collection_id, day, source);

--
-- Name: collection_holds collection_holds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_holds
    ADD CONSTRAINT collection_holds_pkey PRIMARY KEY (collection_id);

--
-- Name: collection_invitations collection_invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_invitations
    ADD CONSTRAINT collection_invitations_pkey PRIMARY KEY (id);

--
-- Name: collection_saves collection_saves_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_saves
    ADD CONSTRAINT collection_saves_pkey PRIMARY KEY (collection_id, user_id);

--
-- Name: collection_shares collection_shares_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_shares
    ADD CONSTRAINT collection_shares_pkey PRIMARY KEY (collection_id, user_id);

--
-- Name: collection_tags collection_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_tags
    ADD CONSTRAINT collection_tags_pkey PRIMARY KEY (collection_id, tag_id);

--
-- Name: collections collections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collections
    ADD CONSTRAINT collections_pkey PRIMARY KEY (id);

--
-- Name: email_outbox email_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_outbox
    ADD CONSTRAINT email_outbox_pkey PRIMARY KEY (id);

--
-- Name: email_suppressions email_suppressions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_suppressions
    ADD CONSTRAINT email_suppressions_pkey PRIMARY KEY (recipient_key);

--
-- Name: email_webhooks email_webhooks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_webhooks
    ADD CONSTRAINT email_webhooks_pkey PRIMARY KEY (id);

--
-- Name: export_jobs export_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.export_jobs
    ADD CONSTRAINT export_jobs_pkey PRIMARY KEY (id);

--
-- Name: feature_interest feature_interest_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_interest
    ADD CONSTRAINT feature_interest_pkey PRIMARY KEY (id);

--
-- Name: hub_blocks hub_blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_blocks
    ADD CONSTRAINT hub_blocks_pkey PRIMARY KEY (hub_id, user_id);

--
-- Name: hub_daily_subscribers hub_daily_subscribers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_daily_subscribers
    ADD CONSTRAINT hub_daily_subscribers_pkey PRIMARY KEY (hub_id, day);

--
-- Name: hub_handle_reservations hub_handle_reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_handle_reservations
    ADD CONSTRAINT hub_handle_reservations_pkey PRIMARY KEY (id);

--
-- Name: hub_holds hub_holds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_holds
    ADD CONSTRAINT hub_holds_pkey PRIMARY KEY (hub_id);

--
-- Name: hub_invitations hub_invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_invitations
    ADD CONSTRAINT hub_invitations_pkey PRIMARY KEY (id);

--
-- Name: hub_members hub_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_members
    ADD CONSTRAINT hub_members_pkey PRIMARY KEY (hub_id, user_id);

--
-- Name: hub_subscriptions hub_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_subscriptions
    ADD CONSTRAINT hub_subscriptions_pkey PRIMARY KEY (hub_id, user_id);

--
-- Name: hub_transfers hub_transfers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_transfers
    ADD CONSTRAINT hub_transfers_pkey PRIMARY KEY (hub_id);

--
-- Name: hubs hubs_handle_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hubs
    ADD CONSTRAINT hubs_handle_key UNIQUE (handle);

--
-- Name: hubs hubs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hubs
    ADD CONSTRAINT hubs_pkey PRIMARY KEY (id);

--
-- Name: import_drafts import_drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_drafts
    ADD CONSTRAINT import_drafts_pkey PRIMARY KEY (id);

--
-- Name: import_rows import_rows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_rows
    ADD CONSTRAINT import_rows_pkey PRIMARY KEY (id);

--
-- Name: item_tags item_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_tags
    ADD CONSTRAINT item_tags_pkey PRIMARY KEY (item_id, tag_id);

--
-- Name: link_metadata link_metadata_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.link_metadata
    ADD CONSTRAINT link_metadata_pkey PRIMARY KEY (id);

--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

--
-- Name: pending_action_payloads pending_action_payloads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pending_action_payloads
    ADD CONSTRAINT pending_action_payloads_pkey PRIMARY KEY (token_hash);

--
-- Name: pending_removals pending_removals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pending_removals
    ADD CONSTRAINT pending_removals_pkey PRIMARY KEY (auth_subject);

--
-- Name: reading_events reading_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reading_events
    ADD CONSTRAINT reading_events_pkey PRIMARY KEY (event_id);

--
-- Name: reports reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);

--
-- Name: request_budgets request_budgets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_budgets
    ADD CONSTRAINT request_budgets_pkey PRIMARY KEY (key);

--
-- Name: resource_daily_clicks resource_daily_clicks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resource_daily_clicks
    ADD CONSTRAINT resource_daily_clicks_pkey PRIMARY KEY (resource_id, day);

--
-- Name: resources resources_collection_position_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resources
    ADD CONSTRAINT resources_collection_position_unique UNIQUE (collection_id, "position");

--
-- Name: resources resources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resources
    ADD CONSTRAINT resources_pkey PRIMARY KEY (id);

--
-- Name: service_invitations service_invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_invitations
    ADD CONSTRAINT service_invitations_pkey PRIMARY KEY (id);

--
-- Name: share_entries share_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_entries
    ADD CONSTRAINT share_entries_pkey PRIMARY KEY (id);

--
-- Name: share_opens share_opens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_opens
    ADD CONSTRAINT share_opens_pkey PRIMARY KEY (id);

--
-- Name: sign_in_passkeys sign_in_passkeys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sign_in_passkeys
    ADD CONSTRAINT sign_in_passkeys_pkey PRIMARY KEY (id);

--
-- Name: tags tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_pkey PRIMARY KEY (id);

--
-- Name: team_members team_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_pkey PRIMARY KEY (user_id);

--
-- Name: user_sessions user_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_sessions
    ADD CONSTRAINT user_sessions_pkey PRIMARY KEY (id);

--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);

--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

--
-- Name: audit_logs_actor_user_id_operation_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX audit_logs_actor_user_id_operation_id_key ON public.audit_logs USING btree (actor_user_id, operation_id);

--
-- Name: audit_logs_authority_operation_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX audit_logs_authority_operation_id_key ON public.audit_logs USING btree (authority, operation_id);

--
-- Name: audit_logs_category_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_category_created_at_idx ON public.audit_logs USING btree (category, created_at);

--
-- Name: audit_logs_collection_id_created_at_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_collection_id_created_at_id_idx ON public.audit_logs USING btree (collection_id, created_at DESC, id DESC);

--
-- Name: audit_logs_created_at_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_created_at_id_idx ON public.audit_logs USING btree (created_at DESC, id DESC);

--
-- Name: audit_logs_hub_id_created_at_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_hub_id_created_at_id_idx ON public.audit_logs USING btree (hub_id, created_at DESC, id DESC);

--
-- Name: audit_logs_target_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_target_user_id_created_at_idx ON public.audit_logs USING btree (target_user_id, created_at DESC);

--
-- Name: collection_comments_one_answer; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX collection_comments_one_answer ON public.collection_comments USING btree (parent_id) WHERE accepted;

--
-- Name: collection_comments_one_pin; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX collection_comments_one_pin ON public.collection_comments USING btree (collection_id) WHERE (pinned_at IS NOT NULL);

--
-- Name: collection_invitations_collection_id_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX collection_invitations_collection_id_email_key ON public.collection_invitations USING btree (collection_id, email);

--
-- Name: collection_invitations_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX collection_invitations_token_hash_key ON public.collection_invitations USING btree (token_hash);

--
-- Name: email_outbox_challenge_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_outbox_challenge_key_idx ON public.email_outbox USING btree (challenge_key);

--
-- Name: email_outbox_expires_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_outbox_expires_at_idx ON public.email_outbox USING btree (expires_at);

--
-- Name: email_outbox_provider_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX email_outbox_provider_id_key ON public.email_outbox USING btree (provider_id);

--
-- Name: email_outbox_state_available_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_outbox_state_available_at_idx ON public.email_outbox USING btree (state, available_at);

--
-- Name: export_jobs_expires_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX export_jobs_expires_at_idx ON public.export_jobs USING btree (expires_at);

--
-- Name: export_jobs_state_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX export_jobs_state_created_at_idx ON public.export_jobs USING btree (state, created_at);

--
-- Name: export_jobs_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX export_jobs_user_id_created_at_idx ON public.export_jobs USING btree (user_id, created_at DESC);

--
-- Name: hub_handle_reservations_handle_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX hub_handle_reservations_handle_key ON public.hub_handle_reservations USING btree (handle);

--
-- Name: hub_invitations_hub_id_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX hub_invitations_hub_id_email_key ON public.hub_invitations USING btree (hub_id, email);

--
-- Name: hub_invitations_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX hub_invitations_token_hash_key ON public.hub_invitations USING btree (token_hash);

--
-- Name: hub_members_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hub_members_user_id_idx ON public.hub_members USING btree (user_id);

--
-- Name: hub_transfers_to_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hub_transfers_to_user_id_idx ON public.hub_transfers USING btree (to_user_id);

--
-- Name: hub_transfers_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX hub_transfers_token_hash_key ON public.hub_transfers USING btree (token_hash);

--
-- Name: hubs_delete_after_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hubs_delete_after_idx ON public.hubs USING btree (delete_after);

--
-- Name: hubs_owner_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hubs_owner_user_id_idx ON public.hubs USING btree (owner_user_id);

--
-- Name: idx_collection_comments_collection_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collection_comments_collection_created ON public.collection_comments USING btree (collection_id, created_at DESC);

--
-- Name: idx_collection_comments_parent_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collection_comments_parent_created ON public.collection_comments USING btree (parent_id, created_at);

--
-- Name: idx_collection_comments_section; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collection_comments_section ON public.collection_comments USING btree (section_id) WHERE (section_id IS NOT NULL);

--
-- Name: idx_collection_daily_views_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collection_daily_views_day ON public.collection_daily_views USING btree (day);

--
-- Name: idx_collection_invitations_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collection_invitations_email ON public.collection_invitations USING btree (email);

--
-- Name: idx_collection_saves_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collection_saves_user_id ON public.collection_saves USING btree (user_id);

--
-- Name: idx_collection_shares_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collection_shares_user_id ON public.collection_shares USING btree (user_id);

--
-- Name: idx_collection_tags_tag_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collection_tags_tag_id ON public.collection_tags USING btree (tag_id);

--
-- Name: idx_collections_search; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collections_search ON public.collections USING gin (public.collection_search_vector((title)::text, description)) WHERE ((visibility)::text = 'public'::text);

--
-- Name: idx_collections_title_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collections_title_trgm ON public.collections USING gin (lower((title)::text) public.gin_trgm_ops) WHERE ((visibility)::text = 'public'::text);

--
-- Name: idx_collections_visibility_updated_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collections_visibility_updated_at ON public.collections USING btree (visibility, updated_at DESC);

--
-- Name: idx_feature_interest_feature_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feature_interest_feature_created_at ON public.feature_interest USING btree (feature, created_at);

--
-- Name: idx_hub_blocks_hub_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hub_blocks_hub_created ON public.hub_blocks USING btree (hub_id, created_at DESC);

--
-- Name: idx_hub_blocks_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hub_blocks_user_id ON public.hub_blocks USING btree (user_id);

--
-- Name: idx_hub_subscriptions_hub_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hub_subscriptions_hub_created ON public.hub_subscriptions USING btree (hub_id, created_at DESC);

--
-- Name: idx_hub_subscriptions_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hub_subscriptions_user_id ON public.hub_subscriptions USING btree (user_id);

--
-- Name: idx_hubs_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hubs_name_trgm ON public.hubs USING gin (lower((name)::text) public.gin_trgm_ops);

--
-- Name: idx_hubs_search; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hubs_search ON public.hubs USING gin (public.hub_search_vector((name)::text, (handle)::text, description));

--
-- Name: idx_item_tags_tag_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_item_tags_tag_id ON public.item_tags USING btree (tag_id);

--
-- Name: idx_notifications_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_created ON public.notifications USING btree (created_at);

--
-- Name: idx_notifications_recipient_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_recipient_created ON public.notifications USING btree (recipient_user_id, created_at DESC, id DESC);

--
-- Name: idx_reading_events_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reading_events_created_at ON public.reading_events USING btree (created_at);

--
-- Name: idx_request_budgets_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_request_budgets_expires ON public.request_budgets USING btree (expires_at);

--
-- Name: idx_resource_daily_clicks_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_resource_daily_clicks_day ON public.resource_daily_clicks USING btree (day);

--
-- Name: idx_resources_collection_updated_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_resources_collection_updated_at ON public.resources USING btree (collection_id, updated_at DESC);

--
-- Name: idx_tags_name_pattern; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tags_name_pattern ON public.tags USING btree (lower((name)::text) text_pattern_ops);

--
-- Name: import_drafts_expires_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX import_drafts_expires_at_idx ON public.import_drafts USING btree (expires_at);

--
-- Name: import_drafts_user_id_hub_id_expires_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX import_drafts_user_id_hub_id_expires_at_idx ON public.import_drafts USING btree (user_id, hub_id, expires_at);

--
-- Name: import_rows_draft_id_position_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX import_rows_draft_id_position_key ON public.import_rows USING btree (draft_id, "position");

--
-- Name: import_rows_url_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX import_rows_url_idx ON public.import_rows USING btree (url);

--
-- Name: link_metadata_state_available_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX link_metadata_state_available_at_idx ON public.link_metadata USING btree (state, available_at);

--
-- Name: link_metadata_url_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX link_metadata_url_key ON public.link_metadata USING btree (url);

--
-- Name: pending_action_payloads_expires_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pending_action_payloads_expires_at_idx ON public.pending_action_payloads USING btree (expires_at);

--
-- Name: pending_removals_next_attempt_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pending_removals_next_attempt_at_idx ON public.pending_removals USING btree (next_attempt_at);

--
-- Name: reports_one_open_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reports_one_open_key ON public.reports USING btree (reporter_user_id, kind, COALESCE(comment_id, collection_id, hub_id)) WHERE (closed_at IS NULL);

--
-- Name: reports_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_open_idx ON public.reports USING btree (created_at DESC) WHERE (closed_at IS NULL);

--
-- Name: reports_reporter_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_reporter_idx ON public.reports USING btree (reporter_user_id, created_at);

--
-- Name: reports_target_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_target_idx ON public.reports USING btree (kind, COALESCE(comment_id, collection_id, hub_id));

--
-- Name: service_invitations_created_at_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX service_invitations_created_at_id_idx ON public.service_invitations USING btree (created_at DESC, id DESC);

--
-- Name: service_invitations_email_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX service_invitations_email_state_idx ON public.service_invitations USING btree (email, state);

--
-- Name: service_invitations_invited_by_id_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX service_invitations_invited_by_id_state_idx ON public.service_invitations USING btree (invited_by_id, state);

--
-- Name: service_invitations_pending_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX service_invitations_pending_email ON public.service_invitations USING btree (email) WHERE ((state)::text = 'pending'::text);

--
-- Name: service_invitations_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX service_invitations_token_hash_key ON public.service_invitations USING btree (token_hash);

--
-- Name: share_entries_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX share_entries_created_at_idx ON public.share_entries USING btree (created_at);

--
-- Name: share_entries_created_by_user_id_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX share_entries_created_by_user_id_id_idx ON public.share_entries USING btree (created_by_user_id, id DESC);

--
-- Name: share_entries_created_by_user_id_operation_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX share_entries_created_by_user_id_operation_id_key ON public.share_entries USING btree (created_by_user_id, operation_id);

--
-- Name: share_entries_kind_resource_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX share_entries_kind_resource_id_created_at_idx ON public.share_entries USING btree (kind, resource_id, created_at);

--
-- Name: share_opens_share_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX share_opens_share_id_created_at_idx ON public.share_opens USING btree (share_id, created_at);

--
-- Name: share_opens_share_id_event_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX share_opens_share_id_event_id_key ON public.share_opens USING btree (share_id, event_id);

--
-- Name: sign_in_passkeys_user_id_credential_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX sign_in_passkeys_user_id_credential_id_key ON public.sign_in_passkeys USING btree (user_id, credential_id);

--
-- Name: sign_in_passkeys_user_id_passkey_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX sign_in_passkeys_user_id_passkey_id_key ON public.sign_in_passkeys USING btree (user_id, passkey_id);

--
-- Name: tags_name_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tags_name_unique ON public.tags USING btree (name);

--
-- Name: team_members_one_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX team_members_one_admin ON public.team_members USING btree (role) WHERE ((role)::text = 'admin'::text);

--
-- Name: uq_notifications_recipient_dedupe; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_notifications_recipient_dedupe ON public.notifications USING btree (recipient_user_id, dedupe_key) WHERE (dedupe_key IS NOT NULL);

--
-- Name: uq_resources_collection_url; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_resources_collection_url ON public.resources USING btree (collection_id, md5(url)) WHERE (url IS NOT NULL);

--
-- Name: user_sessions_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_sessions_token_hash_key ON public.user_sessions USING btree (token_hash);

--
-- Name: user_sessions_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_sessions_user_id_idx ON public.user_sessions USING btree (user_id);

--
-- Name: users_auth_subject_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_auth_subject_key ON public.users USING btree (auth_subject);

--
-- Name: users_current_hub_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_current_hub_id_idx ON public.users USING btree (current_hub_id);

--
-- Name: users_deletion_scheduled_for_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_deletion_scheduled_for_idx ON public.users USING btree (deletion_scheduled_for);

--
-- Name: users_username_identity_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_username_identity_key ON public.users USING btree (replace((username)::text, '-'::text, ''::text));

--
-- Name: users_username_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_username_key ON public.users USING btree (username);

--
-- Name: collection_comments collection_comments_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER collection_comments_set_updated_at BEFORE UPDATE ON public.collection_comments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: collection_holds collection_holds_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER collection_holds_set_updated_at BEFORE UPDATE ON public.collection_holds FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: collections collections_hub_counts; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER collections_hub_counts AFTER INSERT OR DELETE OR UPDATE OF hub_id, visibility ON public.collections FOR EACH ROW EXECUTE FUNCTION public.hub_collection_counts();

--
-- Name: hub_holds hub_holds_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hub_holds_set_updated_at BEFORE UPDATE ON public.hub_holds FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: hub_members hub_members_unsubscribe; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hub_members_unsubscribe AFTER INSERT ON public.hub_members FOR EACH ROW EXECUTE FUNCTION public.hub_member_unsubscribes();

--
-- Name: hub_subscriptions hub_subscriptions_count; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hub_subscriptions_count AFTER INSERT OR DELETE ON public.hub_subscriptions FOR EACH ROW EXECUTE FUNCTION public.hub_subscriber_counts();

--
-- Name: hub_subscriptions hub_subscriptions_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER hub_subscriptions_set_updated_at BEFORE UPDATE ON public.hub_subscriptions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: item_tags item_tags_immutable_keys; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER item_tags_immutable_keys BEFORE UPDATE OF item_id, tag_id ON public.item_tags FOR EACH ROW EXECUTE FUNCTION public.immutable_item_tag_keys();

--
-- Name: item_tags item_tags_sync_collection; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER item_tags_sync_collection AFTER INSERT OR DELETE ON public.item_tags FOR EACH ROW EXECUTE FUNCTION public.sync_item_collection_tag();

--
-- Name: link_metadata link_metadata_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER link_metadata_set_updated_at BEFORE UPDATE ON public.link_metadata FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: reports reports_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER reports_set_updated_at BEFORE UPDATE ON public.reports FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: hubs reserve_hub_handle; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER reserve_hub_handle BEFORE INSERT OR UPDATE OF handle ON public.hubs FOR EACH ROW EXECUTE FUNCTION public.reserve_hub_handle();

--
-- Name: resources resources_sync_collection_tags; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER resources_sync_collection_tags BEFORE DELETE OR UPDATE OF collection_id ON public.resources FOR EACH ROW EXECUTE FUNCTION public.sync_resource_collection_tags();

--
-- Name: service_invitations service_invitations_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER service_invitations_set_updated_at BEFORE UPDATE ON public.service_invitations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: import_drafts set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.import_drafts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: collection_invitations trg_set_updated_at_collection_invitations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_set_updated_at_collection_invitations BEFORE UPDATE ON public.collection_invitations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: collection_shares trg_set_updated_at_collection_shares; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_set_updated_at_collection_shares BEFORE UPDATE ON public.collection_shares FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: collections trg_set_updated_at_collections; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_set_updated_at_collections BEFORE UPDATE ON public.collections FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: hub_invitations trg_set_updated_at_hub_invitations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_set_updated_at_hub_invitations BEFORE UPDATE ON public.hub_invitations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: hub_members trg_set_updated_at_hub_members; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_set_updated_at_hub_members BEFORE UPDATE ON public.hub_members FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: hubs trg_set_updated_at_hubs; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_set_updated_at_hubs BEFORE UPDATE ON public.hubs FOR EACH ROW EXECUTE FUNCTION public.set_hub_updated_at();

--
-- Name: resources trg_set_updated_at_resources; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_set_updated_at_resources BEFORE UPDATE ON public.resources FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: users trg_set_updated_at_users; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_set_updated_at_users BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: collection_comments collection_comments_author_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_comments
    ADD CONSTRAINT collection_comments_author_user_id_fkey FOREIGN KEY (author_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: collection_comments collection_comments_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_comments
    ADD CONSTRAINT collection_comments_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES public.collections(id) ON DELETE CASCADE;

--
-- Name: collection_comments collection_comments_hidden_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_comments
    ADD CONSTRAINT collection_comments_hidden_by_user_id_fkey FOREIGN KEY (hidden_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: collection_comments collection_comments_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_comments
    ADD CONSTRAINT collection_comments_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.resources(id) ON DELETE SET NULL;

--
-- Name: collection_comments collection_comments_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_comments
    ADD CONSTRAINT collection_comments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.collection_comments(id) ON DELETE CASCADE;

--
-- Name: collection_comments collection_comments_section_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_comments
    ADD CONSTRAINT collection_comments_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.resources(id) ON DELETE SET NULL;

--
-- Name: collection_daily_views collection_daily_views_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_daily_views
    ADD CONSTRAINT collection_daily_views_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES public.collections(id) ON DELETE CASCADE;

--
-- Name: collection_holds collection_holds_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_holds
    ADD CONSTRAINT collection_holds_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES public.collections(id) ON DELETE CASCADE;

--
-- Name: collection_invitations collection_invitations_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_invitations
    ADD CONSTRAINT collection_invitations_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES public.collections(id) ON DELETE CASCADE;

--
-- Name: collection_invitations collection_invitations_invited_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_invitations
    ADD CONSTRAINT collection_invitations_invited_by_id_fkey FOREIGN KEY (invited_by_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: collection_saves collection_saves_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_saves
    ADD CONSTRAINT collection_saves_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES public.collections(id) ON DELETE CASCADE;

--
-- Name: collection_saves collection_saves_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_saves
    ADD CONSTRAINT collection_saves_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: collection_shares collection_shares_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_shares
    ADD CONSTRAINT collection_shares_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES public.collections(id) ON DELETE CASCADE;

--
-- Name: collection_shares collection_shares_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_shares
    ADD CONSTRAINT collection_shares_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: collection_tags collection_tags_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_tags
    ADD CONSTRAINT collection_tags_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES public.collections(id) ON DELETE CASCADE;

--
-- Name: collection_tags collection_tags_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_tags
    ADD CONSTRAINT collection_tags_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES public.tags(id) ON DELETE RESTRICT;

--
-- Name: collections collections_creator_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collections
    ADD CONSTRAINT collections_creator_user_id_fkey FOREIGN KEY (creator_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: collections collections_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collections
    ADD CONSTRAINT collections_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: export_jobs export_jobs_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.export_jobs
    ADD CONSTRAINT export_jobs_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: export_jobs export_jobs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.export_jobs
    ADD CONSTRAINT export_jobs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: feature_interest feature_interest_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_interest
    ADD CONSTRAINT feature_interest_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: hub_blocks hub_blocks_blocked_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_blocks
    ADD CONSTRAINT hub_blocks_blocked_by_user_id_fkey FOREIGN KEY (blocked_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: hub_blocks hub_blocks_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_blocks
    ADD CONSTRAINT hub_blocks_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: hub_blocks hub_blocks_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_blocks
    ADD CONSTRAINT hub_blocks_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: hub_daily_subscribers hub_daily_subscribers_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_daily_subscribers
    ADD CONSTRAINT hub_daily_subscribers_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: hub_holds hub_holds_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_holds
    ADD CONSTRAINT hub_holds_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: hub_invitations hub_invitations_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_invitations
    ADD CONSTRAINT hub_invitations_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: hub_invitations hub_invitations_invited_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_invitations
    ADD CONSTRAINT hub_invitations_invited_by_id_fkey FOREIGN KEY (invited_by_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: hub_members hub_members_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_members
    ADD CONSTRAINT hub_members_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: hub_members hub_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_members
    ADD CONSTRAINT hub_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: hub_subscriptions hub_subscriptions_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_subscriptions
    ADD CONSTRAINT hub_subscriptions_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: hub_subscriptions hub_subscriptions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_subscriptions
    ADD CONSTRAINT hub_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: hub_transfers hub_transfers_from_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_transfers
    ADD CONSTRAINT hub_transfers_from_user_id_fkey FOREIGN KEY (from_user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: hub_transfers hub_transfers_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_transfers
    ADD CONSTRAINT hub_transfers_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: hub_transfers hub_transfers_to_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hub_transfers
    ADD CONSTRAINT hub_transfers_to_user_id_fkey FOREIGN KEY (to_user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: hubs hubs_deleted_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hubs
    ADD CONSTRAINT hubs_deleted_by_user_id_fkey FOREIGN KEY (deleted_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: hubs hubs_first_capture_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hubs
    ADD CONSTRAINT hubs_first_capture_collection_id_fkey FOREIGN KEY (first_capture_collection_id) REFERENCES public.collections(id) ON DELETE SET NULL;

--
-- Name: hubs hubs_hidden_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hubs
    ADD CONSTRAINT hubs_hidden_by_user_id_fkey FOREIGN KEY (hidden_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: hubs hubs_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hubs
    ADD CONSTRAINT hubs_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: import_drafts import_drafts_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_drafts
    ADD CONSTRAINT import_drafts_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: import_drafts import_drafts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_drafts
    ADD CONSTRAINT import_drafts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: import_rows import_rows_draft_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_rows
    ADD CONSTRAINT import_rows_draft_id_fkey FOREIGN KEY (draft_id) REFERENCES public.import_drafts(id) ON DELETE CASCADE;

--
-- Name: item_tags item_tags_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_tags
    ADD CONSTRAINT item_tags_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.resources(id) ON DELETE CASCADE;

--
-- Name: item_tags item_tags_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_tags
    ADD CONSTRAINT item_tags_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES public.tags(id) ON DELETE RESTRICT;

--
-- Name: notifications notifications_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: notifications notifications_audit_log_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_audit_log_id_fkey FOREIGN KEY (audit_log_id) REFERENCES public.audit_logs(id) ON DELETE SET NULL;

--
-- Name: notifications notifications_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES public.collections(id) ON DELETE SET NULL;

--
-- Name: notifications notifications_comment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES public.collection_comments(id) ON DELETE CASCADE;

--
-- Name: notifications notifications_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE SET NULL;

--
-- Name: notifications notifications_recipient_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_recipient_user_id_fkey FOREIGN KEY (recipient_user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: notifications notifications_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.reports(id) ON DELETE SET NULL;

--
-- Name: reports reports_closed_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_closed_by_user_id_fkey FOREIGN KEY (closed_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: reports reports_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES public.collections(id) ON DELETE CASCADE;

--
-- Name: reports reports_comment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES public.collection_comments(id) ON DELETE CASCADE;

--
-- Name: reports reports_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES public.hubs(id) ON DELETE CASCADE;

--
-- Name: reports reports_reporter_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_reporter_user_id_fkey FOREIGN KEY (reporter_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: resource_daily_clicks resource_daily_clicks_resource_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resource_daily_clicks
    ADD CONSTRAINT resource_daily_clicks_resource_id_fkey FOREIGN KEY (resource_id) REFERENCES public.resources(id) ON DELETE CASCADE;

--
-- Name: resources resources_added_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resources
    ADD CONSTRAINT resources_added_by_user_id_fkey FOREIGN KEY (added_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: resources resources_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resources
    ADD CONSTRAINT resources_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES public.collections(id) ON DELETE CASCADE;

--
-- Name: resources resources_linked_collection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resources
    ADD CONSTRAINT resources_linked_collection_id_fkey FOREIGN KEY (linked_collection_id) REFERENCES public.collections(id) ON DELETE SET NULL;

--
-- Name: share_entries share_entries_created_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_entries
    ADD CONSTRAINT share_entries_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: share_opens share_opens_share_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_opens
    ADD CONSTRAINT share_opens_share_id_fkey FOREIGN KEY (share_id) REFERENCES public.share_entries(id) ON DELETE CASCADE;

--
-- Name: sign_in_passkeys sign_in_passkeys_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sign_in_passkeys
    ADD CONSTRAINT sign_in_passkeys_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: team_members team_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: user_sessions user_sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_sessions
    ADD CONSTRAINT user_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: users users_current_hub_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_current_hub_id_fkey FOREIGN KEY (current_hub_id) REFERENCES public.hubs(id) ON DELETE SET NULL;

--
-- PostgreSQL database dump complete
--
