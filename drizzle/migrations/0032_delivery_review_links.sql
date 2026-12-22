-- DWM guest review links for unlocked client deliveries. Additive only: the
-- restrictive delivery policies and helper functions are not touched.
CREATE TABLE public.delivery_review_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  -- NULL means the workspace's assigned Frame.io share.
  delivery_id uuid REFERENCES public.client_deliveries(id) ON DELETE CASCADE,
  -- SHA-256 of the guest token. The token itself is never stored.
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  revoked_at timestamptz,
  revoked_by uuid,
  last_opened_at timestamptz,
  open_count integer NOT NULL DEFAULT 0
);

CREATE INDEX delivery_review_links_workspace_idx
  ON public.delivery_review_links (workspace_id, created_at DESC);
CREATE INDEX delivery_review_links_delivery_idx
  ON public.delivery_review_links (delivery_id);

-- Staff may list links to revoke them, but never read the token hash.
GRANT SELECT (
  id, workspace_id, delivery_id, created_by, created_at, expires_at,
  revoked_at, revoked_by, last_opened_at, open_count
) ON public.delivery_review_links TO authenticated;
GRANT ALL ON public.delivery_review_links TO service_role;

ALTER TABLE public.delivery_review_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Dream Wave staff view review links"
  ON public.delivery_review_links
  FOR SELECT TO authenticated
  USING ((SELECT public.is_dream_wave_staff((SELECT auth.uid()))));