import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  REVIEW_LINK_DAYS,
  canShareDelivery,
  decideReviewLink,
  defaultShareMessage,
  generateReviewToken,
  hashReviewToken,
  isReviewTokenShape,
  mailtoShareHref,
  reviewLinkExpiry,
  reviewLinkUrl,
  reviewUnavailablePage,
  shareReviewLink,
  smsShareHref,
} from "../../src/lib/delivery-share.ts";

const read = (path) => readFileSync(path, "utf8");
const NOW = Date.parse("2026-12-22T12:00:00Z");
const PROVIDER_URL = "https://f.io/AbCdEf12";

async function scenario({ link = {}, target = {}, missingLink = false, missingTarget = false } = {}) {
  const token = generateReviewToken();
  const hash = await hashReviewToken(token);
  const row = {
    id: "link-1",
    workspace_id: "ws-1",
    delivery_id: "del-1",
    expires_at: reviewLinkExpiry(NOW),
    revoked_at: null,
    ...link,
  };
  const live = {
    dataSource: "client_data",
    businessName: "Legacy Title Company",
    title: "Seasonal Photos",
    url: PROVIDER_URL,
    blocked: false,
    ...target,
  };
  const seen = [];
  const deps = {
    findByHash: async (value) => {
      seen.push(value);
      return !missingLink && value === hash ? row : null;
    },
    loadTarget: async () => (missingTarget ? null : live),
  };
  return { token, hash, deps, seen, live };
}

test("tokens are strong, URL-safe and stored only as a hash", async () => {
  const tokens = new Set(Array.from({ length: 200 }, generateReviewToken));
  assert.equal(tokens.size, 200);
  for (const token of tokens) assert.ok(isReviewTokenShape(token));
  const [token] = tokens;
  const hash = await hashReviewToken(token);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(hash, token);
  assert.ok(!hash.includes(token));
  assert.equal(await hashReviewToken(token), hash);

  const { deps, seen } = await scenario();
  await decideReviewLink(token, deps, NOW);
  assert.deepEqual(seen, [hash]); // the lookup only ever sees the hash

  const fn = read("src/lib/delivery-share.functions.ts");
  assert.match(fn, /token_hash: await hashReviewToken\(token\)/);
  assert.doesNotMatch(fn, /insert\(\{[^}]*\btoken,/s);
  const sql = read("drizzle/migrations/0032_delivery_review_links.sql");
  assert.match(sql, /token_hash text NOT NULL UNIQUE/);
  assert.doesNotMatch(sql, /^\s*token text/m);
  // Staff can list links but the hash column is not readable by signed-in users.
  const grant = sql.match(/GRANT SELECT \(([^)]*)\)/s)[1];
  assert.doesNotMatch(grant, /token_hash/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /is_dream_wave_staff/);
  assert.doesNotMatch(sql, /DROP|ALTER POLICY|client_deliveries\s+(DISABLE|FORCE)/i);
});

test("links expire after 30 days by default", () => {
  assert.equal(REVIEW_LINK_DAYS, 30);
  assert.equal(reviewLinkExpiry(NOW), "2027-01-21T12:00:00.000Z");
});

test("guest link opens after payment, only to the stored allowlisted address", async () => {
  const { token, deps } = await scenario();
  const decision = await decideReviewLink(token, deps, NOW);
  assert.equal(decision.outcome, "ok");
  assert.equal(decision.location, PROVIDER_URL);
  assert.equal(decision.title, "Seasonal Photos");
});

test("expired, revoked, re-locked, invalid and unsafe links are all denied", async () => {
  const cases = [
    ["revoked", { link: { revoked_at: "2026-12-21T00:00:00Z" } }],
    ["expired", { link: { expires_at: "2026-12-22T11:59:59Z" } }],
    ["expired", { link: { expires_at: "not a date" } }],
    ["locked", { target: { blocked: true } }],
    ["invalid_target", { missingTarget: true }],
    ["invalid_target", { target: { dataSource: "os_data" } }],
    ["unsafe", { target: { url: "https://evil.example/x" } }],
    ["unsafe", { target: { url: "http://f.io/x" } }],
    ["unsafe", { target: { url: null } }],
    ["not_found", { missingLink: true }],
  ];
  for (const [reason, setup] of cases) {
    const { token, deps } = await scenario(setup);
    assert.deepEqual(await decideReviewLink(token, deps, NOW), { outcome: "unavailable", reason });
  }
  const { deps, seen } = await scenario();
  for (const bad of ["", "short", "a".repeat(44), "../../etc/passwd", null, 42]) {
    assert.deepEqual(await decideReviewLink(bad, deps, NOW), {
      outcome: "unavailable",
      reason: "invalid",
    });
  }
  assert.equal(seen.length, 0);
});

