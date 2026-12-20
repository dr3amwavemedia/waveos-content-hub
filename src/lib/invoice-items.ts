import type { InvoiceLineItem } from "./invoice-document";

export type DraftInvoiceItem = InvoiceLineItem & {
  templateId?: string;
  templateVersion?: number;
};

export type InvoiceItemInput = Pick<DraftInvoiceItem, "templateId" | "templateVersion" | "unit"> & {
  title: string;
  description: string;
  quantity: string;
  rate: string;
};

export function invoiceItemInput(item: DraftInvoiceItem): InvoiceItemInput {
  const { quantity, unitCents, ...details } = item;
  return {
    ...details,
    title: item.title ?? "",
    quantity: String(quantity),
    rate: (unitCents / 100).toFixed(2),
  };
}

export function appendInvoiceItem(
  current: InvoiceItemInput[],
  item: InvoiceItemInput,
  description: string,
  amount: string,
): InvoiceItemInput[] {
  if (current.length || (!description.trim() && !amount.trim())) return [...current, item];
  return [
    { title: description.trim() || "Service", description: "", quantity: "1", rate: amount },
    item,
  ];
}

export function invoiceLineTotal(item: InvoiceLineItem): number {
  return Math.round((Math.round(item.quantity * 100) * item.unitCents) / 100);
}

export function invoiceQuantityLabel(item: InvoiceLineItem): string {
  return item.unit === "hour"
    ? `${item.quantity} ${item.quantity === 1 ? "hr" : "hrs"}`
    : String(item.quantity);
}

export function invoiceItemTotal(items: InvoiceLineItem[]): number {
  return items.reduce((total, item) => total + invoiceLineTotal(item), 0);
}

export function validInvoiceItems(items: InvoiceLineItem[]): boolean {
  return (
    items.every(
      (item) =>
        item.description.trim().length > 0 &&
        Number.isSafeInteger(Math.round(item.quantity * 100)) &&
        Math.round(item.quantity * 100) / 100 === item.quantity &&
        item.quantity > 0 &&
        Number.isSafeInteger(item.unitCents) &&
        item.unitCents >= 0,
    ) && invoiceItemTotal(items) <= 2_147_483_647
  );
}

export function invoiceItemsFromJson(value: unknown): DraftInvoiceItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const item = raw as Record<string, unknown>;
    const description = String(item.description ?? "").trim();
    const title = typeof item.title === "string" ? item.title.trim() : undefined;
    const quantity = Number(item.quantity);
    const unitCents = Number(item.unit_cents ?? item.unitCents);
    const normalized: DraftInvoiceItem = {
      ...(title ? { title } : {}),
      description,
      quantity,
      unitCents,
      ...(item.unit === "hour" ? { unit: "hour" } : {}),
      ...(typeof item.templateId === "string" ? { templateId: item.templateId } : {}),
      ...(typeof item.templateVersion === "number" && Number.isSafeInteger(item.templateVersion)
        ? { templateVersion: item.templateVersion }
        : {}),
    };
    return validInvoiceItems([normalized]) ? [normalized] : [];
  });
}

export function moneyInputToCents(value: string): number | null {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [dollars, decimals = ""] = value.trim().split(".");
  const cents = Number(dollars) * 100 + Number(decimals.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}
