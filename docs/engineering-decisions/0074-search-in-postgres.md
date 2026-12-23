# ADR-0074: Search runs in Postgres

Status: Accepted; "published" is the Public read setting under
[ADR-0075](0075-three-read-settings-and-derived-link-keys.md)
Date: 2026-11-27; analytics address rule widened 2026-12-08 (Help's `helpful`, non-web addresses);
Discover's link titles and hub results added 2026-12-23 (slice 7)

## Context

Discover and the reader's "Search this hub" search titles, descriptions, tags, sections and link
titles: a small corpus, in many languages (English and Swahili already appear), where a newly
published or unpublished collection must appear or vanish at once, and where in-hub results include
private collections that only the policy service may decide on.

## Decision

- Postgres full-text search with the `simple` configuration (no stemming) and prefix matching, so
  "compo" finds "compost" in any language. Typos are caught by `pg_trgm` word similarity on titles
  and hub names ("compst" finds "compost").
- Discover searches public collections by title, description, tag prefix and the titles of their
  links (as readers see them: the curator's title, else the page's), and public hubs by name. Each
  result says why it matched (a marked title, description, tag or link title). Matching is at word
  starts with no stemming: "seed" already finds "seeds".
- Results rank by `ts_rank_cd` over weighted text (title A, description B), plus a smaller
  similarity term for near-misses, a tag match and a link-title match, then readers' saves
  (ADR-0083), then recency.
- Discover's suggestions and its results page show up to 3 matching hubs, with **See all hubs**
  (`scope=hubs`) when more match.
- All search sits behind `SearchService` (`apps/api/src/modules/search/`) with its own result
  types; clients depend on the API contract only.
- In-hub search asks the policy service which of the hub's collections the viewer can read, then
  searches only those. Private content never reaches results, counts or highlights it may not.
- Search text stays out of logs (route templates only), audit records and analytics: addresses
  sent to analytics keep their path and only the `tab`, `tag` and `helpful` parameters
  (`apps/web/src/lib/analytics-privacy.ts`); `mailto:` and other non-web addresses keep only
  what comes before their query.
- Move to a dedicated engine (Meilisearch or Typesense, never Elasticsearch or OpenSearch for this
  corpus) only when p95 latency stays above about 100 ms after index tuning, when ranking or typo
  tolerance needs more than weights and trigrams, or for faceting across millions of rows. An
  external engine never holds private content: in-hub search stays in Postgres either way.

## Consequences

No new service to run, and results are as fresh as the transaction that changed them. Ranking is
tuned with weights, not learned. Moving engines later changes one module. The index lives in
migration SQL (`collection_search_vector`, `hub_search_vector`, expression and trigram indexes),
which a generated migration diff must never drop.