test("a link that worked stops as soon as the delivery is locked again, and returns after payment", async () => {
  const { token, deps, live } = await scenario();
  assert.equal((await decideReviewLink(token, deps, NOW)).outcome, "ok");
  live.blocked = true;
  assert.deepEqual(await decideReviewLink(token, deps, NOW), {
    outcome: "unavailable",
    reason: "locked",
  });
  live.blocked = false; // invoice paid in full: no switch involved
  assert.equal((await decideReviewLink(token, deps, NOW)).outcome, "ok");
});

test("share is offered only for open deliveries in Dream Wave client workspaces", () => {
  assert.equal(canShareDelivery({ dataSource: "client_data", locked: false, canOpen: true }), true);
  assert.equal(canShareDelivery({ dataSource: "client_data", locked: true, canOpen: true }), false);
  assert.equal(canShareDelivery({ dataSource: "client_data", locked: false, canOpen: false }), false);
  assert.equal(canShareDelivery({ dataSource: "os_data", locked: false, canOpen: true }), false);
  assert.equal(canShareDelivery({ dataSource: undefined, locked: false, canOpen: true }), false);
});

test("the server refuses to create a link while locked or outside a client workspace", () => {
  const fn = read("src/lib/delivery-share.functions.ts");
  const create = fn.slice(fn.indexOf("createDeliveryReviewLink"), fn.indexOf("revokeDeliveryReviewLink"));
  assert.match(create, /requireSupabaseAuth/);
  assert.match(create, /is_workspace_member/);
  assert.match(create, /dataSource !== "client_data"/);
  assert.match(create, /target\.blocked/);
  assert.ok(create.indexOf("target.blocked") < create.indexOf("generateReviewToken()"));
  // The provider address is never returned to the browser.
  const returned = create.slice(create.lastIndexOf("return {"));
  assert.doesNotMatch(returned, /url/i);
  const revoke = fn.slice(fn.indexOf("revokeDeliveryReviewLink"), fn.indexOf("getDeliveryReview ="));
  assert.match(revoke, /is_dream_wave_staff/);
  assert.ok(revoke.indexOf("staff.data !== true") < revoke.indexOf("supabaseAdmin"));
  const preview = fn.slice(fn.indexOf("getDeliveryReview ="));
  assert.doesNotMatch(preview, /location/);
});

test("the message is editable text with delivery and business name and no invoice details", () => {
  const message = defaultShareMessage({ title: "Seasonal Photos", businessName: "Legacy Title Company" });
  assert.match(message, /Seasonal Photos/);
  assert.match(message, /Legacy Title Company/);
  assert.doesNotMatch(message, /invoice|balance|paid|payment|\$/i);
  assert.doesNotMatch(defaultShareMessage({ title: "Reel", businessName: null }), /from/);
});

test("the shared link is a WaveOS review address, never the provider's", async () => {
  const token = generateReviewToken();
  const url = reviewLinkUrl("https://waveos.dreamwavemedia.co/", token);
  assert.equal(url, `https://waveos.dreamwavemedia.co/review/${token}`);
  assert.doesNotMatch(mailtoShareHref("Subject", "Hello", url), /f\.io|frame\.io/);
  assert.match(mailtoShareHref("A & B", "Hello", url), /^mailto:\?subject=A%20%26%20B&body=Hello/);
  assert.match(smsShareHref("Hello", url), /^sms:\?&body=Hello%0A%0Ahttps/);
  const page = reviewUnavailablePage();
  assert.doesNotMatch(page, /f\.io|frame\.io|invoice|locked|revoked/i);
  assert.match(page, /noindex/);
});

