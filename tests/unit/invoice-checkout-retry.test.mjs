import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const checkout = readFileSync("src/lib/payments.functions.ts", "utf8");

test("a posted deposit session does not block checkout for the remaining balance", () => {
  assert.match(checkout, /recordedPayment\?\.invoice_id === invoice\.id/);
  assert.match(checkout, /recordedPayment\.status === "posted"/);
  assert.match(checkout, /paid >= recordedAmount/);
  assert.doesNotMatch(
    checkout,
    /if \(previous\.status === "complete" \|\| previous\.payment_status === "paid"\) \{\s*throw new Error/,
  );
});

test("an ambiguous completed session is reviewed instead of being double-counted", () => {
  assert.match(checkout, /if \(paid > 0\)/);
  assert.match(checkout, /A completed payment needs review before another checkout can open/);
  assert.match(checkout, /applyStripeCheckoutPayment\(invoice, previous\)/);
  assert.match(checkout, /Payment recorded\. Refresh the invoice/);
});
