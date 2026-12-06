-- Phase 31: retain all existing verified reviews and bookings.
CREATE TABLE "venue_review_details" (
 "review_id" uuid PRIMARY KEY REFERENCES "venue_reviews"("id") ON DELETE CASCADE,
 "edited_at" timestamptz,
 "owner_reply" varchar(500),
 "reply_updated_at" timestamptz,
 "hidden_at" timestamptz,
 CONSTRAINT "venue_review_reply_pair" CHECK (("owner_reply" IS NULL) = ("reply_updated_at" IS NULL)),
 CONSTRAINT "venue_review_reply_nonblank" CHECK ("owner_reply" IS NULL OR length(trim("owner_reply")) > 0)
);
--> statement-breakpoint
ALTER TABLE "community_reports" DROP CONSTRAINT "community_reports_target_type_check";
--> statement-breakpoint
ALTER TABLE "community_reports" ADD CONSTRAINT "community_reports_target_type_check" CHECK ("target_type" IN ('USER','VENUE','POST','COMMENT','PROMOTION','REVIEW'));
