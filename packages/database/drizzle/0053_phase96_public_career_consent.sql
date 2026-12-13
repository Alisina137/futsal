-- Phase 96: existing private preferences remain private unless the player explicitly opts in.
ALTER TABLE "player_dashboard_preferences" ADD COLUMN "public_career_details" boolean NOT NULL DEFAULT false;
