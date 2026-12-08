import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// Run with the entry point of a local PGlite 0.3.15 package. The database exists
// only in memory. No connection string or credentials are read.
const entry = process.argv[2];
assert.ok(entry, "Pass the path to the local PGlite JavaScript entry point.");
const { PGlite } = await import(pathToFileURL(entry).href);
const db = new PGlite();

const staff = "00000000-0000-4000-8000-000000000001";
const otherStaff = "00000000-0000-4000-8000-000000000002";
const owner = "00000000-0000-4000-8000-000000000003";
const account = "00000000-0000-4000-8000-000000000010";
const otherAccount = "00000000-0000-4000-8000-000000000011";
const original = "00000000-0000-4000-8000-000000000020";
const next = "00000000-0000-4000-8000-000000000021";
const otherContact = "00000000-0000-4000-8000-000000000022";
const migration = (file) => readFile(new URL("../../supabase/migrations/" + file, import.meta.url), "utf8");

async function signIn(id) {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
  await db.exec("SET ROLE authenticated");
}

function choose(contactId, accountId = account) {
  return db.query("SELECT public.set_crm_primary_contact($1, $2)", [accountId, contactId]);
}

async function checkPrimary(expected, accountId = account) {
  const { rows } = await db.query(
    "SELECT id FROM public.crm_contacts WHERE account_id = $1 AND is_primary",
    [accountId],
  );
  assert.deepEqual(rows.map(({ id }) => id), [expected]);
}

try {
  // Minimal auth and workspace dependencies for the actual CRM table, index,
  // and RLS migrations. IDs and role grants are entirely synthetic.
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE TABLE public.workspaces (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION public.has_role(id uuid, role_name text) RETURNS boolean LANGUAGE sql STABLE AS
      $$ SELECT CASE role_name
        WHEN 'dream_wave_owner' THEN id = '${owner}'::uuid
        WHEN 'dream_wave_team' THEN id IN ('${staff}'::uuid, '${otherStaff}'::uuid)
        ELSE false END $$;
    CREATE FUNCTION public.is_dream_wave_staff(id uuid) RETURNS boolean LANGUAGE sql STABLE AS
      $$ SELECT public.has_role(id, 'dream_wave_owner') OR public.has_role(id, 'dream_wave_team') $$;
    CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    INSERT INTO auth.users (id) VALUES ('${staff}'), ('${otherStaff}'), ('${owner}');
  `);
  await db.exec(await migration("20260805120000_crm_foundation.sql"));
  await db.exec(await migration("20260805190000_staff_scoped_crm.sql"));
  await db.exec(await migration("20261208045827_atomic_crm_primary_contact.sql"));

  await signIn(staff);
  await db.query("INSERT INTO public.crm_accounts (id, business_name) VALUES ($1, 'Fixture agency')", [account]);
  await db.query(
    "INSERT INTO public.crm_contacts (id, account_id, first_name, is_primary) VALUES ($1, $3, 'Original', true), ($2, $3, 'Target', false)",
    [original, next, account],
  );
  await signIn(otherStaff);
  await db.query("INSERT INTO public.crm_accounts (id, business_name) VALUES ($1, 'Other fixture agency')", [otherAccount]);
  await db.query("INSERT INTO public.crm_contacts (id, account_id, first_name, is_primary) VALUES ($1, $2, 'Other', true)",
    [otherContact, otherAccount]);

  await db.exec(`
    RESET ROLE;
    CREATE FUNCTION public.reject_test_promotion() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.id = '${next}'::uuid AND NEW.is_primary
          AND current_setting('waveos_test.reject_promotion', true) = 'on' THEN
        IF EXISTS (SELECT 1 FROM public.crm_contacts WHERE account_id = NEW.account_id AND is_primary) THEN
          RAISE EXCEPTION 'The clear step did not run before the failure';
        END IF;
        RAISE EXCEPTION 'Synthetic second write failure' USING ERRCODE = 'P0099';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER reject_test_promotion BEFORE UPDATE ON public.crm_contacts
    FOR EACH ROW EXECUTE FUNCTION public.reject_test_promotion();
  `);
  await signIn(staff);
  await db.exec("SET waveos_test.reject_promotion = 'on'");
  await assert.rejects(() => choose(next), { code: "P0099" });
  await checkPrimary(original);
  await db.exec("SET waveos_test.reject_promotion = 'off'");
  await choose(next);
  await checkPrimary(next);
  await db.exec("SET waveos_test.reject_promotion = 'on'");
  await choose(next);
  await checkPrimary(next);
  console.log("Rollback after clearing, successful retry, and idempotent replay passed");

  await assert.rejects(() => choose(otherContact), { code: "P0002" });
  await assert.rejects(() => choose(otherContact, otherAccount), { code: "42501" });
  await checkPrimary(next);
  await signIn(otherStaff);
  await checkPrimary(otherContact, otherAccount);
  await assert.rejects(() => choose(original), { code: "42501" });
  await signIn(owner);
  await choose(original);
  await checkPrimary(original);
  await db.exec("RESET ROLE; SET ROLE anon");
  await assert.rejects(() => choose(next), { code: "42501" });
  console.log("Cross-account, staff assignment, owner access and anonymous denial passed");
} finally {
  await db.close();
}