test("native share sheet is preferred, with Copy link as the fallback", async () => {
  const input = { title: "Seasonal Photos", message: "Take a look", url: "https://waveos.test/review/x" };
  const shared = [];
  const copied = [];
  const writeText = async (text) => void copied.push(text);

  assert.equal(await shareReviewLink({ share: async (data) => void shared.push(data), writeText }, input), "shared");
  assert.deepEqual(shared, [{ title: "Seasonal Photos", text: "Take a look", url: input.url }]);
  assert.equal(copied.length, 0);

  assert.equal(await shareReviewLink({ writeText }, input), "copied");
  assert.deepEqual(copied, [`Take a look\n\n${input.url}`]);

  const abort = Object.assign(new Error("dismissed"), { name: "AbortError" });
  assert.equal(await shareReviewLink({ share: async () => { throw abort; }, writeText }, input), "cancelled");
  assert.equal(copied.length, 1);

  assert.equal(await shareReviewLink({ share: async () => { throw new Error("blocked"); }, writeText }, input), "copied");
  assert.equal(await shareReviewLink({}, input), "unavailable");
  assert.equal(await shareReviewLink({ writeText: async () => { throw new Error("denied"); } }, input), "unavailable");
});

test("the guest page never follows the provider link on load and re-checks on every open", () => {
  const route = read("src/routes/review.$token.tsx");
  assert.match(route, /POST: async/);
  assert.doesNotMatch(route, /GET: async/);
  assert.match(route, /resolveReviewLink\(params\.token\)/);
  assert.match(route, /"Referrer-Policy": "no-referrer"/);
  assert.match(route, /method="post"/);
  const server = read("src/lib/delivery-share.server.ts");
  assert.match(server, /"delivery_payment_blocked"/);
  assert.match(server, /blocked: error \? true : blocked !== false/);
  assert.match(server, /delivery\.workspace_id !== link\.workspace_id/);
});

test("every unlocked delivery entry point offers Share and locked ones do not", () => {
  const button = read("src/components/deliveries/share-delivery-button.tsx");
  assert.match(button, /canShareDelivery\(/);
  assert.match(button, /navigator\.share/);
  assert.match(button, /Copy link/);
  assert.doesNotMatch(button, /\.url\b(?!\))/); // no provider link field is read
  for (const file of [
    "src/components/app/layer1-overview.tsx",
    "src/components/app/wedding-overview.tsx",
    "src/routes/_authenticated/wedding-content.tsx",
    "src/routes/_authenticated/deliveries.tsx",
  ]) {
    const source = read(file);
    assert.match(source, /<ShareDeliveryButton/, file);
  }
  // The locked card carries no share or open control.
  const locked = read("src/components/deliveries/locked-delivery-card.tsx");
  assert.doesNotMatch(locked, /ShareDeliveryButton|DeliveryOpenButton|<img|<video/);
  // Staff can revoke from the client's Deliveries tab.
  assert.match(read("src/routes/_authenticated/clients.tsx"), /<ReviewLinksPanel/);
  assert.match(read("src/components/deliveries/review-links-panel.tsx"), /revokeDeliveryReviewLink/);
});

test("a link cannot reach a delivery in another workspace or outside a DWM client workspace", async () => {
  // The live lookup returns nothing when the delivery's workspace differs from the link's.
  const moved = await scenario({ missingTarget: true });
  assert.deepEqual(await decideReviewLink(moved.token, moved.deps, NOW), {
    outcome: "unavailable",
    reason: "invalid_target",
  });
  const server = read("src/lib/delivery-share.server.ts");
  assert.match(server, /if \(!delivery \|\| delivery\.workspace_id !== link\.workspace_id\) return null;/);
  // A token for one link never resolves another link's row.
  const a = await scenario();
  const b = await scenario();
  assert.deepEqual(await decideReviewLink(a.token, b.deps, NOW), {
    outcome: "unavailable",
    reason: "not_found",
  });
  // No log line or guest response carries the destination.
  for (const file of ["src/lib/delivery-share.server.ts", "src/lib/delivery-share.functions.ts", "src/routes/review.$token.tsx"]) {
    for (const line of read(file).split("\n").filter((l) => /console\./.test(l)))
      assert.doesNotMatch(line, /url|location|token\b/i, file);
  }
});
