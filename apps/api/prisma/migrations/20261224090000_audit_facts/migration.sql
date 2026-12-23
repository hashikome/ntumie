-- What an export or an import held, as fixed choices and counts (ADR-0021): never a file's name,
-- a title or other free text. The writer checks each value against its action; the database refuses
-- any key outside the list.
ALTER TABLE "audit_logs" ADD COLUMN "facts" JSONB;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_facts_bounded" CHECK (
  "facts" IS NULL OR (
    jsonb_typeof("facts") = 'object'
    AND ("facts" - ARRAY['format', 'source', 'scope', 'delivery', 'collections', 'referenced', 'links',
      'madeCollections', 'madeSections', 'attention', 'removedCollections', 'keptCollections']) = '{}'::jsonb
  )
);

-- How many links an import's Undo has taken back out so far, across its batches, for its audit.
ALTER TABLE "import_drafts" ADD COLUMN "undone_links" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "import_drafts" ADD CONSTRAINT "import_drafts_undone_links_check" CHECK ("undone_links" >= 0);
