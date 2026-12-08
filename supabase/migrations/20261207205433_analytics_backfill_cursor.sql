ALTER TABLE public.social_metric_backfill_runs
  ADD COLUMN IF NOT EXISTS background_next_page integer NOT NULL DEFAULT 1
    CHECK (background_next_page >= 1),
  ADD COLUMN IF NOT EXISTS background_window_end date,
  ADD COLUMN IF NOT EXISTS background_next_at timestamptz;
