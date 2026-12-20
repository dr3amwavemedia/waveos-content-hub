import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as discountHelpers from "../../src/lib/invoice-discount.ts";
import * as paymentSchedule from "../../src/lib/invoice-payment-schedule.ts";
import * as itemHelpers from "../../src/lib/invoice-items.ts";
const { appendInvoiceItem, invoiceItemInput, invoiceItemsFromJson, invoiceItemTotal, invoiceLineTotal, validInvoiceItems } = itemHelpers;

const [production, editing, travel] = invoiceItemsFromJson([
  { title: "Production", description: "Production", quantity: 3.5, unitCents: 37500, unit: "hour" },
  { description: "Editing", quantity: 1, unit_cents: 17500 },
  { description: "Travel", quantity: 1, unitCents: 7500 },
]);

test("reads both stored price formats and totals multiple services with fractional hours", () => {
  assert.equal(production.unit, "hour");
  assert.equal(editing.unitCents, 17500);
  assert.equal(invoiceLineTotal(production), 131250);
  assert.equal(invoiceItemTotal([production, editing, travel]), 156250);
});

test("adding a service carries a single invoice amount into the first editable line", () => {
  const editing = invoiceItemInput({ description: "Editing", quantity: 1, unitCents: 17500 });
  const lines = appendInvoiceItem([], editing, "Production coverage", "1125.00");
  assert.deepEqual(lines[0], {
    title: "Production coverage",
    description: "",
    quantity: "1",
    rate: "1125.00",
  });
  assert.deepEqual(lines[1], editing);
  assert.equal(appendInvoiceItem(lines, editing, "Production coverage", "1125.00").length, 3);
  assert.deepEqual(appendInvoiceItem([], editing, "", ""), [editing]);
});

test("rounds each line to whole cents and rejects unsupported quantities or prices", () => {
  const item = { description: "Service", quantity: 1.25, unitCents: 2 };
  assert.equal(invoiceItemTotal([item, item]), 6);
  assert.equal(validInvoiceItems([{ ...item, quantity: 1.001 }]), false);
  assert.equal(validInvoiceItems([{ ...item, quantity: 0 }]), false);
  assert.equal(validInvoiceItems([{ ...item, unitCents: -1 }]), false);
});

test("the client invoice displays hourly pricing and a client-visible discount", () => {
  const { outputText } = ts.transpileModule(readFileSync("src/lib/invoice-document.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const modules = {
    "@/lib/business-profile": {},
    "@/lib/invoice-discount": discountHelpers,
    "@/lib/invoice-items": itemHelpers,
    "@/lib/invoice-payment-schedule": paymentSchedule,
  };
  const exports = {};
  new Function("exports", "require", outputText)(exports, (name) => modules[name]);
  const subtotal = invoiceItemTotal([production, editing, travel]);
  const discount = discountHelpers.invoiceDiscount({ subtotalCents: subtotal, type: "fixed", value: 100 });
  const html = exports.invoiceDocumentHtml({
    id: "invoice-id",
    number: "DWM-123",
    description: "Event coverage",
    currency: "USD",
    amountCents: discount.totalCents,
    subtotalCents: subtotal,
    discountType: discount.discountType,
    discountValue: discount.discountValue,
    discountName: "Repeat client discount",
    discountMemo: "Thanks for booking again <3",
    amountPaidCents: 0,
    status: "sent",
    issuedAt: "2026-12-20",
    dueAt: null,
    paidAt: null,
    lineItems: [production, editing, travel],
  }, {
    profile: { name: "Test studio", logoUrl: "", location: "", phone: "", website: "https://example.com" },
  });
  for (const text of [
    "3.5 hrs",
    "$375.00/hr",
    "$1,312.50",
    "Editing",
    "Travel",
    "$1,562.50",
    "Repeat client discount",
    "−$100.00",
    "Thanks for booking again &lt;3",
    "$1,462.50",
  ]) {
    assert.ok(html.includes(text), `Expected invoice to show ${text}`);
  }
});
