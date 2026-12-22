-- Sanitized delivery access for the client portal. Both functions are additive:
-- the restrictive SELECT policies on client_deliveries stay exactly as they are,
-- so a held row is still withheld from direct table reads.
--
-- _as_client lets Dream Wave staff preview what the client would get. It can
-- only reduce what staff receive; real clients are always evaluated as clients.

-- Lists a workspace's deliveries without ever returning the stored link. A held
-- delivery keeps its title, kind and date so the portal can show a locked card.
CREATE FUNCTION public.list_client_deliveries(
  _workspace_id uuid, _as_client boolean DEFAULT false
)
RETURNS TABLE (
  id uuid,
  workspace_id uuid,
  title text,
  description text,
  kind public.delivery_kind,
  delivered_at timestamptz,
  is_pinned boolean,
  updated_at timestamptz,
  locked boolean,
  has_link boolean,
  link_host text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH caller AS (
    SELECT
      (SELECT auth.uid()) AS uid,
      coalesce(public.is_dream_wave_staff((SELECT auth.uid())), false) AS staff
  ),
  scoped AS (
    SELECT
      delivery.*,
      (
        (NOT caller.staff OR coalesce(_as_client, false))
        AND public.delivery_payment_blocked(
          delivery.workspace_id, delivery.updated_at, delivery.id
        )
      ) AS is_locked
    FROM public.client_deliveries AS delivery
    CROSS JOIN caller
    WHERE delivery.workspace_id = _workspace_id
      AND caller.uid IS NOT NULL
      AND (caller.staff OR public.is_workspace_member(caller.uid, _workspace_id))
  )
  SELECT
    scoped.id,
    scoped.workspace_id,
    scoped.title,
    CASE WHEN scoped.is_locked THEN NULL ELSE scoped.description END,
    scoped.kind,
    scoped.delivered_at,
    scoped.is_pinned,
    scoped.updated_at,
    scoped.is_locked,
    (NOT scoped.is_locked AND scoped.url ~* '^https://[^[:space:]]+$'),
    CASE
      WHEN scoped.is_locked THEN NULL
      ELSE lower(substring(scoped.url from '^[Hh][Tt][Tt][Pp][Ss]://(?:[^/?#@]*@)?([^/?#:]+)'))
    END
  FROM scoped
  ORDER BY scoped.delivered_at DESC;
$$;

REVOKE ALL ON FUNCTION public.list_client_deliveries(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_client_deliveries(uuid, boolean) TO authenticated;

-- Resolves one delivery for the WaveOS open path. The link is returned only
-- when the caller is signed in, belongs to the workspace (or is staff) and the
-- delivery is not held at the moment of the call.
CREATE FUNCTION public.open_client_delivery(
  _delivery_id uuid, _as_client boolean DEFAULT false
)
RETURNS TABLE (status text, url text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _uid uuid := auth.uid();
  _staff boolean;
  _delivery public.client_deliveries%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN
    RETURN QUERY SELECT 'unauthenticated'::text, NULL::text;
    RETURN;
  END IF;

  _staff := coalesce(public.is_dream_wave_staff(_uid), false);

  SELECT delivery.* INTO _delivery
  FROM public.client_deliveries AS delivery
  WHERE delivery.id = _delivery_id;

  -- A missing delivery and one in another workspace answer identically.
  IF NOT FOUND
     OR NOT (_staff OR public.is_workspace_member(_uid, _delivery.workspace_id)) THEN
    RETURN QUERY SELECT 'not_found'::text, NULL::text;
    RETURN;
  END IF;

  IF (NOT _staff OR coalesce(_as_client, false))
     AND public.delivery_payment_blocked(
       _delivery.workspace_id, _delivery.updated_at, _delivery.id
     ) THEN
    RETURN QUERY SELECT 'locked'::text, NULL::text;
    RETURN;
  END IF;

  RETURN QUERY SELECT 'ok'::text, _delivery.url;
END;
$$;

REVOKE ALL ON FUNCTION public.open_client_delivery(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_client_delivery(uuid, boolean) TO authenticated;
