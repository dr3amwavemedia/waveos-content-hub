import { createFileRoute, redirect, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ReceiptText, Plus, FileText, Clock3, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LockedPreview } from "@/components/app/feature-gate";
import { useCurrentUser } from "@/hooks/use-waveos";
import { useWorkspace } from "@/components/app/workspace-context";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import {
  parseBloomFile,
  matchInvoice,
  invoiceUpdate,
  type BloomRecord,
  type InvoiceCandidate,
  type ParsedBloomFile,
} from "@/lib/bloom-import";

type Entry = Database["public"]["Tables"]["payment_ledger"]["Row"];
type ImportRow = Database["public"]["Tables"]["payment_ledger"]["Insert"];
type SalesInvoice = Pick<
  Database["public"]["Tables"]["client_invoices"]["Row"],
  | "id"
  | "amount_cents"
  | "amount_paid_cents"
  | "currency"
  | "status"
  | "issued_at"
  | "due_at"
  | "billing_month"
  | "workspace_id"
  | "number"
  | "description"
  | "paid_at"
>;
type WorkspaceName = Pick<
  Database["public"]["Tables"]["workspaces"]["Row"],
  "id" | "name" | "client_name" | "business_name" | "data_source"
>;
type SubscriptionInvoice = Pick<
  Database["public"]["Tables"]["workspace_social_subscription_invoices"]["Row"],
  "id" | "workspace_id" | "invoice_number" | "amount_paid_cents" | "currency" | "stripe_created_at" | "status"
>;
type PlanRow = {
  record: BloomRecord;
  invoice: InvoiceCandidate | null;
  reason: string;
  duplicate: boolean;
};
const ZONE = "America/New_York";
type Period = "all" | "day" | "week" | "month" | "quarter" | "year";
const OPEN_INVOICE_STATUSES = new Set(["sent", "overdue", "deposit", "unpaid"]);
const REASONS: Record<string, string> = {
  number: "Matched by invoice number",
  email_amount: "Matched by client e-mail",
  name_amount: "Matched by client name and amount",
  ambiguous: "Several invoices match — needs review",
  none: "No matching invoice — needs review",
};

