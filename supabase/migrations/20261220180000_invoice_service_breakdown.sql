ALTER TABLE public.client_invoices
  ADD COLUMN IF NOT EXISTS discount_name text,
  ADD COLUMN IF NOT EXISTS discount_memo text;

-- Preserve both price keys used by previous invoice writers. Calculate money
-- by rounding each line to cents before adding it to the subtotal.
CREATE OR REPLACE FUNCTION public.invoice_line_items_total(_items jsonb)
RETURNS bigint
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $function$
DECLARE
  item jsonb;
  rate jsonb;
  quantity numeric;
  unit_cents numeric;
  total numeric := 0;
BEGIN
  IF jsonb_typeof(_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'line_items_must_be_array';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(_items) LOOP
    rate := COALESCE(NULLIF(item->'unit_cents', 'null'::jsonb), item->'unitCents');
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
       OR jsonb_typeof(item->'description') IS DISTINCT FROM 'string'
       OR length(btrim(item->>'description')) = 0
       OR jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number'
       OR jsonb_typeof(rate) IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'invalid_invoice_line_item';
    END IF;

    quantity := (item->>'quantity')::numeric;
    unit_cents := rate::numeric;
    IF quantity <= 0 OR quantity <> trunc(quantity, 2)
       OR unit_cents < 0 OR unit_cents <> trunc(unit_cents) THEN
      RAISE EXCEPTION 'invalid_invoice_line_item_amount';
    END IF;
    total := total + round(quantity * unit_cents);
    IF total > 2147483647 THEN
      RAISE EXCEPTION 'invoice_total_too_large';
    END IF;
  END LOOP;

  RETURN total::bigint;
END;
$function$;
