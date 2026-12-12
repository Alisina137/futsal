-- Phase 82: additive subscription and venue staff foundation.
-- No subscriptions, role grants, payments, or existing account credentials are changed.
ALTER TABLE "role_subscriptions"
  DROP CONSTRAINT "role_subscriptions_paid_role_check",
  ADD CONSTRAINT "role_subscriptions_paid_role_check"
    CHECK ("role" IN ('VENUE_OWNER','TEAM_MANAGER','COMPETITION_ADMIN'));
--> statement-breakpoint
CREATE TABLE "paid_role_prices" (
  "role" "user_role" PRIMARY KEY,
  "monthly_price_afn" integer NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "paid_role_prices_role_check" CHECK ("role" IN ('VENUE_OWNER','TEAM_MANAGER','COMPETITION_ADMIN')),
  CONSTRAINT "paid_role_prices_amount_check" CHECK ("monthly_price_afn" BETWEEN 1 AND 1000000)
);
--> statement-breakpoint
INSERT INTO "paid_role_prices" ("role","monthly_price_afn")
VALUES ('VENUE_OWNER',1000),('TEAM_MANAGER',300),('COMPETITION_ADMIN',500);
--> statement-breakpoint
CREATE TABLE "venue_staff_memberships" (
  "venue_id" uuid NOT NULL REFERENCES "venues"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "status" varchar(16) NOT NULL DEFAULT 'PENDING',
  "permissions" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "must_change_credentials" boolean NOT NULL DEFAULT true,
  "credential_expires_at" timestamptz,
  "credentials_changed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("venue_id","user_id"),
  CONSTRAINT "venue_staff_memberships_status_check" CHECK ("status" IN ('PENDING','ACTIVE','SUSPENDED')),
  CONSTRAINT "venue_staff_memberships_permissions_check" CHECK (jsonb_typeof("permissions") = 'array')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "venue_staff_memberships_user_uq" ON "venue_staff_memberships" ("user_id");
