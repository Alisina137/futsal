CREATE TABLE "booking_series" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "player_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "venue_id" uuid NOT NULL REFERENCES "venues"("id") ON DELETE RESTRICT,
  "area_id" uuid NOT NULL REFERENCES "venue_areas"("id") ON DELETE RESTRICT,
  "frequency" varchar(8) NOT NULL CHECK ("frequency" IN ('DAILY','WEEKLY')),
  "end_date" varchar(10) NOT NULL,
  "idempotency_key" varchar(80) NOT NULL,
  "request_hash" varchar(64) NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "booking_series_actor_key_uq" ON "booking_series" ("player_user_id","idempotency_key");
--> statement-breakpoint
CREATE INDEX "booking_series_venue_idx" ON "booking_series" ("venue_id");
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "series_id" uuid REFERENCES "booking_series"("id") ON DELETE RESTRICT;
--> statement-breakpoint
CREATE INDEX "bookings_series_idx" ON "bookings" ("series_id","starts_at");
