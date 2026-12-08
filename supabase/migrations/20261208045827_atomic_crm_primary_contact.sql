CREATE OR REPLACE FUNCTION public.set_crm_primary_contact(_account_id uuid, _contact_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  already_primary boolean;
BEGIN
  -- Serialize primary-contact changes for the same account. Existing RLS also
  -- applies to this lock and to every contact read and update.
  PERFORM 1 FROM public.crm_accounts
  WHERE id = _account_id
  FOR NO KEY UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CRM account is unavailable' USING ERRCODE = '42501';
  END IF;

  SELECT is_primary INTO already_primary
  FROM public.crm_contacts
  WHERE account_id = _account_id AND id = _contact_id
  FOR NO KEY UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CRM contact is unavailable' USING ERRCODE = 'P0002';
  END IF;

  IF already_primary THEN
    RETURN;
  END IF;

  -- Clear first to satisfy the existing partial unique index. Any error,
  -- including a missing update, rolls back both changes in this call.
  UPDATE public.crm_contacts SET is_primary = false
  WHERE account_id = _account_id AND is_primary;

  UPDATE public.crm_contacts SET is_primary = true
  WHERE account_id = _account_id AND id = _contact_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CRM contact could not be updated' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_crm_primary_contact(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_crm_primary_contact(uuid, uuid) TO authenticated;
