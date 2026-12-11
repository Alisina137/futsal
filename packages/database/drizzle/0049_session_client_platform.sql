-- Nullable for existing sessions; scope is immutable after creation.
ALTER TABLE "sessions" ADD COLUMN "client_platform" text;
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_client_platform_check" CHECK ("client_platform" IS NULL OR "client_platform" IN ('MOBILE', 'WEB'));
