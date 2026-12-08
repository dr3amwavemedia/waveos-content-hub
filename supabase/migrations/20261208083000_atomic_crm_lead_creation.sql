CREATE OR REPLACE FUNCTION public.create_crm_lead_with_contact(
  _account_id uuid,
  _business_name text,
  _first_name text,
  _last_name text,
  _email text,
  _phone text,
  _industry text,
  _interested_services text[],
  _lead_source text,
  _priority public.crm_priority,
  _estimated_value_cents integer,
  _next_follow_up_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  -- A contact failure rolls back the account and its activity trigger.
  -- The browser repeats the same account ID if the commit response is lost.
  INSERT INTO public.crm_accounts (
    id, business_name, email, phone, industry, interested_services, lead_source,
    priority, estimated_value_cents, next_follow_up_at
  ) VALUES (
    _account_id, _business_name, _email, _phone, _industry, _interested_services, _lead_source,
    _priority, _estimated_value_cents, _next_follow_up_at
  )
  ON CONFLICT (id) DO NOTHING;

  IF FOUND THEN
    INSERT INTO public.crm_contacts (
      account_id, first_name, last_name, email, phone, is_primary
    ) VALUES (_account_id, _first_name, _last_name, _email, _phone, true);
  ELSIF NOT EXISTS (
    SELECT 1
    FROM public.crm_accounts AS account
    JOIN public.crm_contacts AS contact ON contact.account_id = account.id
    WHERE account.id = _account_id
      AND account.created_by = (SELECT auth.uid())
      AND contact.is_primary
  ) THEN
    RAISE EXCEPTION 'The CRM lead could not be verified. Reload before retrying.' USING ERRCODE = '42501';
  END IF;

  RETURN _account_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_crm_lead_with_contact(
  uuid, text, text, text, text, text, text, text[], text, public.crm_priority, integer, timestamptz
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_crm_lead_with_contact(
  uuid, text, text, text, text, text, text, text[], text, public.crm_priority, integer, timestamptz
) TO authenticated;
