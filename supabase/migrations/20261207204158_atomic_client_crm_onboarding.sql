CREATE OR REPLACE FUNCTION public.create_client_with_crm(
  _workspace_id uuid, _workspace jsonb, _contact jsonb, _match_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  business text := btrim(_workspace->>'name');
  first_name text := btrim(_contact->>'first');
  last_name text := nullif(btrim(_contact->>'last'), '');
  contact_email text := nullif(lower(btrim(_contact->>'email')), '');
  contact_phone text := nullif(btrim(_contact->>'phone'), '');
  digits text := regexp_replace(coalesce(contact_phone, ''), '[^0-9]', '', 'g');
  matches uuid[];
  matched public.crm_accounts%ROWTYPE;
  saved public.workspaces%ROWTYPE;
  lock_key text;
BEGIN
  IF actor IS NULL OR NOT public.has_role(actor, 'dream_wave_owner') THEN
    RAISE EXCEPTION 'client_owner_required';
  END IF;
  IF coalesce(char_length(business), 0) NOT BETWEEN 2 AND 160
    OR coalesce(char_length(first_name), 0) NOT BETWEEN 1 AND 80
    OR (_workspace->>'slug') IS NULL OR _workspace_id IS NULL
    OR (contact_email IS NOT NULL AND contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+$')
    OR (contact_phone IS NOT NULL AND (char_length(digits) NOT BETWEEN 7 AND 18 OR char_length(contact_phone) > 60))
  THEN RAISE EXCEPTION 'client_intake_invalid'; END IF;

  -- A replay uses the same workspace id. Overlapping CRM identities serialize
  -- before looking up matches, so two onboarding attempts can't create two leads.
  FOR lock_key IN
    SELECT DISTINCT key FROM unnest(ARRAY[
      'workspace:' || _workspace_id::text, 'business:' || lower(business),
      'email:' || contact_email, 'phone:' || nullif(digits, '')
    ]) AS keys(key) WHERE key IS NOT NULL ORDER BY key
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('waveos:client-onboarding:' || lock_key, 0));
  END LOOP;

  SELECT * INTO saved FROM public.workspaces w WHERE w.id = _workspace_id;
  IF FOUND THEN
    IF saved.created_by IS DISTINCT FROM actor OR saved.data_source <> 'client_data' THEN
      RAISE EXCEPTION 'client_workspace_conflict';
    END IF;
    RETURN jsonb_build_object('id', saved.id, 'name', saved.name, 'crm', 'already_saved');
  END IF;

  SELECT array_agg(a.id ORDER BY a.id) INTO matches
  FROM public.crm_accounts a
  WHERE lower(btrim(a.business_name)) = lower(business)
    OR (contact_email IS NOT NULL AND lower(btrim(a.email)) = contact_email)
    OR (contact_phone IS NOT NULL AND regexp_replace(a.phone, '[^0-9]', '', 'g') = digits)
    OR EXISTS (
      SELECT 1 FROM public.crm_contacts c
      WHERE c.account_id = a.id AND (
        (contact_email IS NOT NULL AND lower(btrim(c.email)) = contact_email)
        OR (contact_phone IS NOT NULL AND regexp_replace(c.phone, '[^0-9]', '', 'g') = digits)
      )
    );

  IF _match_id IS NOT NULL AND NOT coalesce(_match_id = ANY(matches), false) THEN
    RAISE EXCEPTION 'client_match_changed';
  END IF;
  IF _match_id IS NULL AND coalesce(cardinality(matches), 0) > 0 THEN
    RETURN jsonb_build_object('candidates', (
      SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.business_name, 'email', a.email,
        'selectable', a.linked_workspace_id IS NULL AND a.stage <> 'archived'
      ) ORDER BY a.business_name, a.id)
      FROM public.crm_accounts a WHERE a.id = ANY(matches)
    ));
  END IF;
  IF _match_id IS NOT NULL THEN
    SELECT * INTO matched FROM public.crm_accounts a WHERE a.id = _match_id FOR UPDATE;
    IF NOT FOUND OR matched.linked_workspace_id IS NOT NULL OR matched.stage = 'archived' THEN
      RAISE EXCEPTION 'client_match_unavailable';
    END IF;
  END IF;

  INSERT INTO public.workspaces (
    id, name, business_name, client_name, slug, industry, timezone, created_by, data_source,
    status, access_tier, feature_overrides, account_status, agreement_term, access_expires_at,
    wedding_display_name, wedding_theme
  ) VALUES (
    _workspace_id, business, business, concat_ws(' ', first_name, last_name),
    _workspace->>'slug', _workspace->>'industry', _workspace->>'timezone', actor, 'client_data',
    'onboarding', (_workspace->>'access_tier')::public.client_access_tier,
    coalesce(_workspace->'feature_overrides', '{}'::jsonb), 'pending',
    (_workspace->>'agreement_term')::public.agreement_term,
    (_workspace->>'access_expires_at')::timestamptz,
    _workspace->>'wedding_display_name', _workspace->>'wedding_theme'
  ) RETURNING * INTO saved;

  IF _match_id IS NOT NULL THEN
    PERFORM public.crm_link_lead_to_workspace(_match_id, saved.id);
    RETURN jsonb_build_object('id', saved.id, 'name', saved.name, 'crm', 'linked');
  END IF;

  INSERT INTO public.crm_accounts (
    business_name, email, phone, industry, interested_services, lead_source, priority,
    estimated_value_cents, next_follow_up_at, stage, linked_workspace_id, converted_at, created_by
  ) VALUES (
    business, contact_email, contact_phone, saved.industry,
    ARRAY(SELECT jsonb_array_elements_text(coalesce(_contact->'services', '[]'::jsonb))),
    _contact->>'lead_source', coalesce(_contact->>'priority', 'normal')::public.crm_priority,
    (_contact->>'value_cents')::integer, (_contact->>'follow_up')::timestamptz,
    'won', saved.id, now(), actor
  ) RETURNING * INTO matched;
  INSERT INTO public.crm_contacts (account_id, first_name, last_name, email, phone, is_primary, created_by)
  VALUES (matched.id, first_name, last_name, contact_email, contact_phone, true, actor);

  RETURN jsonb_build_object('id', saved.id, 'name', saved.name, 'crm', 'created');
END;
$$;

REVOKE ALL ON FUNCTION public.create_client_with_crm(uuid, jsonb, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_client_with_crm(uuid, jsonb, jsonb, uuid) TO authenticated;
