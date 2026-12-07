-- Phase 65: additive nullable binding; existing push device rows and sessions are preserved.
ALTER TABLE "push_devices" ADD COLUMN "session_id" uuid REFERENCES "sessions"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX "push_devices_session_idx" ON "push_devices" ("session_id");
