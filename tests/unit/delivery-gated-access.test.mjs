import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DELIVERY_LOCKED_COPY,
  canOpenDelivery,
  decideDeliveryOpen,
  deliveryOpenMessagePage,
  safeDeliveryDestination,
} from "../../src/lib/delivery-access.ts";

const read = (path) => readFileSync(path, "utf8");
const migration = read("supabase/migrations/20261222050500_gated_client_delivery_access.sql");
const route = read("src/routes/api/deliveries.open.ts");
const frameioRoute = read("src/routes/api/frameio.media.ts");

const DELIVERY = "fcc36cc1-fbba-4507-9077-cf1432e51474";
const DESTINATION = "https://f.io/AbCd1234";
const token = (user) => `header.${user}.signature`;

// Stand-in for the database: the same rule open_client_delivery applies, read
// fresh on every call so a payment between two clicks changes the answer.
function portal({ invoicePaid = false, url = DESTINATION } = {}) {
  const state = { invoicePaid, url, lookups: 0 };
  const users = { owner: { staff: true }, client: { member: true }, stranger: {} };
  const deps = {
    verify: async (accessToken) => {
      const user = accessToken.split(".")[1];
      return users[user] ? { userId: user } : null;
    },
    lookup: async ({ userId, deliveryId, asClient }) => {
      state.lookups += 1;
      const user = users[userId];
      if (deliveryId !== DELIVERY || !(user.staff || user.member))
        return { status: "not_found", url: null };
      if ((!user.staff || asClient) && !state.invoicePaid) return { status: "locked", url: null };
      return { status: "ok", url: state.url };
    },
  };
  const open = (user, asClient = false, deliveryId = DELIVERY) =>
    decideDeliveryOpen({ deliveryId, accessToken: user ? token(user) : "", asClient }, deps);
  return { state, open };
}

test("the owner in normal mode opens a held delivery", async () => {
  const decision = await portal().open("owner");
  assert.deepEqual(decision, { outcome: "redirect", status: 303, location: DESTINATION });
});

test("the owner in View as Client gets the locked state and no destination", async () => {
  const decision = await portal().open("owner", true);
  assert.deepEqual(decision, { outcome: "locked", status: 423 });
  assert.equal(JSON.stringify(decision).includes("f.io"), false);
});

test("an unpaid real client is blocked", async () => {
  assert.deepEqual(await portal().open("client"), { outcome: "locked", status: 423 });
});

test("full payment unlocks on the next click with no manual step", async () => {
  const { state, open } = portal();
  assert.equal((await open("client")).outcome, "locked");
  state.invoicePaid = true;
  assert.deepEqual(await open("client"), { outcome: "redirect", status: 303, location: DESTINATION });
  assert.deepEqual(await open("owner", true), {
    outcome: "redirect",
    status: 303,
    location: DESTINATION,
  });
  assert.equal(state.lookups, 3, "every click re-reads the live state");
});

test("the redirect refuses unauthenticated, non-member and malformed requests", async () => {
  const { open, state } = portal({ invoicePaid: true });
  assert.deepEqual(await open(null), { outcome: "unauthenticated", status: 401 });
  assert.deepEqual(await open("forged"), { outcome: "unauthenticated", status: 401 });
  assert.deepEqual(await open("stranger"), { outcome: "not_found", status: 404 });
  assert.deepEqual(await open("client", false, "00000000-0000-4000-8000-000000000000"), {
    outcome: "not_found",
    status: 404,
  });
  assert.deepEqual(await open("client", false, "https://evil.example/"), {
    outcome: "invalid",
    status: 400,
  });
  assert.equal(state.lookups, 2, "rejected callers never reach the delivery lookup");
});

