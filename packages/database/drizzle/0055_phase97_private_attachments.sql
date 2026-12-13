ALTER TABLE "team_announcement_recipients" ADD COLUMN "delivery_recipient" boolean NOT NULL DEFAULT true;
--> statement-breakpoint
CREATE TABLE "team_announcement_attachments" (
 "announcement_id" uuid PRIMARY KEY REFERENCES "team_announcements"("id") ON DELETE CASCADE,
 "filename" varchar(160) NOT NULL,
 "mime_type" varchar(64) NOT NULL,
 "size_bytes" integer NOT NULL CHECK ("size_bytes" BETWEEN 1 AND 2097152),
 "content_base64" text NOT NULL,
 "created_at" timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT "team_announcement_attachment_mime_check" CHECK ("mime_type" IN ('image/jpeg','image/png','application/pdf'))
);
