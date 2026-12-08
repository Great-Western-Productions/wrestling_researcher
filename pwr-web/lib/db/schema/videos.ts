// Official video records (migration 0012_videos.sql), written only by the
// promotion script from kept lake objects; see docs/design/datalake.md.

import {
  doublePrecision,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const videos = pgTable(
  "videos",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    lake_object_id: integer().notNull(),
    title: text().notNull(),
    kind: text(),
    video_date: text(),
    video_date_precision: text(),
    territory_id: integer(),
    original_url: text(),
    original_channel: text(),
    web_bucket: text(),
    web_key: text(),
    duration_s: doublePrecision(),
    notes: text(),
    created_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp({ withTimezone: true }),
  },
  (table) => [unique("videos_lake_object_id_key").on(table.lake_object_id)],
);

export const video_appearances = pgTable(
  "video_appearances",
  {
    video_id: integer().notNull(),
    wrestler_id: integer().notNull(),
  },
  (table) => [
    primaryKey({ name: "video_appearances_pkey", columns: [table.video_id, table.wrestler_id] }),
  ],
);
