import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { getVideo, videosForWrestler } from "@/lib/queries/videos";
import { closeTestDb, withTx } from "../../helpers/db";

afterAll(closeTestDb);

describe("video reads", () => {
  it("returns a video with its promotion and wrestlers, and a wrestler's videos by date", async () => {
    await withTx(async (tx) => {
      const [t] = await tx.execute<{ id: number }>(
        sql`INSERT INTO territories (name) VALUES ('World Wrestling Association (Indianapolis)') RETURNING id`,
      );
      const ws = await tx.execute<{ id: number }>(
        sql`INSERT INTO wrestlers (primary_ring_name) VALUES ('The Crusher'), ('Dick the Bruiser') RETURNING id`,
      );
      const objs = await tx.execute<{ id: number }>(sql`
        INSERT INTO lake.objects (bucket, key, sha256, size_bytes, source_kind, source_available)
        VALUES ('pw-raw', 'a.mp4', 'a', 1, 'youtube', false), ('pw-raw', 'b.mp4', 'b', 1, 'drive', null),
               ('pw-raw', 'c.mp4', 'c', 1, 'drive', null)
        RETURNING id`);
      const vs = await tx.execute<{ id: number }>(sql`
        INSERT INTO videos (lake_object_id, title, kind, video_date, video_date_precision, territory_id, original_url)
        VALUES (${objs[0].id}, 'Later match', 'match', '1976-01', 'month', ${t.id}, 'https://www.youtube.com/watch?v=AAAAAAAAAAA'),
               (${objs[1].id}, 'Earlier show', 'full_show', '1975', 'year', null, null),
               (${objs[2].id}, 'Undated', null, null, null, null, null)
        RETURNING id`);
      await tx.execute(sql`
        INSERT INTO video_appearances (video_id, wrestler_id)
        VALUES (${vs[0].id}, ${ws[0].id}), (${vs[0].id}, ${ws[1].id}), (${vs[1].id}, ${ws[1].id}),
               (${vs[2].id}, ${ws[1].id})`);

      expect(await getVideo(tx, vs[0].id)).toMatchObject({
        title: "Later match",
        territory_name: "World Wrestling Association (Indianapolis)",
        original_online: false,
        wrestlers: [
          { id: ws[1].id, name: "Dick the Bruiser" },
          { id: ws[0].id, name: "The Crusher" },
        ],
      });
      expect(await getVideo(tx, -1)).toBeNull();
      expect((await videosForWrestler(tx, ws[1].id)).map((v) => v.title)).toEqual([
        "Earlier show",
        "Later match",
        "Undated",
      ]);
    });
  });
});
