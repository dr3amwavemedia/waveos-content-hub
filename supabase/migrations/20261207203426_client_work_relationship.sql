-- The service relationship is independent of billing, access and CRM stages.
ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS client_work_active boolean NOT NULL DEFAULT true;
