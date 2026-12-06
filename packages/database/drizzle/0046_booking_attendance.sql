CREATE TABLE "booking_attendance_events" (
  "booking_id" uuid NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL CONSTRAINT "attendance_revision_range" CHECK ("revision" BETWEEN 1 AND 100),
  "actor_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "action" varchar(12) NOT NULL CONSTRAINT "attendance_valid_action" CHECK ("action" IN ('CHECK_IN','COMPLETE','NO_SHOW','CORRECT')),
  "previous_state" varchar(12) NOT NULL CONSTRAINT "attendance_valid_previous" CHECK ("previous_state" IN ('UNKNOWN','CHECKED_IN','COMPLETED','NO_SHOW')),
  "state" varchar(12) NOT NULL CONSTRAINT "attendance_valid_state" CHECK ("state" IN ('UNKNOWN','CHECKED_IN','COMPLETED','NO_SHOW')),
  "reason" varchar(240),
  "recorded_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("booking_id","revision"),
  CONSTRAINT "attendance_changed_state" CHECK ("previous_state" <> "state"),
  CONSTRAINT "attendance_required_reason" CHECK ("action" NOT IN ('CORRECT','NO_SHOW') OR ("reason" IS NOT NULL AND length(trim("reason")) >= 3))
);
