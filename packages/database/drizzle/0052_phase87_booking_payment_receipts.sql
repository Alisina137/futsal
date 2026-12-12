-- Phase 87: append-only customer booking receipts, separate from subscription billing.
CREATE TABLE "booking_payment_receipts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "booking_id" uuid NOT NULL REFERENCES "bookings"("id") ON DELETE RESTRICT,
  "amount_afn" integer NOT NULL,
  "method" varchar(16) NOT NULL,
  "request_id" uuid NOT NULL,
  "recorded_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "recorded_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "booking_payment_receipts_amount_check" CHECK ("amount_afn" BETWEEN 1 AND 1000000),
  CONSTRAINT "booking_payment_receipts_method_check" CHECK ("method" IN ('CASH','TRANSFER'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "booking_payment_receipts_request_uq" ON "booking_payment_receipts" ("booking_id","request_id");
--> statement-breakpoint
CREATE INDEX "booking_payment_receipts_booking_idx" ON "booking_payment_receipts" ("booking_id","recorded_at");
