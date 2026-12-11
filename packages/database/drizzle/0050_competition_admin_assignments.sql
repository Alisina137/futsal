CREATE TABLE public.competition_admin_assignments (
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  assigned_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (competition_id, user_id)
);
--> statement-breakpoint
CREATE INDEX competition_admin_assignments_user_idx ON public.competition_admin_assignments (user_id);
