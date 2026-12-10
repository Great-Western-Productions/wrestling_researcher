-- Review picks on /lake/<id> (Kaneo WBK-377).
--
-- The review form picks a promotion from territories and wrestlers from
-- wrestlers instead of taking free text. A review keeps the picked territory
-- in territory_id, and one review_wrestlers row per wrestler in the order
-- given: a curated wrestler, or a pending_wrestlers row for a name no curated
-- wrestler matched. The names also stay in reviews.guessed for reading back.

ALTER TABLE "lake"."reviews" ADD COLUMN "territory_id" integer;
--> statement-breakpoint
ALTER TABLE "lake"."reviews" ADD CONSTRAINT "reviews_territory_fk"
	FOREIGN KEY ("territory_id") REFERENCES "public"."territories"("id") ON DELETE SET NULL;
--> statement-breakpoint

CREATE TABLE "lake"."review_wrestlers" (
	"review_id" integer NOT NULL,
	"position" integer NOT NULL,
	"wrestler_id" integer,
	"pending_wrestler_id" integer,
	CONSTRAINT "review_wrestlers_pkey" PRIMARY KEY ("review_id", "position"),
	CONSTRAINT "review_wrestlers_one_check"
		CHECK (("wrestler_id" IS NULL) <> ("pending_wrestler_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "lake"."review_wrestlers" ADD CONSTRAINT "review_wrestlers_review_fk"
	FOREIGN KEY ("review_id") REFERENCES "lake"."reviews"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "lake"."review_wrestlers" ADD CONSTRAINT "review_wrestlers_wrestler_fk"
	FOREIGN KEY ("wrestler_id") REFERENCES "public"."wrestlers"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "lake"."review_wrestlers" ADD CONSTRAINT "review_wrestlers_pending_fk"
	FOREIGN KEY ("pending_wrestler_id") REFERENCES "public"."pending_wrestlers"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE INDEX "idx_review_wrestlers_wrestler" ON "lake"."review_wrestlers" ("wrestler_id");
--> statement-breakpoint
CREATE INDEX "idx_review_wrestlers_pending" ON "lake"."review_wrestlers" ("pending_wrestler_id");
