// The lake catalog, schema `lake` (migration 0011_lake_catalog.sql).
// One `objects` row per key in the pw-raw bucket; see docs/design/datalake.md.

import {
  bigint,
  boolean,
  date,
  doublePrecision,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const lake = pgSchema("lake");

export const lake_objects = lake.table(
  "objects",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    bucket: text().notNull(),
    key: text().notNull(),
    sha256: text().notNull(),
    size_bytes: bigint({ mode: "number" }).notNull(),
    content_type: text(),
    source_kind: text().notNull(),
    source_id: text(),
    youtube_id: text(),
    source_url: text(),
    source_title: text(),
    source_channel: text(),
    source_published_at: date(),
    captured_at: timestamp({ withTimezone: true }),
    filed_under: text(),
    duration_s: doublePrecision(),
    width: integer(),
    height: integer(),
    video_codec: text(),
    audio_codec: text(),
    pages: integer(),
    thumbnail_key: text(),
    raw_meta: jsonb(),
    source_available: boolean(),
    source_checked_at: timestamp({ withTimezone: true }),
    duplicate_of: integer(),
    stage: text().default("indexed").notNull(),
    indexed_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [unique("objects_bucket_key_key").on(table.bucket, table.key)],
);

export const lake_reviews = lake.table("reviews", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  object_id: integer().notNull(),
  decision: text(),
  kind: text(),
  notes: text(),
  guessed: jsonb(),
  /** The promotion picked on the review form (migration 0013). */
  territory_id: integer(),
  decided_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  decided_by: text(),
});

/**
 * The wrestlers picked on one review, in order (migration 0013): a curated
 * wrestler, or a pending wrestler for a name no curated wrestler matched.
 */
export const lake_review_wrestlers = lake.table(
  "review_wrestlers",
  {
    review_id: integer().notNull(),
    position: integer().notNull(),
    wrestler_id: integer(),
    pending_wrestler_id: integer(),
  },
  (table) => [
    primaryKey({ name: "review_wrestlers_pkey", columns: [table.review_id, table.position] }),
  ],
);

export const lake_derivatives = lake.table(
  "derivatives",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    object_id: integer().notNull(),
    purpose: text().notNull(),
    bucket: text().notNull(),
    key: text().notNull(),
    made_by: text().notNull(),
    made_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [unique("derivatives_bucket_key_key").on(table.bucket, table.key)],
);

export const lake_promotions = lake.table("promotions", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  object_id: integer().notNull(),
  target_table: text().notNull(),
  target_id: integer().notNull(),
  promoted_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  promoted_by: text(),
});

/** Facts highlighted on magazine pages (migration 0014, Kaneo WBK-381). */
export const lake_facts = lake.table("facts", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  object_id: integer().notNull(),
  /** The OCR layer whose page text `start` and `end` count into. */
  derivative_id: integer().notNull(),
  page: integer().notNull(),
  /** Code points into the page's text, like the layer's word boxes. */
  start: integer().notNull(),
  end: integer().notNull(),
  quote: text().notNull(),
  note: text(),
  created_by: text(),
  created_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
});
