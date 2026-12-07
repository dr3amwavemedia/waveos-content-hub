import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export function StaffClientInvoices() {
  const invoices = useQuery({
    queryKey: ["staff-client-invoice-directory"],
    queryFn: async () => {
      const [invoiceList, clientList] = await Promise.all([
        supabase
          .from("client_invoices")
          .select("id,workspace_id,number,status,due_at")
          .in("status", ["overdue", "sent", "unpaid", "deposit"])
          .order("due_at", { ascending: true, nullsFirst: false })
          .limit(100),
        supabase.from("workspaces").select("id,name").eq("data_source", "client_data"),
      ]);
      if (invoiceList.error) throw invoiceList.error;
      if (clientList.error) throw clientList.error;
      const clientNames = new Map(clientList.data.map((client) => [client.id, client.name]));
      return invoiceList.data.flatMap((invoice) => {
        const client = clientNames.get(invoice.workspace_id);
        return client ? [{ ...invoice, client }] : [];
      });
    },
  });

  return (
    <section id="invoices" className="min-w-0 scroll-mt-20 space-y-3" aria-labelledby="clients-invoice-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 id="clients-invoice-title" className="text-2xl font-semibold sm:text-3xl">Client invoices</h1>
          <p className="mt-1 text-sm text-muted-foreground">Open Dream Wave Media invoices, ordered by due date.</p>
        </div>
        <Link to="/clients" data-button-press className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-sm">
          Browse clients <ArrowRight className="size-4" />
        </Link>
      </div>
      {invoices.isPending && <p role="status" className="text-sm text-muted-foreground">Loading invoices…</p>}
      {invoices.isError && (
        <div role="alert" className="surface-card space-y-2 p-4">
          <p>Client invoices could not be loaded.</p>
          <button onClick={() => void invoices.refetch()} className="min-h-11 rounded-lg border border-border px-3 text-sm">Try again</button>
        </div>
      )}
      {invoices.data?.length === 0 && <p className="surface-card p-4 text-sm text-muted-foreground">No open client invoices.</p>}
      {!!invoices.data?.length && (
        <ul className="surface-card divide-y divide-border">
          {invoices.data.map((invoice) => (
            <li key={invoice.id}>
              <Link
                to="/clients"
                search={{ client: invoice.workspace_id, invoice: invoice.id }}
                data-button-press
                className="grid min-h-12 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 hover:bg-elevated"
              >
                <span className="min-w-0 break-words"><strong className="block text-sm">{invoice.number || "Invoice"}</strong><span className="block text-xs text-muted-foreground">{invoice.client}</span></span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="capitalize">{invoice.status}</span><ArrowRight className="size-4 shrink-0" /></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