test("a paid delivery with an unsafe stored destination is never redirected", async () => {
  for (const url of [
    "http://f.io/abc",
    "https://evil.example/f.io",
    "https://f.io.evil.example/x",
    "https://f.io@evil.example/x",
    "https://user:pass@f.io/x",
    "https://f.io:8443/x",
    "javascript:alert(1)",
    "//f.io/x",
    "https://f.io/x\nhttps://evil.example",
    "",
    null,
  ]) {
    const decision = await portal({ invoicePaid: true, url }).open("client");
    assert.deepEqual(decision, { outcome: "unavailable", status: 422 }, String(url));
  }
});

test("only saved links on delivery providers are accepted as destinations", () => {
  for (const url of [
    "https://f.io/AbCd1234",
    "https://next.frame.io/share/abc",
    "https://client.dwmsrq.com/gallery",
    "https://jean833556.gallery.aftershoot.com/x",
    "https://www.dropbox.com/s/abc?dl=0",
  ])
    assert.equal(safeDeliveryDestination(url), new URL(url).toString());
});

test("a locked card never offers the open button, and refusal pages carry no link", () => {
  assert.equal(canOpenDelivery({ locked: true, has_link: true, link_host: "f.io" }), false);
  assert.equal(canOpenDelivery({ locked: false, has_link: true, link_host: "f.io" }), true);
  assert.equal(canOpenDelivery({ locked: false, has_link: true, link_host: "evil.example" }), false);
  const page = deliveryOpenMessagePage("locked");
  assert.match(page, new RegExp(DELIVERY_LOCKED_COPY.replace(".", "\\.")));
  assert.doesNotMatch(page, /https?:\/\//);
});

test("the database helpers withhold the link and keep the restrictive policies", () => {
  const list = migration.slice(
    migration.indexOf("CREATE FUNCTION public.list_client_deliveries"),
    migration.indexOf("CREATE FUNCTION public.open_client_delivery"),
  );
  const returns = list.slice(list.indexOf("RETURNS TABLE"), list.indexOf("LANGUAGE sql"));
  assert.doesNotMatch(returns, /\burl\b/);
  assert.match(list, /CASE WHEN scoped\.is_locked THEN NULL ELSE scoped\.description END/);
  assert.match(list, /caller\.staff OR public\.is_workspace_member\(caller\.uid, _workspace_id\)/);
  for (const sql of [list, migration.slice(migration.indexOf("CREATE FUNCTION public.open_client_delivery"))])
    assert.match(
      sql,
      /\(NOT (caller\.staff|_staff) OR coalesce\(_as_client, false\)\)\s+AND public\.delivery_payment_blocked\(/,
    );
  assert.match(migration, /RETURN QUERY SELECT 'locked'::text, NULL::text;/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.open_client_delivery\(uuid, boolean\) FROM PUBLIC, anon;/);
  assert.doesNotMatch(migration, /DROP POLICY|ALTER POLICY|CREATE POLICY|DISABLE ROW LEVEL/i);
});

test("the open route takes its destination only from the gated lookup", () => {
  assert.match(route, /rpc\("open_client_delivery"/);
  assert.match(route, /Location: decision\.location/);
  assert.doesNotMatch(route, /form\.get\("(url|redirect|next|to)"\)/);
  assert.doesNotMatch(route, /searchParams/);
  assert.doesNotMatch(route, /supabaseAdmin/);
  assert.match(route, /"Cache-Control": "no-store"/);
});

test("client delivery screens hold no direct link to a stored delivery", () => {
  for (const path of [
    "src/components/app/layer1-overview.tsx",
    "src/routes/_authenticated/deliveries.tsx",
    "src/components/app/wedding-overview.tsx",
    "src/routes/_authenticated/wedding-content.tsx",
    "src/components/app/wedding-theme.ts",
    "src/hooks/use-client-deliveries.ts",
    "src/components/deliveries/delivery-open-button.tsx",
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /from\("client_deliveries"\)/, path);
    assert.doesNotMatch(source, /(delivery|latest|featured|\bd|del)\.url\b/, path);
  }
  assert.match(read("src/hooks/use-client-deliveries.ts"), /_as_client: asClient/);
  assert.match(read("src/hooks/use-client-deliveries.ts"), /refetchInterval/);
});

test("Frame.io delivery media applies the payment hold for clients and View as Client", () => {
  const check = frameioRoute.indexOf('"frameio_delivery_access_unlocked"');
  assert.ok(check > 0);
  assert.ok(check < frameioRoute.indexOf('if (body.action === "status")'));
  assert.match(frameioRoute, /auth\.manageable !== true \|\| body\.asClient === true/);
  const locked = frameioRoute.slice(check, frameioRoute.indexOf('if (body.action === "status")'));
  assert.match(locked, /connected: false,\s+locked: true,\s+label: source\.label,\s+files: \[\],/);
  assert.doesNotMatch(locked, /share_url|listFrameioShareFiles|viewUrl/);
});

const lockedCard = read("src/components/deliveries/locked-delivery-card.tsx");
const holdRule = read("supabase/migrations/20261222023755_enforce_client_delivery_payment_access.sql");
const settlement = read("supabase/migrations/20261102233529_reconcile_waveos_production_baseline.sql");

test("the locked preview card shows only safe details and sends the client to the invoice area", () => {
  assert.match(lockedCard, /DELIVERY_PAY_TO_OPEN_COPY/);
  assert.match(lockedCard, /to="\/home"\s+hash=\{invoiceHash\}/);
  assert.match(lockedCard, /View invoice &amp; pay/);
  // Generic drawn cover: nothing is fetched from a provider while locked.
  assert.doesNotMatch(lockedCard, /<img|<video|https?:\/\/|thumbnail|href=/);
  assert.match(lockedCard, /canViewClientFinancials/);
});

test("every delivery entry point renders the locked preview instead of hiding the delivery", () => {
  const overview = read("src/components/app/layer1-overview.tsx");
  const library = read("src/routes/_authenticated/deliveries.tsx");
  assert.match(overview, /if \(delivery\.locked\)\s+return \(\s+<LockedDeliveryCard/);
  assert.match(overview, /frameioQ\.data\?\.locked && \([\s\S]*?<LockedDeliveryCard/);
  assert.match(library, /frameioLocked \? \([\s\S]*?<LockedDeliveryCard/);
  for (const path of ["src/components/app/wedding-overview.tsx", "src/routes/_authenticated/wedding-content.tsx"])
    assert.match(read(path), /<DeliveryLockedAction invoiceHash="wedding-invoices"/, path);
});

test("payment alone unlocks: the hold reads live invoice status, the switch is only an override", () => {
  const blocked = holdRule.slice(
    holdRule.indexOf("CREATE FUNCTION public.delivery_payment_blocked"),
    holdRule.indexOf("REVOKE ALL ON FUNCTION public.delivery_payment_blocked"),
  );
  // A hold exists only while an enabled invoice is neither paid nor void, so
  // settling the balance ends it; turning the switch off is the other way out.
  assert.match(blocked, /AND invoice\.delivery_lock_enabled\s+AND invoice\.status NOT IN \('paid', 'void'\)/);
  assert.match(blocked, /STABLE/);
  // Recording the payment that clears the balance marks the invoice paid in
  // the same statement, without touching the delivery lock switch.
  assert.match(settlement, /settled := coalesce\(invoice\.amount_cents, 0\) > 0 AND paid_now >= invoice\.amount_cents;/);
  const update = settlement.slice(settlement.indexOf("settled := coalesce(invoice.amount_cents, 0) > 0"));
  const statement = update.slice(update.indexOf("UPDATE public.client_invoices"), update.indexOf("WHERE id = invoice.id;"));
  assert.match(statement, /status = CASE WHEN settled THEN 'paid'::public\.invoice_status/);
  assert.doesNotMatch(statement, /delivery_lock_enabled/);
  // Neither gated helper nor the open route looks at the switch directly.
  assert.doesNotMatch(migration, /delivery_lock_enabled/);
  assert.doesNotMatch(route, /delivery_lock_enabled/);
});
