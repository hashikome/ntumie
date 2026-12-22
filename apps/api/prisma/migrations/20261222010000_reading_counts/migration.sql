-- First-party reading counts for a hub's owners and managers: daily totals only, never who. A view
-- is kept by the source category its reader came from (never the referrer); a click by the link.
CREATE TABLE collection_daily_views (
    collection_id uuid NOT NULL,
    day date NOT NULL,
    source varchar(16) NOT NULL,
    count integer NOT NULL DEFAULT 0,
    CONSTRAINT collection_daily_views_pkey PRIMARY KEY (collection_id, day, source),
    CONSTRAINT collection_daily_views_source_check
        CHECK (source IN ('discover', 'search', 'hub', 'shared', 'other')),
    CONSTRAINT collection_daily_views_count_check CHECK (count >= 0),
    CONSTRAINT collection_daily_views_collection_id_fkey FOREIGN KEY (collection_id)
        REFERENCES collections(id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX idx_collection_daily_views_day ON collection_daily_views (day);

CREATE TABLE resource_daily_clicks (
    resource_id uuid NOT NULL,
    day date NOT NULL,
    count integer NOT NULL DEFAULT 0,
    CONSTRAINT resource_daily_clicks_pkey PRIMARY KEY (resource_id, day),
    CONSTRAINT resource_daily_clicks_count_check CHECK (count >= 0),
    CONSTRAINT resource_daily_clicks_resource_id_fkey FOREIGN KEY (resource_id)
        REFERENCES resources(id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX idx_resource_daily_clicks_day ON resource_daily_clicks (day);

-- A beacon's event id, so a retry counts once: the id alone, kept two days.
CREATE TABLE reading_events (
    event_id uuid NOT NULL,
    created_at timestamptz(6) NOT NULL DEFAULT now(),
    CONSTRAINT reading_events_pkey PRIMARY KEY (event_id)
);
CREATE INDEX idx_reading_events_created_at ON reading_events (created_at);
