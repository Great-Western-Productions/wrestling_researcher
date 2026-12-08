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
  decision: text().notNull(),
  kind: text(),
  notes: text(),
  guessed: jsonb(),
  decided_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  decided_by: text(),
});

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
