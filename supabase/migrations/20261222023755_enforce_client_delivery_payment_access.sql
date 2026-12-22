-- Read the current invoice state each time a DWM client opens a delivery.
-- Timestamp matching covers staged invoices and deliveries without a captured
-- lock. A newer invoice must not hold an earlier delivery merely by existing.
CREATE FUNCTION public.delivery_payment_blocked(
  _workspace_id uuid, _available_since timestamptz, _delivery_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN NOT (
      coalesce(auth.role() = 'service_role', false)
      OR public.is_dream_wave_staff(auth.uid())
      OR public.is_workspace_member(auth.uid(), _workspace_id)
    ) THEN true
    ELSE EXISTS (
      SELECT 1
      FROM public.client_invoices AS invoice
      JOIN public.workspaces AS workspace ON workspace.id = invoice.workspace_id
      WHERE invoice.workspace_id = _workspace_id
        AND workspace.data_source = 'client_data'
        AND invoice.delivery_lock_enabled
        AND invoice.status NOT IN ('paid', 'void')
        AND (
          invoice.created_at <= _available_since
          OR EXISTS (
            SELECT 1
            FROM public.invoice_delivery_locks AS lock
            WHERE lock.invoice_id = invoice.id AND lock.delivery_id = _delivery_id
          )
        )
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.delivery_payment_blocked(uuid, timestamptz, uuid)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.delivery_access_unlocked(_delivery_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce((
    SELECT NOT public.delivery_payment_blocked(
      delivery.workspace_id, delivery.updated_at, delivery.id
    )
    FROM public.client_deliveries AS delivery
    WHERE delivery.id = _delivery_id
  ), false);
$$;

-- A permissive membership or staff-write policy cannot override this SELECT
-- condition. Access still requires the existing permissive workspace policy.
CREATE POLICY "Require payment for client delivery reads"
  ON public.client_deliveries AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    public.is_dream_wave_staff((SELECT auth.uid()))
    OR public.delivery_access_unlocked(id)
  );

ALTER TABLE public.workspace_frameio_sources ADD COLUMN assigned_at timestamptz;

UPDATE public.workspace_frameio_sources SET assigned_at = updated_at;

ALTER TABLE public.workspace_frameio_sources
  ALTER COLUMN assigned_at SET DEFAULT now(),
  ALTER COLUMN assigned_at SET NOT NULL;

CREATE FUNCTION public.set_frameio_share_assigned_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.assigned_at := now();
  ELSIF OLD.share_url IS DISTINCT FROM NEW.share_url THEN
    NEW.assigned_at := now();
  ELSE
    NEW.assigned_at := OLD.assigned_at;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_frameio_share_assigned_at()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER set_frameio_share_assigned_at
  BEFORE INSERT OR UPDATE ON public.workspace_frameio_sources
  FOR EACH ROW EXECUTE FUNCTION public.set_frameio_share_assigned_at();

CREATE FUNCTION public.frameio_delivery_access_unlocked(_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce((
    SELECT NOT public.delivery_payment_blocked(source.workspace_id, source.assigned_at, NULL)
    FROM public.workspace_frameio_sources AS source
    WHERE source.workspace_id = _workspace_id
  ), false);
$$;

REVOKE ALL ON FUNCTION public.frameio_delivery_access_unlocked(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.frameio_delivery_access_unlocked(uuid) TO authenticated;

CREATE POLICY "Require payment for assigned Frame.io shares"
  ON public.workspace_frameio_sources AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    public.can_staff_manage_workspace((SELECT auth.uid()), workspace_id)
    OR public.frameio_delivery_access_unlocked(workspace_id)
  );

-- Imported copies retain URLs. Use the same source policy when reading them so
-- the client cannot receive a separate copy of a held share through the gallery.
CREATE POLICY "Require readable Frame.io source for imported client media"
  ON public.media_assets AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    source_provider IS DISTINCT FROM 'frameio'
    OR public.can_staff_manage_workspace((SELECT auth.uid()), workspace_id)
    OR EXISTS (
      SELECT 1
      FROM public.workspaces AS workspace
      WHERE workspace.id = media_assets.workspace_id AND workspace.data_source = 'os_data'
    )
    OR EXISTS (
      SELECT 1
      FROM public.workspace_frameio_sources AS source
      WHERE source.workspace_id = media_assets.workspace_id
        AND source.frameio_share_id = media_assets.external_parent_id
    )
  );