export const Route = createFileRoute("/_authenticated/payments")({
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
  },
  component: PaymentsRoute,
  head: () => ({ meta: [{ title: "Payments — WaveOS" }, { name: "description", content: "Review invoice progress and payment activity in WaveOS." }, { property: "og:title", content: "Payments — WaveOS" }, { property: "og:description", content: "Review invoice progress and payment activity." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
});

function PaymentsRoute() {
  const { data: user, isLoading } = useCurrentUser();
  const { activeWorkspace } = useWorkspace();

  if (isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
        Loading payments…
      </div>
    );
  }

  if (!user?.isDreamWaveOwner) {
    const isWaveOsAccount = activeWorkspace?.data_source === "os_data";
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <LockedPreview
          title={isWaveOsAccount ? "Payments is a Dream Wave business tool" : "Payments access is restricted"}
          description={
            isWaveOsAccount
              ? "Your WaveOS subscription billing and plan options live in Settings. The Payments dashboard is reserved for Dream Wave Media business administration."
              : "The Payments dashboard contains Dream Wave Media business records and is available only to authorized owners."
          }
          ctaLabel={isWaveOsAccount ? "View billing & plans" : "Back to account settings"}
          ctaTo="/settings"
        />
        <div className="text-center">
          <Link
            to="/home"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-surface/60 px-4 text-sm text-foreground hover:bg-elevated"
          >
            Back to overview
          </Link>
        </div>
      </div>
    );
  }

  return <PaymentsPage />;
}

function dateKey(value: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}
function money(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}
function compactMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(cents / 100);
}
function periodStart(period: Period): string {
  if (period === "all") return "0000-01-01";
  const today = new Date();
  const local = dateKey(today.toISOString());
  const start = new Date(`${local}T12:00:00Z`);
  if (period === "week") start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  if (period === "month") start.setUTCDate(1);
  if (period === "quarter") {
    const day = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - 3);
    const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(day, lastDay));
  }
  if (period === "year") {
    start.setUTCMonth(0);
    start.setUTCDate(1);
  }
  return dateKey(start.toISOString());
}
function periodEnd(period: Period): string {
  const today = dateKey(new Date().toISOString());
  if (period === "all") return "9999-12-31";
  if (period === "year") return `${today.slice(0, 4)}-12-31`;
  if (period === "month") return `${today.slice(0, 7)}-31`;
  return today;
}
function PaymentsPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [salesInvoices, setSalesInvoices] = useState<SalesInvoice[]>([]);
  const [workspaceNames, setWorkspaceNames] = useState<WorkspaceName[]>([]);
  const [subscriptionInvoices, setSubscriptionInvoices] = useState<SubscriptionInvoice[]>([]);
  const [refreshError, setRefreshError] = useState(false);
  const [refreshedAt, setRefreshedAt] = useState<string>();
  const refreshVersion = useRef(0);
  const [loading, setLoading] = useState(true);
  const [truncated, setTruncated] = useState(false);
  const [period, setPeriod] = useState<Period>("quarter");
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<ParsedBloomFile | null>(null);
  const [plan, setPlan] = useState<PlanRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [mobileView, setMobileView] = useState<"draft" | "outstanding" | "paid" | null>(null);

  async function reload() {
    const version = ++refreshVersion.current;
    setLoading(true);
    setRefreshError(false);
    const all: Entry[] = [];
    const allInvoices: SalesInvoice[] = [];
    const allSubscriptions: SubscriptionInvoice[] = [];
    const workspaces: WorkspaceName[] = [];
    function failed() {
      if (version !== refreshVersion.current) return;
      setRefreshError(true);
      setLoading(false);
    }
    for (let offset = 0; offset < 20000; offset += 1000) {
      const { data, error } = await supabase
        .from("workspaces")
        .select("id,name,client_name,business_name,data_source")
        .order("id")
        .range(offset, offset + 999);
      if (error) return failed();
      workspaces.push(...data);
      if (data.length < 1000) break;
    }
    for (let offset = 0; offset < 20000; offset += 1000) {
      const { data, error } = await supabase
        .from("payment_ledger")
        .select("*")
        .order("occurred_at", { ascending: false })
        .range(offset, offset + 999);
      if (error) return failed();
      all.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    for (let offset = 0; offset < 20000; offset += 1000) {
      const { data, error } = await supabase
        .from("client_invoices")
        .select("id,workspace_id,number,description,amount_cents,amount_paid_cents,currency,status,issued_at,due_at,billing_month,paid_at")
        .order("issued_at", { ascending: false })
        .range(offset, offset + 999);
      if (error) return failed();
      allInvoices.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    for (let offset = 0; offset < 20000; offset += 1000) {
      const { data, error } = await supabase
        .from("workspace_social_subscription_invoices")
        .select("id,workspace_id,invoice_number,amount_paid_cents,currency,stripe_created_at,status")
        .order("stripe_created_at", { ascending: false, nullsFirst: false })
        .order("id")
        .range(offset, offset + 999);
      if (error) return failed();
      allSubscriptions.push(...data);
      if (data.length < 1000) break;
    }
    if (version !== refreshVersion.current) return;
    setTruncated([all, allInvoices, allSubscriptions, workspaces].some((rows) => rows.length >= 20000));
    setWorkspaceNames(workspaces);
    setEntries(all);
    const sourceById = new Map(workspaces.map((workspace) => [workspace.id, workspace.data_source]));
    setSalesInvoices(allInvoices.filter((invoice) => sourceById.get(invoice.workspace_id) === "client_data"));
    setSubscriptionInvoices(allSubscriptions.filter((invoice) => sourceById.get(invoice.workspace_id) === "os_data"));
    setRefreshedAt(new Date().toISOString());
    setLoading(false);
  }
  useEffect(() => {
    void reload();
    const channel = supabase
      .channel("payments-recent-invoices")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "client_invoices" },
        () => void reload(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "payment_ledger" },
        () => void reload(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "workspace_social_subscription_invoices" },
        () => void reload(),
      )
      .subscribe();
    return () => {
      refreshVersion.current++;
      void supabase.removeChannel(channel);
    };
  }, []);

  const invoiceById = new Map(salesInvoices.map((invoice) => [invoice.id, invoice]));
  const clientWorkspaceIds = new Set(
    workspaceNames.filter((workspace) => workspace.data_source === "client_data").map((workspace) => workspace.id),
  );
  const isClientEntry = (entry: Entry) =>
    entry.workspace_id ? clientWorkspaceIds.has(entry.workspace_id) : Boolean(entry.invoice_id && invoiceById.has(entry.invoice_id));
  const posted = entries.filter((entry) => entry.status === "posted" && entry.currency === "USD" && isClientEntry(entry));
  const start = periodStart(period);
  const end = periodEnd(period);
  const today = dateKey(new Date().toISOString());
  const selected = posted.filter((entry) => {
    const day = dateKey(entry.occurred_at);
    return day >= start && day <= today;
  });
  const collected = selected
    .filter((entry) => entry.kind === "payment")
    .reduce((sum, entry) => sum + entry.amount_cents, 0);
  const refunded = selected
    .filter((entry) => entry.kind === "refund")
    .reduce((sum, entry) => sum + entry.amount_cents, 0);
  const bloomImported = selected
    .filter((entry) => entry.source === "bloom_csv" && entry.kind === "payment")
    .reduce((sum, entry) => sum + entry.amount_cents, 0);
  const issuedSales = salesInvoices
    .filter((invoice) => {
      if (invoice.currency !== "USD" || invoice.status === "draft" || invoice.status === "void")
        return false;
      const day = dateKey(invoice.issued_at);
      return day >= start && day <= today;
    })
    .reduce((sum, invoice) => sum + (invoice.amount_cents ?? 0), 0);
  const netSales = Math.max(0, issuedSales - refunded);
  const expectedInvoices = salesInvoices.filter((invoice) => {
    if (invoice.currency !== "USD" || !OPEN_INVOICE_STATUSES.has(invoice.status)) return false;
    const expectedDate = invoice.due_at ?? invoice.billing_month ?? invoice.issued_at;
    const day = dateKey(expectedDate);
    return day >= start && day <= end;
  });
  const expectedIncoming = expectedInvoices.reduce(
    (sum, invoice) =>
      sum + Math.max(0, (invoice.amount_cents ?? 0) - (invoice.amount_paid_cents ?? 0)),
    0,
  );
  const netCashWithExpected = collected - refunded + expectedIncoming;
  const pending = entries.filter((entry) => entry.status === "unmatched");
  const workspaceNameById = new Map(
    workspaceNames.map((workspace) => [
      workspace.id,
      workspace.client_name || workspace.business_name || workspace.name,
    ]),
  );
  const subscriptionsInPeriod = subscriptionInvoices.filter((invoice) =>
    invoice.stripe_created_at && invoice.status === "paid" && invoice.amount_paid_cents > 0 &&
    dateKey(invoice.stripe_created_at) >= start && dateKey(invoice.stripe_created_at) <= today,
  );
  const subscriptionUsd = subscriptionsInPeriod
    .filter((invoice) => invoice.currency.toUpperCase() === "USD")
    .reduce((total, invoice) => total + invoice.amount_paid_cents, 0);
  /** Recorded Dream Wave payments and refunds for the selected period. */
  const recentTransactions = entries
    .filter(
      (entry) =>
        entry.status === "posted" && (entry.kind === "payment" || entry.kind === "refund") &&
        isClientEntry(entry) && dateKey(entry.occurred_at) >= start && dateKey(entry.occurred_at) <= today,
    )
    .sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())
    .slice(0, 15);

  const chartData = useMemo(() => {
    const grouped = new Map<string, { collected: number; refunds: number; expected: number }>();
    selected.forEach((entry) => {
      if (entry.kind !== "payment" && entry.kind !== "refund") return;
      const day = dateKey(entry.occurred_at);
      const key =
        period === "year" || period === "all" || period === "quarter"
          ? day.slice(0, 7)
          : period === "month"
            ? day.slice(5)
            : day;
      const current = grouped.get(key) ?? { collected: 0, refunds: 0, expected: 0 };
      if (entry.kind === "refund") current.refunds += entry.amount_cents;
      else current.collected += entry.amount_cents;
      grouped.set(key, current);
    });
    expectedInvoices.forEach((invoice) => {
      const expectedDate = invoice.due_at ?? invoice.billing_month ?? invoice.issued_at;
      const day = dateKey(expectedDate);
      const key =
        period === "year" || period === "all" || period === "quarter"
          ? day.slice(0, 7)
          : period === "month"
            ? day.slice(5)
            : day;
      const current = grouped.get(key) ?? { collected: 0, refunds: 0, expected: 0 };
      current.expected += Math.max(
        0,
        (invoice.amount_cents ?? 0) - (invoice.amount_paid_cents ?? 0),
      );
      grouped.set(key, current);
    });
    let rows = [...grouped].sort(([a], [b]) => a.localeCompare(b));
    if ((period === "year" || period === "all") && rows.length) {
      const firstKey = period === "year" ? `${today.slice(0, 4)}-01` : rows[0][0];
      const lastKey =
        period === "year"
          ? end.slice(0, 7)
          : rows[rows.length - 1][0] > today.slice(0, 7)
            ? rows[rows.length - 1][0]
            : today.slice(0, 7);
      const cursor = new Date(`${firstKey}-01T12:00:00Z`);
      const last = new Date(`${lastKey}-01T12:00:00Z`);
      const continuous: Array<[string, { collected: number; refunds: number; expected: number }]> =
        [];
      while (cursor <= last) {
        const key = cursor.toISOString().slice(0, 7);
        continuous.push([key, grouped.get(key) ?? { collected: 0, refunds: 0, expected: 0 }]);
        cursor.setUTCMonth(cursor.getUTCMonth() + 1);
      }
      rows = continuous;
    }
    return rows.slice(-31).map(([key, values]) => ({
      label:
        period === "year" || period === "all" || period === "quarter"
          ? new Intl.DateTimeFormat("en-US", {
              month: "short",
              year: period === "all" ? "2-digit" : undefined,
            }).format(new Date(`${key}-01T12:00:00Z`))
          : key,
      ...values,
    }));
  }, [selected, expectedInvoices, period]);

  async function pickFile(file?: File) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv") || file.size > 5_000_000) {
      toast.error("Choose a CSV file under 5 MB.");
      return;
    }
    setPlan(null);
    try {
      const result = parseBloomFile(await file.text());
      setParsed(result);
      setFileName(file.name);
      await runScan(result);
    } catch (error) {
      setParsed(null);
      toast.error(error instanceof Error ? error.message : "Could not read this CSV.");
    }
  }

  /** Read every row, find its invoice, and show what the import will change. */
  async function runScan(source: ParsedBloomFile) {
    setBusy(true);
    try {
      const [invoiceResult, workspaceResult, crmResult, ledgerResult] = await Promise.all([
        supabase
          .from("client_invoices")
          .select("id,workspace_id,number,amount_cents,amount_paid_cents,currency,status"),
        supabase.from("workspaces").select("id,name,client_name,business_name"),
        supabase.from("crm_accounts").select("linked_workspace_id,email,business_name"),
        supabase.from("payment_ledger").select("external_id").eq("source", "bloom_csv"),
      ]);
      const failure = invoiceResult.error ?? workspaceResult.error ?? ledgerResult.error;
      if (failure) throw failure;

      const names = new Map(
        (workspaceResult.data ?? []).map((workspace) => [
          workspace.id,
          workspace.client_name || workspace.business_name || workspace.name,
        ]),
      );
      const emails = new Map<string, string>();
      (crmResult.data ?? []).forEach((account) => {
        if (account.linked_workspace_id && account.email)
          emails.set(account.linked_workspace_id, account.email.toLowerCase());
      });
      const candidates: InvoiceCandidate[] = (invoiceResult.data ?? []).map((invoice) => ({
        ...invoice,
        amount_cents: invoice.amount_cents ?? 0,
        clientName: names.get(invoice.workspace_id) ?? null,
        clientEmail: emails.get(invoice.workspace_id) ?? null,
      }));
      const imported = new Set((ledgerResult.data ?? []).map((row) => row.external_id));

      setPlan(
        source.records.map((record) => {
          const match = matchInvoice(record, candidates);
          return {
            record,
            invoice: match.invoice,
            reason: match.reason,
            duplicate: imported.has(`bloom:${record.sourceId}`),
          };
        }),
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not scan this CSV.");
    } finally {
      setBusy(false);
    }
  }

  /** Save the scanned rows and roll matched payments onto their invoices. */
  async function applyScan() {
    if (!plan) return;
    setBusy(true);
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      toast.error("Session expired.");
      setBusy(false);
      return;
    }
    const batch = crypto.randomUUID();
    const fresh = plan.filter((row) => !row.duplicate);
    const rows: ImportRow[] = fresh.map((row) => ({
      source: "bloom_csv",
      external_id: `bloom:${row.record.sourceId}`,
      kind: row.record.kind,
      amount_cents: row.record.amountCents,
      currency: row.record.currency,
      occurred_at: row.record.occurredAt,
      description: row.record.description || null,
      invoice_id: row.invoice?.id ?? null,
      workspace_id: row.invoice?.workspace_id ?? null,
      import_batch_id: batch,
      created_by: auth.user.id,
      // Refunds and unmatched money always wait for the owner.
      status:
        row.record.kind === "refund" || (!row.invoice && row.record.kind === "payment")
          ? "unmatched"
          : "posted",
    }));

    for (let index = 0; index < rows.length; index += 100) {
      const { error } = await supabase
        .from("payment_ledger")
        .insert(rows.slice(index, index + 100));
      if (error) {
        toast.error(`Import stopped after ${index} rows: ${error.message}`);
        setBusy(false);
        await reload();
        return;
      }
    }

    // Roll every matched payment in this file onto its invoice, once per invoice.
    const totals = new Map<string, { invoice: InvoiceCandidate; cents: number; at: string }>();
    fresh.forEach((row) => {
      if (row.record.kind !== "payment" || !row.invoice) return;
      const current = totals.get(row.invoice.id);
      totals.set(row.invoice.id, {
        invoice: row.invoice,
        cents: (current?.cents ?? 0) + row.record.amountCents,
        at: !current || row.record.occurredAt > current.at ? row.record.occurredAt : current.at,
      });
    });
    let updated = 0;
    for (const { invoice, cents, at } of totals.values()) {
      const patch = invoiceUpdate(invoice, cents, at);
      if (!patch) continue;
      const { error } = await supabase
        .from("client_invoices")
        .update(patch)
        .eq("id", invoice.id)
        .eq("amount_paid_cents", invoice.amount_paid_cents ?? 0);
      if (error) toast.error(`Invoice ${invoice.number ?? invoice.id}: ${error.message}`);
      else updated += 1;
    }

    toast.success(
      `Imported ${rows.length} rows, skipped ${plan.length - rows.length} already-imported rows, updated ${updated} invoices.`,
    );
    setPlan(null);
    setParsed(null);
    setFileName("");
    setBusy(false);
    await reload();
  }

  async function postRow(entry: Entry) {
    const { error } = await supabase
      .from("payment_ledger")
      .update({ status: "posted" })
      .eq("id", entry.id)
      .eq("status", "unmatched");
    if (error) toast.error(error.message);
    else {
      toast.success("Posted to payment overview.");
      await reload();
    }
  }

  return (
    <div className="w-full min-w-0 space-y-6 pb-12 sm:space-y-8">
        <header className="max-w-3xl">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Payments</h1>
          <p className="mt-2 hidden text-sm text-muted-foreground sm:block sm:text-base">
            Booked sales, money received, refunds, Bloom imports, and invoice progress. USD totals
            use Sarasota dates.
          </p>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <p role="status">
            {refreshError ? "Refresh failed. " : ""}
            {refreshedAt ? `Last refreshed ${new Date(refreshedAt).toLocaleString()}` : loading ? "Loading payment records…" : "Payment records are unavailable."}
          </p>
          <Button variant="outline" disabled={loading} onClick={() => void reload()}>Refresh records</Button>
        </div>
        <section className="space-y-4 sm:hidden">
          <div className="grid grid-cols-2 gap-3">
            <Button asChild className="min-h-14 flex-row gap-2 rounded-xl"><Link to="/clients"><Plus />Create Invoice</Link></Button>
            {[{key:"draft",label:"View Drafts",icon:FileText},{key:"outstanding",label:"Outstanding",icon:Clock3},{key:"paid",label:"Paid",icon:CheckCircle2}].map(({key,label,icon:Icon}) => <Button key={key} variant="outline" aria-pressed={mobileView === key} className={`min-h-14 flex-row gap-2 rounded-xl ${mobileView === key ? "border-primary bg-primary/10 text-primary" : ""}`} onClick={() => setMobileView((current) => current === key ? null : key as "draft" | "outstanding" | "paid")}><Icon />{label}</Button>)}
          </div>
          {mobileView && <div className="space-y-2">
            {salesInvoices.filter((invoice) => mobileView === "outstanding" ? OPEN_INVOICE_STATUSES.has(invoice.status) : invoice.status === mobileView).map((invoice) => <Link key={invoice.id} to="/clients" search={{ client: invoice.workspace_id, invoice: invoice.id }} className="flex min-h-16 items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3"><span className="min-w-0"><span className="block truncate text-sm font-semibold">{invoice.number || "Invoice"}</span><span className="block truncate text-xs text-muted-foreground">{invoice.description || invoice.status}</span></span><span className="shrink-0 text-sm text-primary">{invoice.currency} {((invoice.amount_cents ?? 0) / 100).toFixed(2)}</span></Link>)}
            {!loading && !salesInvoices.some((invoice) => mobileView === "outstanding" ? OPEN_INVOICE_STATUSES.has(invoice.status) : invoice.status === mobileView) && <p className="text-sm text-muted-foreground">No invoices in this view.</p>}
          </div>}
        </section>
        {truncated && (
          <p className="rounded-xl border border-amber-500/40 p-4 text-sm">
            More than 20,000 ledger rows exist. Totals on this screen are incomplete; export or
            aggregate the full ledger before using them for reporting.
          </p>
        )}
        <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-card via-card to-primary/5 shadow-[0_24px_80px_-48px_rgba(14,165,233,0.65)] sm:rounded-3xl">
          <div className="flex flex-col gap-5 border-b border-border/70 p-4 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="text-sm font-medium text-primary">Financial overview</p>
              <h2 className="mt-1 text-xl font-semibold">Dream Wave client payments</h2>
            </div>
            <div className="grid w-full grid-cols-3 gap-1 rounded-xl border border-border bg-background/70 p-1 sm:flex sm:w-fit sm:flex-wrap">
              {(["quarter", "year", "all", "month", "week", "day"] as const).map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={period === name}
                  onClick={() => setPeriod(name)}
                  className={`min-h-11 rounded-lg px-3 py-2 text-sm font-medium capitalize transition sm:px-4 ${period === name ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                >
                  {name === "all" ? "All time" : name === "quarter" ? "Last 3 months" : name}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-px bg-border/70 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {[
              ["Cash collected", money(collected), "Posted payments", "text-emerald-400"],
              ["Outstanding", money(expectedIncoming), "Open invoice balance", "text-warning"],
              ["Refunds", money(refunded), "Money returned", "text-rose-400"],
              [
                "Net cash + expected",
                money(netCashWithExpected),
                `Includes ${money(expectedIncoming)} still expected`,
                "text-violet-300",
              ],
              ["Net sales", money(netSales), "Issued invoices less refunds", "text-sky-400"],
            ].map(([label, value, detail, color]) => (
              <div key={label} className="min-w-0 bg-card/95 p-4 sm:p-5">
                <p className="text-sm text-muted-foreground">{label}</p>
                <p
                  className={`mt-2 break-words text-xl font-semibold tracking-tight sm:text-2xl ${color}`}
                >
                  {!refreshedAt ? (loading ? "Loading…" : "Unavailable") : value}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
              </div>
            ))}
          </div>
          <div className="min-w-0 p-4 sm:p-6">
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h3 className="font-semibold">
                  Cash flow by {period === "year" || period === "all" || period === "quarter" ? "month" : "day"}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Green is collected, red is refunded, and purple is expected from open invoices.
                </p>
              </div>
              <p className="text-sm text-muted-foreground sm:text-right">
                Net cash + expected{" "}
                <span className="ml-1 font-semibold text-violet-300">
                  {money(netCashWithExpected)}
                </span>
              </p>
            </div>
            {chartData.length ? (
              <div
                className="w-full min-w-0 max-w-full overflow-hidden pb-2"
                aria-label="Cash collected, refunds, and expected incoming chart"
              >
                <div className="h-56 w-full min-w-0 sm:h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                      <CartesianGrid
                        strokeDasharray="4 4"
                        vertical={false}
                        stroke="hsl(var(--border))"
                      />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        fontSize={12}
                        minTickGap={24}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        fontSize={12}
                        width={44}
                        tickFormatter={(value: number) => compactMoney(value)}
                      />
                      <Tooltip
                        cursor={{ fill: "rgba(148, 163, 184, 0.08)" }}
                        formatter={(value: number) => money(value)}
                        contentStyle={{
                          background: "hsl(var(--card))",
                          border: "1px solid hsl(var(--border))",
                          borderRadius: 12,
                        }}
                      />
                      <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                      <Bar
                        dataKey="collected"
                        name="Collected"
                        fill="#22c55e"
                        radius={[7, 7, 0, 0]}
                      />
                      <Bar dataKey="refunds" name="Refunds" fill="#ef4444" radius={[7, 7, 0, 0]} />
                      <Bar
                        dataKey="expected"
                        name="Expected incoming"
                        fill="#a78bfa"
                        radius={[7, 7, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : (
              <p className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-border text-sm text-muted-foreground">
                No posted payments in this period.
              </p>
            )}
            <details className="mt-3 rounded-xl border border-border/70 bg-background/40 p-3 text-xs text-muted-foreground"><summary className="flex cursor-pointer items-center gap-2 font-medium text-foreground"><Info className="h-3.5 w-3.5" /> How these totals are calculated</summary><p className="mt-2">Net sales includes issued WaveOS invoices, including unpaid and partially paid invoices, less refunds. Net cash + expected combines posted payments with the remaining balance on sent, unpaid, deposit and overdue invoices, then subtracts refunds. Draft and void invoices are excluded. Bloom imports are included in posted payments when applicable.</p></details>
          </div>
        </section>
        <section className="overflow-hidden rounded-2xl border border-border bg-card sm:rounded-3xl">
          <div className="flex flex-col gap-2 border-b border-border/70 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
            <div>
              <p className="text-sm font-medium text-emerald-400">Latest activity</p>
              <h2 className="mt-1 text-xl font-semibold">Recent invoice payments</h2>
              <p className="mt-1 text-sm text-muted-foreground">Posted Dream Wave client payments and refunds in the selected period.</p>
            </div>
            <div className="inline-flex w-fit items-center gap-2 rounded-full bg-emerald-500/10 px-3 py-1 text-sm font-medium text-emerald-400">
              <CheckCircle2 className="h-4 w-4" /> {recentTransactions.length} recent
            </div>
          </div>
          {recentTransactions.length ? (
            <ol className="divide-y divide-border/70">
              {recentTransactions.map((entry) => {
                const invoice = entry.invoice_id ? invoiceById.get(entry.invoice_id) : undefined;
                const clientName =
                  (entry.workspace_id ? workspaceNameById.get(entry.workspace_id) : null) ??
                  "Client";
                const isRefund = entry.kind === "refund";
                const sourceLabel =
                  entry.source === "stripe"
                    ? "Card payment"
                    : entry.source === "bloom_csv"
                      ? "Imported from Bloom"
                      : "Recorded manually";
                return (
                  <li
                    key={`${entry.source}-${entry.external_id ?? entry.id}`}
                    className="grid gap-3 p-4 transition-colors hover:bg-emerald-500/[0.04] sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:px-6"
                  >
                    <div
                      className={
                        "flex h-10 w-10 items-center justify-center rounded-xl " +
                        (isRefund
                          ? "bg-rose-500/10 text-rose-400"
                          : "bg-emerald-500/10 text-emerald-400")
                      }
                    >
                      <ReceiptText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="truncate font-semibold text-foreground">{clientName}</p>
                        <span className="text-xs text-muted-foreground">{sourceLabel}</span>
                      </div>
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">
                        {invoice?.number ? `Invoice ${invoice.number}` : "Invoice"}
                        {invoice?.description ? ` · ${invoice.description}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-4 sm:block sm:text-right">
                      <p
                        className={
                          "font-semibold " + (isRefund ? "text-rose-400" : "text-emerald-400")
                        }
                      >
                        {isRefund ? `−${money(entry.amount_cents)}` : money(entry.amount_cents)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {isRefund ? "Refunded" : "Paid"} {dateKey(entry.occurred_at)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="p-8 text-center text-sm text-muted-foreground">
              Recorded payments will appear here.
            </div>
          )}
        </section>
        <section aria-labelledby="waveos-subscription-revenue" className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-6">
          <h2 id="waveos-subscription-revenue" className="text-xl font-semibold">WaveOS app revenue</h2>
          <p className="text-2xl font-semibold">
            {refreshedAt ? money(subscriptionUsd) : loading ? "Loading…" : "Unavailable"}
          </p>
          <p className="text-sm text-muted-foreground">USD paid on Stripe subscription invoices issued in the selected period.</p>
          {subscriptionsInPeriod.length > 0 && <ol className="divide-y divide-border">
            {subscriptionsInPeriod.slice(0, 15).map((invoice) => (
              <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div>
                  <p className="font-medium">{workspaceNameById.get(invoice.workspace_id) ?? "WaveOS account"}</p>
                  <p className="text-xs text-muted-foreground">
                    {invoice.invoice_number ?? "Subscription invoice"} · Issued {dateKey(invoice.stripe_created_at!)}
                  </p>
                </div>
                <span>{new Intl.NumberFormat("en-US", { style: "currency", currency: invoice.currency.toUpperCase() }).format(invoice.amount_paid_cents / 100)}</span>
              </li>
            ))}
          </ol>}
          {refreshedAt && subscriptionsInPeriod.length === 0 && (
            <p className="text-sm text-muted-foreground">No paid subscription invoices were issued in this period.</p>
          )}
        </section>
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-6">
          <h2 className="text-xl font-semibold">Import Bloom CSV</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Drop in a full Bloom export. WaveOS reads the columns on its own, works out which rows
            are payments, refunds or invoices, finds the matching invoice, and updates what each
            client has paid. Rows already imported are skipped. Refunds and anything it cannot match
            wait for you below.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <input
              aria-label="Bloom CSV file"
              className="w-full min-w-0 max-w-full text-sm"
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => {
                void pickFile(event.target.files?.[0]);
              }}
            />
            {busy && !plan && <span className="text-sm text-muted-foreground">Scanning…</span>}
          </div>
          {parsed && plan && (
            <>
              <div className="mt-5 grid gap-3 sm:grid-cols-4">
                {[
                  ["Rows read", String(plan.length)],
                  ["Matched to an invoice", String(plan.filter((row) => row.invoice).length)],
                  ["Already imported", String(plan.filter((row) => row.duplicate).length)],
                  [
                    "Needs review",
                    String(plan.filter((row) => !row.invoice && !row.duplicate).length),
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-border p-3">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="mt-1 text-xl font-semibold">{value}</p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                {fileName} · columns used:{" "}
                {Object.entries(parsed.columns)
                  .map(([field, header]) => `${field} → ${header}`)
                  .join(", ") || "none detected"}
                {parsed.skipped.length > 0 &&
                  ` · ${parsed.skipped.length} rows skipped (no readable amount or date)`}
              </p>
              <div className="mt-4 max-h-96 overflow-auto rounded-xl border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-card">
                    <tr>
                      <th className="p-2">Date</th>
                      <th className="p-2">Type</th>
                      <th className="p-2">Amount</th>
                      <th className="p-2">Client / invoice</th>
                      <th className="p-2">Match</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.slice(0, 200).map((row) => (
                      <tr key={row.record.sourceId} className="border-t border-border">
                        <td className="p-2">{dateKey(row.record.occurredAt)}</td>
                        <td className="p-2 capitalize">{row.record.kind}</td>
                        <td className="p-2">{money(row.record.amountCents)}</td>
                        <td className="p-2">
                          {row.record.invoiceNumber ||
                            row.record.clientName ||
                            row.record.clientEmail ||
                            "—"}
                        </td>
                        <td className="p-2 text-muted-foreground">
                          {row.duplicate
                            ? "Already imported"
                            : (REASONS[row.reason] ?? "Needs review")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {plan.length > 200 && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Showing the first 200 of {plan.length} rows. All rows are imported.
                </p>
              )}
              <button
                type="button"
                disabled={busy || plan.every((row) => row.duplicate)}
                onClick={() => {
                  void applyScan();
                }}
                className="mt-5 rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
              >
                {busy
                  ? "Importing…"
                  : `Import ${plan.filter((row) => !row.duplicate).length} rows and update invoices`}
              </button>
            </>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xl font-semibold">Pending payments and refunds ({pending.length})</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Check Bloom imports against Stripe records and verify Stripe refund or mismatched
            payment events before posting. Posting changes this overview; invoice and delivery
            status stay unchanged.
          </p>
          <div className="mt-4 space-y-2">
            {pending.slice(0, 100).map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"
              >
                <span>
                  {dateKey(entry.occurred_at)} · {entry.source} · {entry.kind} ·{" "}
                  {money(entry.amount_cents)} · {entry.description || entry.external_id}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void postRow(entry);
                  }}
                  className="rounded-lg border border-primary px-3 py-1 text-primary"
                >
                  Post
                </button>
              </div>
            ))}
            {pending.length > 100 && (
              <p className="text-xs text-muted-foreground">Showing the first 100 pending rows.</p>
            )}
          </div>
        </section>
    </div>
  );
}
