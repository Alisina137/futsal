ALTER TABLE "team_announcements"
 ADD COLUMN "category" varchar(24) NOT NULL DEFAULT 'GENERAL',
 ADD COLUMN "priority" varchar(16) NOT NULL DEFAULT 'NORMAL',
 ADD COLUMN "status" varchar(16) NOT NULL DEFAULT 'SENT',
 ADD COLUMN "pinned" boolean NOT NULL DEFAULT false,
 ADD COLUMN "notify_members" boolean NOT NULL DEFAULT true,
 ADD COLUMN "require_acknowledgment" boolean NOT NULL DEFAULT false,
 ADD COLUMN "audience" varchar(16) NOT NULL DEFAULT 'ALL',
 ADD COLUMN "selected_recipient_ids" jsonb NOT NULL DEFAULT '[]'::jsonb,
 ADD COLUMN "recipient_snapshot" boolean NOT NULL DEFAULT false,
 ADD COLUMN "scheduled_at" timestamptz,
 ADD COLUMN "published_at" timestamptz,
 ADD COLUMN "notification_pending" boolean NOT NULL DEFAULT false,
 ADD COLUMN "last_reminded_at" timestamptz,
 ADD CONSTRAINT "team_announcements_category_check" CHECK ("category" IN ('GENERAL','TRAINING','MATCH','MEETING','FINANCIAL','ADMINISTRATIVE','EMERGENCY')),
 ADD CONSTRAINT "team_announcements_priority_check" CHECK ("priority" IN ('NORMAL','IMPORTANT','URGENT')),
 ADD CONSTRAINT "team_announcements_status_check" CHECK ("status" IN ('DRAFT','SCHEDULED','SENT','ARCHIVED')),
 ADD CONSTRAINT "team_announcements_audience_check" CHECK ("audience" IN ('ALL','PLAYERS','CAPTAINS','SELECTED')),
 ADD CONSTRAINT "team_announcements_schedule_check" CHECK ("status" <> 'SCHEDULED' OR "scheduled_at" IS NOT NULL);
--> statement-breakpoint
CREATE TABLE "team_announcement_recipients" (
 "announcement_id" uuid NOT NULL REFERENCES "team_announcements"("id") ON DELETE CASCADE,
 "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
 "read_at" timestamptz,
 "acknowledged_at" timestamptz,
 PRIMARY KEY ("announcement_id","user_id")
);
--> statement-breakpoint
CREATE INDEX "team_announcement_recipients_user_idx" ON "team_announcement_recipients" ("user_id","announcement_id");
--> statement-breakpoint
CREATE INDEX "team_announcements_schedule_idx" ON "team_announcements" ("status","scheduled_at");
