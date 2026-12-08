import { DocumentDraftTools } from "@/components/app/document-draft-tools";
import { DocumentsTab } from "@/components/documents/documents-tab";
import { ContractSigningActions } from "@/components/documents/contract-signing-actions";
import { ContractBuilder } from "@/components/documents/contract-builder";
import { InvoiceItemPicker } from "@/components/documents/invoice-item-picker";
import { CatalogItemPicker } from "@/components/documents/catalog-item-picker";
import { MobileWorkflowSteps, MobileWorkflowSection, MobileWorkflowFooter } from "@/components/app/mobile-workflow";
import { Button } from "@/components/ui/button";
import {
  invoiceItemsFromJson,
  invoiceItemTotal,
  validInvoiceItems,
  type DraftInvoiceItem,
} from "@/lib/invoice-items";
import {
  invoiceDiscount,
  storedDiscountDisplay,
  type InvoiceDiscountType,
} from "@/lib/invoice-discount";
import {
  DEFAULT_SERVICE_FEE_BASIS_POINTS,
  invoiceServiceFeeCents,
} from "@/lib/invoice-service-fee";
import { ContractExportTools } from "@/components/app/contract-export-tools";
import { InvoiceExportTools } from "@/components/app/invoice-export-tools";
import { InvoiceDocumentTools } from "@/components/app/invoice-document-tools";
import { PaymentProgress } from "@/components/app/payment-progress";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import {
  ClientWorkStatus,
  ClientWorkStatusControl,
  useClientWorkStatuses,
} from "@/components/app/client-work-status";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  BellRing,
  Check,
  Copy,
  Download,
  Eye,
  ExternalLink,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  Users2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { WEDDING_STAGES } from "@/components/app/wedding-theme";
import { recordManualInvoicePayment } from "@/lib/payments.functions";

function toLocalInput(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
import { EmptyState } from "@/components/app/empty-state";
import { useImpersonateClient } from "@/hooks/use-impersonation";
import { cn } from "@/lib/utils";
import { isValidHttpsUrl, normalizeHttpsUrl, URL_VALIDATION_MESSAGE } from "@/lib/url-validation";
import type { Database } from "@/integrations/supabase/types";
import { syncFrameioWorkspaceShare } from "@/hooks/use-frameio";
import { ClientBrandingEditor } from "@/components/branding/client-branding-editor";
import { sendInviteEmail, sendWorkspaceEmail, tryEmail } from "@/lib/transactional-email";
import { invitationContact } from "@/lib/invitation-contact";
import { accountDisplayName, visibleAccountEmail } from "@/lib/identity-display";
import { editedDateTimeToIso, isoToDateTimeLocal, zonedDateTimeToIso } from "@/lib/date-time";
import { nextInvoicePaymentCents } from "@/lib/invoice-payment-schedule";
import { subscriptionDisplayState } from "@/lib/subscription-display";
import { Switch } from "@/components/ui/switch";
import {
  appRoleForClientAccess,
  clientAccountAccess,
  clientAccountAccessLabel,
  workspaceRoleForClientAccess,
  type ClientAccountAccess,
} from "@/lib/client-account-access";
import {
  deleteOsAccount,
  deleteOsPromoCode,
  createOsPromoCode,
  listOsPromoCodes,
  listOsAccounts,
  sendOsAccountPasswordReset,
  setOsAccountPayments,
  setOsPromoCodeActive,
  updateOsPromoCode,
  type OsPromoColor,
  updateOsAccount,
} from "@/lib/os-accounts.functions";

const OS_PLAN_LABELS: Record<string, string> = {
  trial: "Promo trial",
  standard: "Ripple",
  full: "Current",
  expanded: "Tidal",
};

function osPlanLabel(plan: string | null) {
  return plan ? (OS_PLAN_LABELS[plan] ?? plan) : "";
}

type ClientAccessTier = Database["public"]["Enums"]["client_access_tier"];
type AccountStatus = Database["public"]["Enums"]["account_status"];
type AgreementTerm = Database["public"]["Enums"]["agreement_term"];
type DeliveryKind = Database["public"]["Enums"]["delivery_kind"];
type InvoiceStatus = Database["public"]["Enums"]["invoice_status"];
type ContractStatus = "draft" | "sent" | "viewed" | "signed" | "declined" | "expired" | "void";
type ContractRow = {
  id: string;
  title: string;
  description: string | null;
  provider: "bloom" | "other" | "signwell";
  hosted_url: string | null;
  status: ContractStatus;
  sent_at: string | null;
  signed_at: string | null;
  expires_at: string | null;
  contract_data: Database["public"]["Tables"]["client_contracts"]["Row"]["contract_data"];
  signer_email: string | null;
  signer_name: string | null;
  published_at: string | null;
  provider_document_id: string | null;
  source_template_id: string | null;
  source_template_version: number | null;
};
type InvoiceListItem = Pick<
  Database["public"]["Tables"]["client_invoices"]["Row"],
  | "id"
  | "number"
  | "description"
  | "amount_cents"
  | "currency"
  | "status"
  | "hosted_url"
  | "issued_at"
  | "due_at"
  | "paid_at"
  | "amount_paid_cents"
  | "payment_plan"
  | "checkout_payment_type"
  | "checkout_payment_cents"
  | "billing_month"
  | "line_items"
  | "published_at"
  | "subtotal_cents"
  | "discount_type"
  | "discount_value"
  | "service_fee_percent"
  | "service_fee_cents"
  | "processing_fee_at_checkout"
  | "delivery_lock_enabled"
  | "payment_provider"
  | "provider_payment_id"
>;
type CrmAccountRow = Database["public"]["Tables"]["crm_accounts"]["Row"];
type CrmContactRow = Pick<
  Database["public"]["Tables"]["crm_contacts"]["Row"],
  | "id"
  | "first_name"
  | "last_name"
  | "job_title"
  | "email"
  | "phone"
  | "preferred_contact_method"
  | "is_primary"
>;
type ClientCrmRecord = CrmAccountRow & { crm_contacts: CrmContactRow[] };
type WorkspaceStatusLegacy = "onboarding" | "active" | "paused" | "archived";
const SOCIAL_MANAGEMENT_FLAG = "social_management_access";

function readableError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

function effectiveTier(
  storedTier: ClientAccessTier,
  overrides: Record<string, boolean> | null | undefined,
): ClientAccessTier {
  return overrides?.[SOCIAL_MANAGEMENT_FLAG] === true ? "social_management" : storedTier;
}

function tierStorage(tier: ClientAccessTier, current: Record<string, boolean> = {}) {
  return {
    access_tier: tier === "social_management" ? ("retainer_full" as const) : tier,
    feature_overrides: {
      ...current,
      [SOCIAL_MANAGEMENT_FLAG]: tier === "social_management",
    },
  };
}

export const Route = createFileRoute("/_authenticated/clients")({
  validateSearch: (search: Record<string, unknown>): { client?: string; invoice?: string } => {
    const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : undefined;
    return { client: uuid(search.client), invoice: uuid(search.invoice) };
  },
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user.id);
    const isOwner = (roles ?? []).some((r) => r.role === "dream_wave_owner");
    if (!isOwner) throw redirect({ to: "/home" });
  },
  component: ClientsPage,
  head: () => ({
    meta: [{ title: "Clients — WaveOS" }, { name: "description", content: "Manage client workspaces, documents and invoices in WaveOS." }, { property: "og:title", content: "Clients — WaveOS" }, { property: "og:description", content: "Manage client workspaces, documents and invoices." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }],
  }),
});

interface ClientWorkspace {
  id: string;
  name: string;
  client_name: string | null;
  business_name: string | null;
  slug: string;
  industry: string | null;
  timezone: string;
  is_demo: boolean;
  status: WorkspaceStatusLegacy;
  access_tier: ClientAccessTier;
  account_status: AccountStatus;
  agreement_term: AgreementTerm | null;
  access_starts_at: string | null;
  access_expires_at: string | null;

  feature_overrides: Record<string, boolean>;
  last_activity_at: string | null;
  created_at: string;
  data_source: "client_data" | "os_data";
  wedding_display_name: string | null;
  wedding_theme: string;
  wedding_scheduling_url: string | null;
  wedding_date: string | null;
  wedding_venue: string | null;
  wedding_city: string | null;
  wedding_state: string | null;
  wedding_location: string | null;
  wedding_meeting_at: string | null;
  wedding_stage: string | null;
  wedding_welcome_message: string | null;

  member_count: number;
  invite_count: number;
  media_count: number;
}

const TIER_LABEL: Record<ClientAccessTier, string> = {
  project_client: "Project Client",
  growth_90: "Growth (90 days)",
  retainer_full: "Retainer",
  social_management: "Social Management",
  wedding_client: "Wedding Client",
};
const STATUS_TONE: Record<AccountStatus, string> = {
  active: "bg-success/15 text-success ring-success/30",
  pending: "bg-primary/15 text-primary ring-primary/30",
  suspended: "bg-warning/15 text-warning ring-warning/30",
  expired: "bg-warning/15 text-warning ring-warning/30",
  archived: "bg-muted/20 text-muted-foreground ring-border",
};

// The delete RPC is added by this package's migration, before generated types refresh.
const db = supabase as unknown as {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: Error | null }>;
};

function ClientsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const workStatuses = useClientWorkStatuses();
  const [open, setOpen] = useState(false);
  const [clientSearch, setClientSearch] = useState("");
  const [newInviteLink, setNewInviteLink] = useState<{
    link: string;
    email: string;
    workspace: string;
  } | null>(null);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);

  const qc = useQueryClient();

  const ownerQ = useQuery({
    queryKey: ["clients", "current-owner"],
    queryFn: async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return false;
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", auth.user.id)
        .eq("role", "dream_wave_owner")
        .maybeSingle();
      if (error) throw error;
      return Boolean(data);
    },
  });

  const [weddingColumnsMissing, setWeddingColumnsMissing] = useState(false);

  const workspacesQ = useQuery({
    queryKey: ["clients", "workspaces"],
    queryFn: async () => {
      const LEGACY_BASE_COLS =
        "id,name,client_name,business_name,slug,industry,timezone,is_demo,status,access_tier,account_status,agreement_term,access_starts_at,access_expires_at,feature_overrides,last_activity_at,created_at";
      const BASE_COLS = `${LEGACY_BASE_COLS},data_source`;
      // Wedding columns are optional: if the Layer 5 migration has not reached
      // this environment yet, the client list must still load.
      let missing = false;
      let ws: Record<string, unknown>[] | null = null;
      const first = await supabase
        .from("workspaces")
        .select(
          `${BASE_COLS},wedding_display_name,wedding_theme,wedding_scheduling_url,wedding_date,wedding_venue,wedding_city,wedding_state,wedding_location,wedding_meeting_at,wedding_stage,wedding_welcome_message`,
        )
        .order("created_at", { ascending: false });
      let dataSourceMissing = false;
      if (first.error) {
        // A failed broad query does not necessarily mean wedding columns are absent.
        // Only flag a missing migration when PostgREST explicitly reports a missing column.
        const missingColumn = /(?:column|field).*wedding_|wedding_[a-z_]+.*(?:column|field)/i.test(`${first.error.message} ${first.error.details ?? ""} ${first.error.hint ?? ""}`);
        const fallback = await supabase
          .from("workspaces")
          .select(BASE_COLS)
          .order("created_at", { ascending: false });
        if (fallback.error) {
          // Existing environments may not have the OS/client separation migration yet.
          // Keep all legacy workspaces visible as Dream Wave clients until it lands.
          const legacy = await supabase
            .from("workspaces")
            .select(LEGACY_BASE_COLS)
            .order("created_at", { ascending: false });
          if (legacy.error) throw legacy.error;
          dataSourceMissing = true;
          ws = (legacy.data ?? []) as unknown as Record<string, unknown>[];
        } else {
          ws = (fallback.data ?? []) as unknown as Record<string, unknown>[];
        }
        missing = missingColumn;
      } else {
        ws = (first.data ?? []) as unknown as Record<string, unknown>[];
      }
      setWeddingColumnsMissing(missing);

      const [{ data: members }, { data: invites }, { data: media }, { data: crmAccounts }] =
        await Promise.all([
          supabase.from("workspace_members").select("workspace_id"),
          supabase.from("invites_admin").select("workspace_id").eq("status", "pending"),
          supabase.from("media_assets").select("workspace_id").is("archived_at", null),
          supabase
            .from("crm_accounts")
            .select(
              "linked_workspace_id,business_name,crm_contacts(first_name,last_name,is_primary)",
            ),
        ]);
      const bump = (m: Map<string, number>, k: string | null) => {
        if (!k) return;
        m.set(k, (m.get(k) ?? 0) + 1);
      };
      const mCount = new Map<string, number>();
      (members ?? []).forEach((m) => bump(mCount, m.workspace_id));
      const iCount = new Map<string, number>();
      (invites ?? []).forEach((i) => bump(iCount, i.workspace_id));
      const mediaCount = new Map<string, number>();
      (media ?? []).forEach((m) => bump(mediaCount, m.workspace_id));
      const crmByWorkspace = new Map(
        (crmAccounts ?? [])
          .filter((account) => account.linked_workspace_id)
          .map((account) => [account.linked_workspace_id!, account]),
      );
      return (ws ?? []).map<ClientWorkspace>((row) => {
        const w = row as unknown as ClientWorkspace;
        const featureOverrides = (w.feature_overrides ?? {}) as Record<string, boolean>;
        const crm = crmByWorkspace.get(w.id);
        const primaryContact =
          crm?.crm_contacts?.find((contact) => contact.is_primary) ?? crm?.crm_contacts?.[0];
        const primaryContactName = primaryContact
          ? [primaryContact.first_name, primaryContact.last_name].filter(Boolean).join(" ")
          : "";
        return {
          ...w,
          data_source: dataSourceMissing ? "client_data" : (w.data_source ?? "client_data"),
          client_name: w.client_name?.trim() || primaryContactName || w.name,
          business_name: w.business_name?.trim() || crm?.business_name?.trim() || w.name,
          wedding_display_name: w.wedding_display_name ?? null,
          wedding_theme: w.wedding_theme === "gold" ? "gold" : "olive",
          wedding_scheduling_url: w.wedding_scheduling_url ?? null,
          wedding_date: w.wedding_date ?? null,
          wedding_venue: w.wedding_venue ?? null,
          wedding_city: w.wedding_city ?? null,
          wedding_state: w.wedding_state ?? null,
          wedding_location: w.wedding_location ?? null,
          wedding_meeting_at: w.wedding_meeting_at ?? null,
          wedding_stage: w.wedding_stage ?? null,
          wedding_welcome_message: w.wedding_welcome_message ?? null,

          access_tier: effectiveTier(w.access_tier, featureOverrides),
          feature_overrides: featureOverrides,
          member_count: mCount.get(w.id) ?? 0,
          invite_count: iCount.get(w.id) ?? 0,
          media_count: mediaCount.get(w.id) ?? 0,
        };
      });
    },
  });

  const normalizedClientSearch = clientSearch.trim().toLocaleLowerCase();
  const visibleWorkspaces = (workspacesQ.data ?? []).filter((workspace) => {
    if (workspace.data_source !== "client_data") return false;
    if (!normalizedClientSearch) return true;
    return [
      workspace.name,
      workspace.client_name,
      workspace.business_name,
      workspace.slug,
      workspace.industry,
      workspace.account_status,
      workspace.access_tier,
    ].some((value) => value?.toLocaleLowerCase().includes(normalizedClientSearch));
  });
  const drawerWorkspaceId = selectedWorkspaceId ?? search.client;
  const drawerWorkspace = workspacesQ.data?.find(
    (workspace) => workspace.id === drawerWorkspaceId && workspace.data_source === "client_data",
  );
  const linkedInvoice = !selectedWorkspaceId && drawerWorkspace ? search.invoice : undefined;
  function closeWorkspace() {
    setSelectedWorkspaceId(null);
    if (search.client) void navigate({ search: {}, replace: true });
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">
            Dream Wave Media
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Clients
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Find a client by name or business, then open their profile to manage projects,
            documents, contracts, invoices, and access.
          </p>
        </div>
        <button
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-[var(--shadow-glow)] hover:brightness-110"
        >
          <Plus className="h-4 w-4" />
          New client
        </button>
      </header>

      <DocumentDraftTools />
      <p className="text-sm text-muted-foreground">
        Dream Wave clients added manually by staff. Public-app accounts are managed separately in OS
        Data.
      </p>
      <div className="relative max-w-xl">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="search"
          value={clientSearch}
          onChange={(event) => setClientSearch(event.target.value)}
          placeholder="Search by client or business name…"
          aria-label="Search clients"
          className="h-11 w-full rounded-xl border border-border bg-surface pl-11 pr-10 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        {clientSearch && (
          <button
            type="button"
            onClick={() => setClientSearch("")}
            aria-label="Clear client search"
            className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:bg-elevated hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {weddingColumnsMissing && (
        <div className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-warning">
          Wedding portal settings are awaiting a database migration. All clients below are still
          shown using their standard workspace fields.
        </div>
      )}
      {workspacesQ.isError && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <p className="font-semibold">The client list could not be loaded.</p>
          <p className="mt-1 break-words font-mono text-xs">
            {readableError(workspacesQ.error, "Please refresh and try again.")}
          </p>
        </div>
      )}

      <section className="space-y-3">
        {!workspacesQ.isLoading && !workspacesQ.isError && visibleWorkspaces.length > 0 && (
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <p>
              {visibleWorkspaces.length} client{visibleWorkspaces.length === 1 ? "" : "s"}
            </p>
            <p>Choose a client to open their profile</p>
          </div>
        )}
        <div>
          {workspacesQ.isLoading ? (
            <div className="surface-card flex h-32 items-center justify-center text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading workspaces…
            </div>
          ) : workspacesQ.isError ? (
            <div className="surface-card p-6 text-sm text-muted-foreground">
              Client list unavailable — see the error above.
            </div>
          ) : (workspacesQ.data ?? []).length === 0 ? (
            <div className="surface-card p-6">
              <EmptyState
                icon={Users2}
                title="No client workspaces yet"
                body="Click New client to create your first workspace and send an invite."
              />
            </div>
          ) : visibleWorkspaces.length === 0 ? (
            <div className="surface-card p-6">
              <EmptyState
                icon={Search}
                title="No clients found"
                body={`No clients match “${clientSearch.trim()}”. Try a different search.`}
              />
            </div>
          ) : (
            <div className="space-y-5">
              {workStatuses.isError && (
                <p role="status" className="text-sm text-muted-foreground">
                  Client work statuses couldn’t load.
                </p>
              )}
              {(workStatuses.data ? [true, false] : [undefined]).map((active) => {
                const group = visibleWorkspaces.filter(
                  (w) => active === undefined || (workStatuses.data?.[w.id] ?? true) === active,
                );
                return (
                  <section key={String(active)} className="space-y-2" aria-label={active === false ? "Inactive clients" : active ? "Active clients" : "Client profiles"}>
                    {active !== undefined && (
                      <h2 className="text-sm font-semibold">
                        {active ? "Active clients" : "Inactive clients"} <span className="text-muted-foreground">({group.length})</span>
                      </h2>
                    )}
                    {group.length === 0 && <p className="text-sm text-muted-foreground">No matching clients.</p>}
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {group.map((w) => {
                const clientName = w.client_name?.trim() || w.name;
                const businessName = w.business_name?.trim() || w.name;
                const initials = clientName
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part.charAt(0))
                  .join("")
                  .toUpperCase();
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setSelectedWorkspaceId(w.id)}
                    className="group flex min-h-24 w-full min-w-0 items-center gap-4 rounded-2xl border border-border bg-surface/70 p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:border-primary/50 hover:bg-elevated/70 hover:shadow-[var(--shadow-glow)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    aria-label={`Open ${clientName} profile`}
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-sm font-semibold text-primary transition group-hover:border-primary/40 group-hover:bg-primary/15">
                      {initials || "CL"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-foreground transition group-hover:text-primary">
                        {clientName}
                      </span>
                      <span className="mt-1 block truncate text-xs text-muted-foreground">
                        {businessName}
                      </span>
                      {workStatuses.data?.[w.id] !== undefined && (
                        <span className="mt-2 block"><ClientWorkStatus active={workStatuses.data[w.id]!} /></span>
                      )}
                    </span>
                    <ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
                  </button>
                );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {open && (
        <OnboardingModal
          onClose={() => setOpen(false)}
          onCreated={(payload) => {
            setOpen(false);
            setNewInviteLink(payload);
          }}
        />
      )}

      {newInviteLink && (
        <InviteLinkModal {...newInviteLink} onClose={() => setNewInviteLink(null)} />
      )}

      {drawerWorkspace && (
        <WorkspaceDrawer
          key={`${drawerWorkspace.id}:${linkedInvoice ?? "profile"}`}
          workspace={drawerWorkspace}
          workActive={workStatuses.data?.[drawerWorkspace.id]}
          initialInvoiceId={linkedInvoice}
          onClose={closeWorkspace}
          isOwner={ownerQ.data ?? false}
          onDeleted={() => {
            closeWorkspace();
            qc.invalidateQueries({ queryKey: ["clients", "workspaces"] });
            qc.invalidateQueries({ queryKey: ["waveos", "workspaces"] });
          }}
          onNewInvite={(link) => {
            setNewInviteLink(link);
            closeWorkspace();
          }}
          onRefresh={() => qc.invalidateQueries({ queryKey: ["clients", "workspaces"] })}
        />
      )}
    </div>
  );
}

export function OsDataPanel({ search }: { search: string }) {
  const list = useServerFn(listOsAccounts);
  const reset = useServerFn(sendOsAccountPasswordReset);
  const setPayments = useServerFn(setOsAccountPayments);
  const update = useServerFn(updateOsAccount);
  const remove = useServerFn(deleteOsAccount);
  const [section, setSection] = useState<"accounts" | "promos">("accounts");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const query = useQuery({
    queryKey: ["os-accounts", search, page],
    queryFn: () => list({ data: { search, page, pageSize: 30 } }),
  });
  useEffect(() => setPage(1), [search]);
  const refresh = () => query.refetch();
  const accountAction = useMutation({
    mutationFn: ({ run }: {
      run: () => Promise<unknown>;
      success: string;
      failure: string;
      refreshList?: boolean;
    }) => run(),
    onSuccess: async (_, { success, refreshList }) => {
      if (refreshList) await refresh();
      toast.success(success);
    },
    onError: (error, { failure }) => {
      toast.error(failure, { description: readableError(error, "") || undefined });
    },
  });

  async function exportCsv() {
    setExporting(true);
    try {
      type OsAccount = NonNullable<typeof query.data>["accounts"][number];
      const accounts: OsAccount[] = [];
      let exportPage = 1;
      let total = 0;
      do {
        const result = await list({ data: { search, page: exportPage, pageSize: 1000 } });
        accounts.push(...result.accounts);
        total = result.total;
        exportPage += 1;
      } while (accounts.length < total);

      const headers = [
        "User ID",
        "Workspace ID",
        "First name",
        "Last name",
        "Email",
        "Account created",
        "Last sign-in",
        "Administrative payment flag",
        "Plan ID",
        "Tier label",
        "Tier access",
        "Plan status",
        "Internal test access",
        "Billing interval",
        "Account limit",
        "Connected accounts",
        "Remaining accounts",
        "Trial started",
        "Trial ends",
        "Current period ends",
        "Cancels at period end",
        "Promo code",
        "Promo name",
        "Promo trial duration days",
      ];
      const safeCell = (value: unknown) => {
        let text = value === null || value === undefined ? "" : String(value);
        // Prevent spreadsheet programs from interpreting user-entered text as a formula.
        if (/^[=+\-@]/.test(text)) text = `'${text}`;
        return `"${text.replaceAll('"', '""')}"`;
      };
      const rows = accounts.map((account) => [
        account.id,
        account.workspaceId,
        account.firstName,
        account.lastName,
        account.email,
        account.createdAt,
        account.lastSignInAt,
        account.paymentsEnabled ? "Yes" : "No",
        account.plan,
        osPlanLabel(account.plan),
        account.plan === "full" || account.plan === "expanded"
          ? "AI Assist + scheduling"
          : "Core tools; AI Assist and scheduling blocked",
        account.planStatus,
        account.internalTestAccess ? "Yes" : "No",
        account.billingInterval,
        account.accountLimit,
        account.connectedAccounts,
        account.remainingAccounts,
        account.trialStartedAt,
        account.trialEndsAt,
        account.currentPeriodEnd,
        account.cancelAtPeriodEnd ? "Yes" : "No",
        account.promoCode,
        account.promoName,
        account.promoBonusTrialDays,
      ]);
      const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(safeCell).join(",")).join("\r\n")}`;
      const href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = href;
      link.download = `waveos-os-users-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(href);
      toast.success(
        `${accounts.length} OS user${accounts.length === 1 ? "" : "s"} exported to CSV.`,
      );
    } catch (error) {
      toast.error(readableError(error, "OS user data could not be exported."));
    } finally {
      setExporting(false);
    }
  }
  if (section === "promos") {
    return (
      <section className="space-y-5">
        <OsDataNavigation section={section} onSection={setSection} />
        <OsPromoCodesPanel />
      </section>
    );
  }
  if (query.isLoading)
    return (
      <div className="surface-card p-6 text-sm text-muted-foreground">
        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
        Loading OS accounts…
      </div>
    );
  if (query.isError)
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
        {query.error instanceof Error ? query.error.message : "OS data could not be loaded."}
      </div>
    );
  return (
    <section className="space-y-3">
      <OsDataNavigation section={section} onSection={setSection} />
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>{query.data?.total ?? 0} public app accounts</span>
        <div className="flex items-center gap-3">
          <span>30 per page</span>
          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={exporting}
            className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-violet-400/30 bg-violet-500/10 px-3 py-2 font-semibold text-violet-200 transition hover:bg-violet-500/20 disabled:opacity-50"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Export CSV
          </button>
        </div>
      </div>
      <div className="space-y-2">
        {(query.data?.accounts ?? []).map((account) => {
          const name =
            [account.firstName, account.lastName].filter(Boolean).join(" ") || "WaveOS member";
          const subscriptionState = subscriptionDisplayState(
            account.planStatus
              ? {
                  status: account.planStatus,
                  cancelAtPeriodEnd: account.cancelAtPeriodEnd,
                  currentPeriodEnd: account.currentPeriodEnd,
                  trialEndsAt: account.trialEndsAt,
                  internalTestAccess: account.internalTestAccess,
                }
              : null,
          );
          const subscriptionTone = {
            positive: "border-success/30 bg-success/15 text-success",
            warning: "border-warning/30 bg-warning/15 text-warning",
            danger: "border-destructive/30 bg-destructive/15 text-destructive",
            neutral: "border-border bg-elevated text-muted-foreground",
            info: "border-primary/30 bg-primary/10 text-primary",
          }[subscriptionState.tone];
          return (
            <article
              key={account.id}
              className="rounded-2xl border border-border bg-surface/70 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-foreground">{name}</p>
                  <p className="text-sm text-muted-foreground">{account.email}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {account.lastSignInAt
                      ? `Last sign-in ${new Date(account.lastSignInAt).toLocaleDateString()}`
                      : "Has not signed in yet"}
                  </p>
                  <p className="mt-1 text-xs font-medium text-foreground">
                    {account.plan
                      ? `${osPlanLabel(account.plan)} · ${account.connectedAccounts}/${account.accountLimit} used · ${account.remainingAccounts} remaining`
                      : "No social plan yet"}
                  </p>
                  {account.plan && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {account.plan === "full" || account.plan === "expanded"
                        ? "AI Assist + scheduling included"
                        : "Core access · AI Assist + scheduling blocked"}
                    </p>
                  )}
                  {account.promoCode && (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-violet-400/25 bg-violet-500/10 px-2.5 py-1 text-[11px] font-semibold text-violet-200">
                      <Tag className="h-3 w-3" /> {account.promoCode} ·{" "}
                      {account.promoBonusTrialDays}-day trial
                    </p>
                  )}
                </div>
                <div className="flex max-w-xs flex-col items-end gap-1.5 text-right">
                  <span
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-semibold",
                      subscriptionTone,
                    )}
                    title={subscriptionState.detail}
                  >
                    Stripe status: {subscriptionState.label}
                  </span>
                  <span className="rounded-full border border-border bg-elevated px-3 py-1 text-[11px] font-semibold text-muted-foreground">
                    Admin payment flag: {account.paymentsEnabled ? "on" : "off"}
                  </span>
                  <span className="text-[10px] leading-4 text-muted-foreground">
                    The admin flag is profile metadata only; it does not change Stripe.
                  </span>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={accountAction.isPending}
                  onClick={() => {
                    accountAction.mutate({
                      run: () => reset({ data: { userId: account.id } }),
                      success: "Secure password-reset email sent.",
                      failure: "Could not send a password reset.",
                    });
                  }}
                  className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  Send password reset
                </button>
                <button
                  type="button"
                  disabled={accountAction.isPending}
                  onClick={() => {
                    if (
                      !confirm(
                        `Turn the administrative payment flag ${account.paymentsEnabled ? "off" : "on"} for ${account.email}? This does not change the Stripe subscription.`,
                      )
                    )
                      return;
                    accountAction.mutate({
                      run: () => setPayments({ data: { userId: account.id, enabled: !account.paymentsEnabled } }),
                      success: "Administrative payment flag updated. Stripe was not changed.",
                      failure: "Could not update the administrative payment flag.",
                      refreshList: true,
                    });
                  }}
                  className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  Turn admin payment flag {account.paymentsEnabled ? "off" : "on"}
                </button>
                <button
                  type="button"
                  disabled={accountAction.isPending}
                  onClick={() => {
                    const firstName = prompt("First name", account.firstName ?? "");
                    if (firstName === null) return;
                    const lastName = prompt("Last name", account.lastName ?? "");
                    if (lastName === null) return;
                    const email = prompt("Email", account.email);
                    if (!email) return;
                    accountAction.mutate({
                      run: () => update({ data: { userId: account.id, firstName, lastName, email } }),
                      success: "OS account updated.",
                      failure: "Could not update the OS account.",
                      refreshList: true,
                    });
                  }}
                  className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  Edit details
                </button>
                <button
                  type="button"
                  disabled={accountAction.isPending}
                  onClick={() => {
                    const confirmation = prompt(
                      `Type ${account.email} to permanently delete this OS account.`,
                    );
                    if (!confirmation) return;
                    if (confirmation.trim().toLowerCase() !== account.email.toLowerCase()) {
                      toast.error("Enter the account email to confirm deletion.");
                      return;
                    }
                    accountAction.mutate({
                      run: () => remove({ data: { userId: account.id, confirmEmail: confirmation } }),
                      success: "OS account deleted.",
                      failure: "Could not delete the OS account.",
                      refreshList: true,
                    });
                  }}
                  className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive disabled:opacity-50"
                >
                  Delete account
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {!query.data?.accounts.length && (
        <EmptyState
          icon={Users2}
          title="No OS accounts found"
          body="Public app and API sign-ups will appear here without mixing into Client data."
        />
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={page === 1}
          onClick={() => setPage((value) => value - 1)}
          className="rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-40"
        >
          Previous
        </button>
        <button
          type="button"
          disabled={page * 30 >= (query.data?.total ?? 0)}
          onClick={() => setPage((value) => value + 1)}
          className="rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </section>
  );
}

function OsDataNavigation({
  section,
  onSection,
}: {
  section: "accounts" | "promos";
  onSection: (section: "accounts" | "promos") => void;
}) {
  return (
    <div className="grid gap-2 rounded-2xl border border-border bg-surface/60 p-2 sm:grid-cols-2">
      <button
        type="button"
        onClick={() => onSection("accounts")}
        className={cn(
          "flex min-h-12 items-center gap-3 rounded-xl px-4 text-left transition-colors",
          section === "accounts"
            ? "bg-primary/15 text-primary ring-1 ring-primary/30"
            : "text-muted-foreground hover:bg-elevated hover:text-foreground",
        )}
      >
        <Users2 className="h-4 w-4" />
        <span>
          <span className="block text-sm font-semibold">Public accounts</span>
          <span className="block text-[11px] opacity-75">Users, plans and payment access</span>
        </span>
      </button>
      <button
        type="button"
        onClick={() => onSection("promos")}
        className={cn(
          "flex min-h-12 items-center gap-3 rounded-xl px-4 text-left transition-colors",
          section === "promos"
            ? "bg-violet-500/15 text-violet-300 ring-1 ring-violet-400/30"
            : "text-muted-foreground hover:bg-elevated hover:text-foreground",
        )}
      >
        <Tag className="h-4 w-4" />
        <span>
          <span className="block text-sm font-semibold">Promo codes</span>
          <span className="block text-[11px] opacity-75">Public trial campaigns and usage</span>
        </span>
      </button>
    </div>
  );
}

const promoThemeStyles: Record<OsPromoColor, string> = {
  ocean: "border-sky-400/30 bg-sky-500/10 text-sky-200",
  violet: "border-violet-400/30 bg-violet-500/10 text-violet-200",
  emerald: "border-emerald-400/30 bg-emerald-500/10 text-emerald-200",
  sunset: "border-orange-400/30 bg-orange-500/10 text-orange-200",
};

function generatePromoCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const suffix = Array.from(bytes, (byte) => (byte % 36).toString(36))
    .join("")
    .toUpperCase();
  return `WAVE-${suffix}`;
}

function OsPromoCodesPanel() {
  const list = useServerFn(listOsPromoCodes);
  const createPromo = useServerFn(createOsPromoCode);
  const deletePromo = useServerFn(deleteOsPromoCode);
  const setActive = useServerFn(setOsPromoCodeActive);
  const updatePromo = useServerFn(updateOsPromoCode);
  const [editingPromo, setEditingPromo] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDays, setEditDays] = useState(30);
  const [editLimit, setEditLimit] = useState(3);
  const [editStarts, setEditStarts] = useState("");
  const [editExpires, setEditExpires] = useState("");
  const [originalEditDates, setOriginalEditDates] = useState({ starts: "", expires: "", timeZone: "UTC" });
  const [editSaving, setEditSaving] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [bonusDays, setBonusDays] = useState(14);
  const [maxRedemptions, setMaxRedemptions] = useState(100);
  const [startsAt, setStartsAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [colorTheme, setColorTheme] = useState<OsPromoColor>("violet");
  const [saving, setSaving] = useState(false);
  const promos = useQuery({
    queryKey: ["os-promo-codes"],
    queryFn: () => list({ data: {} }),
  });
  const removePromo = useMutation({
    mutationFn: (promoId: string) => deletePromo({ data: { promoId } }),
    onSuccess: async () => {
      await promos.refetch();
      toast.success("Promo code deleted.");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Promo code could not be deleted."),
  });

  async function handleCreate() {
    setSaving(true);
    try {
      await createPromo({
        data: {
          code,
          name,
          bonusTrialDays: bonusDays,
          maxRedemptions,
          startsAt: startsAt || null,
          expiresAt: expiresAt || null,
          colorTheme,
        },
      });
      setCode("");
      setName("");
      setBonusDays(14);
      setMaxRedemptions(100);
      setStartsAt("");
      setExpiresAt("");
      await promos.refetch();
      toast.success("OS promo code created.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Promo code could not be created.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-2xl border border-violet-400/25 bg-gradient-to-br from-violet-500/12 via-surface/80 to-sky-500/10 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-violet-200">
              <Tag className="h-5 w-5" />
              <h2 className="text-base font-semibold">Create an OS promo code</h2>
            </div>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Promo codes belong only to the public WaveOS app. Choose a trial duration and
              redemption limit. Promotional access supports up to three social accounts and never
              lasts longer than 30 days without payment.
            </p>
          </div>
          <span className="rounded-full border border-violet-400/30 bg-violet-500/15 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-violet-200">
            OS data only
          </span>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1.5 sm:col-span-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Promo code
            </span>
            <div className="flex gap-2">
              <input
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                placeholder="WAVE-LAUNCH"
                maxLength={24}
                className="min-w-0 flex-1 rounded-lg border border-border bg-background/70 px-3 py-2 font-mono text-sm uppercase tracking-wider"
              />
              <button
                type="button"
                onClick={() => setCode(generatePromoCode())}
                className="rounded-lg border border-violet-400/30 bg-violet-500/10 px-3 text-xs font-semibold text-violet-200"
              >
                Generate
              </button>
            </div>
          </label>
          <label className="space-y-1.5 sm:col-span-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Internal campaign name
            </span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Local launch bonus"
              maxLength={80}
              className="w-full rounded-lg border border-border bg-background/70 px-3 py-2 text-sm"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Trial duration (days)
            </span>
            <input
              type="number"
              min={1}
              max={30}
              value={bonusDays}
              onChange={(event) => setBonusDays(Number(event.target.value))}
              className="w-full rounded-lg border border-border bg-background/70 px-3 py-2 text-sm"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Redemption limit
            </span>
            <input
              type="number"
              min={1}
              max={100000}
              value={maxRedemptions}
              onChange={(event) => setMaxRedemptions(Number(event.target.value))}
              className="w-full rounded-lg border border-border bg-background/70 px-3 py-2 text-sm"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Starts
            </span>
            <input
              type="datetime-local"
              value={startsAt}
              onChange={(event) => setStartsAt(event.target.value)}
              className="w-full rounded-lg border border-border bg-background/70 px-3 py-2 text-sm"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Expires
            </span>
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
              className="w-full rounded-lg border border-border bg-background/70 px-3 py-2 text-sm"
            />
          </label>
          <label className="space-y-1.5 sm:col-span-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Color label
            </span>
            <select
              value={colorTheme}
              onChange={(event) => setColorTheme(event.target.value as OsPromoColor)}
              className="w-full rounded-lg border border-border bg-background/70 px-3 py-2 text-sm"
            >
              <option value="ocean">Ocean blue</option>
              <option value="violet">Wave violet</option>
              <option value="emerald">Growth green</option>
              <option value="sunset">Launch orange</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          onClick={() => void handleCreate()}
          disabled={saving || !code.trim() || !name.trim()}
          className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg bg-violet-500 px-5 py-2 text-sm font-semibold text-white shadow-lg shadow-violet-500/20 hover:bg-violet-400 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Create promo code
        </button>
      </section>

      {promos.isLoading ? (
        <div className="surface-card p-8 text-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Loading promo codes…
        </div>
      ) : !promos.data?.length ? (
        <EmptyState
          icon={Tag}
          title="No OS promo codes yet"
          body="Create a code above for a public signup campaign."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {promos.data.map((promo) => {
            const now = Date.now();
            const starts = new Date(promo.starts_at).getTime();
            const expires = promo.expires_at ? new Date(promo.expires_at).getTime() : null;
            const exhausted = promo.redemption_count >= promo.max_redemptions;
            const status = !promo.is_active
              ? "Paused"
              : exhausted
                ? "Fully redeemed"
                : starts > now
                  ? "Scheduled"
                  : expires && expires <= now
                    ? "Expired"
                    : "Active";
            const statusStyle =
              status === "Active"
                ? "bg-emerald-500/15 text-emerald-300"
                : status === "Scheduled"
                  ? "bg-sky-500/15 text-sky-300"
                  : status === "Paused"
                    ? "bg-amber-500/15 text-amber-300"
                    : "bg-rose-500/15 text-rose-300";
            return (
              <article
                key={promo.id}
                className={cn("rounded-2xl border p-5", promoThemeStyles[promo.color_theme])}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-current">{promo.name}</p>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(promo.code);
                        toast.success("Promo code copied.");
                      }}
                      className="mt-2 inline-flex items-center gap-2 rounded-lg border border-current/20 bg-black/10 px-3 py-1.5 font-mono text-sm font-bold tracking-wider"
                    >
                      {promo.code} <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-1 text-[10px] font-bold uppercase",
                      statusStyle,
                    )}
                  >
                    {status}
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-black/10 p-3">
                    <p className="text-lg font-bold">{promo.bonus_trial_days}</p>
                    <p className="text-[10px] uppercase opacity-70">Trial days</p>
                  </div>
                  <div className="rounded-xl bg-black/10 p-3">
                    <p className="text-lg font-bold">{promo.redemption_count}</p>
                    <p className="text-[10px] uppercase opacity-70">Used</p>
                  </div>
                  <div className="rounded-xl bg-black/10 p-3">
                    <p className="text-lg font-bold">
                      {promo.max_redemptions - promo.redemption_count}
                    </p>
                    <p className="text-[10px] uppercase opacity-70">Remaining</p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[11px] opacity-80">
                  <span>
                    {promo.expires_at
                      ? `Expires ${new Date(promo.expires_at).toLocaleDateString()}`
                      : "No expiration"}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
                        const starts = isoToDateTimeLocal(promo.starts_at, timeZone);
                        const expires = promo.expires_at ? isoToDateTimeLocal(promo.expires_at, timeZone) : "";
                        setEditingPromo(promo.id);
                        setEditName(promo.name);
                        setEditDays(promo.bonus_trial_days);
                        setEditLimit(promo.max_redemptions);
                        setEditStarts(starts);
                        setEditExpires(expires);
                        setOriginalEditDates({ starts, expires, timeZone });
                      }}
                      className="rounded-lg border border-current/25 bg-black/10 px-3 py-2 font-semibold"
                    >
                      Edit details
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await setActive({ data: { promoId: promo.id, active: !promo.is_active } });
                        await promos.refetch();
                        toast.success(promo.is_active ? "Promo paused." : "Promo activated.");
                      }}
                      className="rounded-lg border border-current/25 bg-black/10 px-3 py-2 font-semibold"
                    >
                      {promo.is_active ? "Pause code" : "Activate code"}
                    </button>
                    <button
                      type="button"
                      disabled={promo.redemption_count > 0 || removePromo.isPending}
                      title={
                        promo.redemption_count > 0
                          ? "Redeemed codes are retained for trial history. Pause this code instead."
                          : "Delete this unused promo code"
                      }
                      onClick={() => {
                        if (confirm(`Delete promo code ${promo.code}? This cannot be undone.`)) {
                          removePromo.mutate(promo.id);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/35 bg-rose-500/10 px-3 py-2 font-semibold text-rose-200 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  </div>
                </div>
                {editingPromo === promo.id && (
                  <div className="mt-4 space-y-3 rounded-xl border border-current/20 bg-black/10 p-4">
                    <p className="text-sm font-semibold">Edit {promo.code}</p>
                    <p className="text-xs opacity-80">Changes apply to future redemptions only. Existing customer trials and other codes stay unchanged.</p>
                    <p className="text-xs opacity-80">Times shown in {originalEditDates.timeZone}.</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs">Campaign name
                        <input value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={80} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground" />
                      </label>
                      <label className="text-xs">Redemption limit (already used: {promo.redemption_count})
                        <input type="number" min={Math.max(1, promo.redemption_count)} max={100000} value={editLimit} onChange={(e) => setEditLimit(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground" />
                      </label>
                      <label className="text-xs">Trial days (1–30)
                        <input type="number" min={1} max={30} value={editDays} onChange={(e) => setEditDays(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground" />
                      </label>
                      <label className="text-xs">Starts
                        <input type="datetime-local" value={editStarts} onChange={(e) => setEditStarts(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground" />
                      </label>
                      <label className="text-xs">Expires (blank means no expiration)
                        <input type="datetime-local" value={editExpires} onChange={(e) => setEditExpires(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground" />
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={editSaving} onClick={async () => {
                        setEditSaving(true);
                        try {
                          if (!editStarts) throw new Error("Choose a start date and time.");
                          const { starts, expires, timeZone } = originalEditDates;
                          await updatePromo({ data: {
                            promoId: promo.id, name: editName, bonusTrialDays: editDays,
                            maxRedemptions: editLimit,
                            startsAt: editedDateTimeToIso(editStarts, starts, timeZone) ?? undefined,
                            expiresAt: editedDateTimeToIso(editExpires, expires, timeZone),
                          } });
                          setEditingPromo(null);
                          await promos.refetch();
                          toast.success("Promo settings saved. Existing redemptions unchanged.");
                        } catch (error) {
                          toast.error(error instanceof Error ? error.message : "Could not update promo.");
                        } finally { setEditSaving(false); }
                      }} className="rounded-lg bg-violet-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{editSaving ? "Saving…" : "Save changes"}</button>
                      <button type="button" onClick={() => setEditingPromo(null)} className="rounded-lg border border-current/25 px-4 py-2 text-xs font-semibold">Cancel</button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TierBadge({ tier }: { tier: ClientAccessTier }) {
  const tone: Record<ClientAccessTier, string> = {
    project_client: "bg-elevated text-foreground ring-border",
    growth_90: "bg-primary/12 text-primary ring-primary/30",
    retainer_full: "bg-success/15 text-success ring-success/30",
    social_management: "bg-primary/15 text-primary ring-primary/30",
    wedding_client: "bg-[#667843]/15 text-[#9daf70] ring-[#667843]/30",
  };
  return (
    <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium ring-1", tone[tier])}>
      {TIER_LABEL[tier]}
    </span>
  );
}

// ─── Drawer with tabs ─────────────────────────────────────────────────────

type DrawerTab =
  | "info"
  | "branding"
  | "access"
  | "media"
  | "deliveries"
  | "documents"
  | "contracts"
  | "invoices"
  | "invites";

function WorkspaceDrawer({
  workspace,
  workActive,
  initialInvoiceId,
  onClose,
  onNewInvite,
  onRefresh,
  onDeleted,
  isOwner,
}: {
  workspace: ClientWorkspace;
  workActive?: boolean;
  initialInvoiceId?: string;
  onClose: () => void;
  onNewInvite: (p: { link: string; email: string; workspace: string }) => void;
  onRefresh: () => void;
  onDeleted: () => void;
  isOwner: boolean;
}) {
  const [tab, setTab] = useState<DrawerTab>(initialInvoiceId ? "invoices" : "info");
  const [attentionInvoice, setAttentionInvoice] = useState(initialInvoiceId);
  const impersonate = useImpersonateClient();
  const overdueInvoice = useQuery({
    queryKey: ["client-invoices", workspace.id, "needs-attention"],
    queryFn: async () => {
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: workspace.timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      const { data, error } = await supabase
        .from("client_invoices")
        .select("id,number")
        .eq("workspace_id", workspace.id)
        .in("status", ["sent", "unpaid", "overdue", "deposit"])
        .lt("due_at", today)
        .order("due_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  function exportSummary() {
    const rows = [
      ["Client", workspace.name],
      ["Workspace", workspace.slug],
      ["Industry", workspace.industry ?? ""],
      ["Tier", TIER_LABEL[workspace.access_tier]],
      ["Account status", workspace.account_status],
      ["Agreement", workspace.agreement_term ?? ""],
      ["Access starts", workspace.access_starts_at ?? ""],
      ["Access expires", workspace.access_expires_at ?? ""],
      ["Members", String(workspace.member_count)],
      ["Pending invites", String(workspace.invite_count)],
      ["Media items", String(workspace.media_count)],
      ["Last activity", workspace.last_activity_at ?? ""],
    ];
    const csv = rows
      .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = href;
    link.download = `${workspace.slug}-account-summary.csv`;
    link.click();
    URL.revokeObjectURL(href);
  }

  return (
    <ModalShell title={workspace.name} onClose={onClose} wide>
      <nav aria-label="Client actions" className="mb-3 grid grid-cols-3 gap-2">
        <button type="button" aria-pressed={tab === "invoices"} onClick={() => { setAttentionInvoice(undefined); setTab("invoices"); }} className="min-h-11 rounded-lg border border-border px-2 text-sm font-medium hover:bg-elevated aria-pressed:border-primary/40 aria-pressed:bg-primary/10 aria-pressed:text-primary">
          Invoices
        </button>
        <button type="button" aria-pressed={tab === "deliveries"} onClick={() => setTab("deliveries")} className="min-h-11 rounded-lg border border-border px-2 text-sm font-medium hover:bg-elevated aria-pressed:border-primary/40 aria-pressed:bg-primary/10 aria-pressed:text-primary">
          Deliverables
        </button>
        <Link to="/projects" search={{ workspace: workspace.id }} onClick={onClose} className="grid min-h-11 place-items-center rounded-lg border border-border px-2 text-sm font-medium hover:bg-elevated">
          Projects
        </Link>
      </nav>
      {overdueInvoice.data && (
        <section aria-label="Needs attention" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-1">
          <h2 className="text-xs font-semibold text-warning">Needs attention</h2>
          <button type="button" onClick={() => { setAttentionInvoice(overdueInvoice.data?.id); setTab("invoices"); }} className="min-h-11 text-sm text-foreground underline">
            Overdue invoice {overdueInvoice.data.number}
          </button>
        </section>
      )}
      {workActive !== undefined && (
        <div className="mb-3">
          <ClientWorkStatusControl workspaceId={workspace.id} active={workActive} />
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab("info")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20"
        >
          <Pencil className="h-3.5 w-3.5" /> Edit info
        </button>
        <TierBadge tier={workspace.access_tier} />
        <span
          className={cn(
            "rounded-md px-2 py-0.5 text-xs font-medium capitalize ring-1",
            STATUS_TONE[workspace.account_status],
          )}
        >
          {workspace.account_status}
        </span>
        <span className="text-xs text-muted-foreground">Timezone: {workspace.timezone}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportSummary}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface/60 px-3 py-1.5 text-xs text-foreground hover:bg-elevated"
          >
            Export summary
          </button>
          <Link
            to="/home"
            onClick={() => {
              try {
                localStorage.setItem("waveos.active-workspace", workspace.id);
                impersonate.enable(workspace.access_tier, {
                  role: "admin",
                  name: `${workspace.name} client admin`,
                });
              } catch {
                /* noop */
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20"
          >
            <Eye className="h-3.5 w-3.5" /> View as client
          </Link>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-1 border-b border-border sm:grid-cols-4">
        {(
          [
            "info",
            "branding",
            "access",
            "media",
            "documents",
            "contracts",
            "invites",
          ] as const
        ).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => { setAttentionInvoice(undefined); setTab(t); }}
            className={cn(
              "min-h-11 border-b-2 px-3 py-2 text-xs font-medium capitalize transition-colors",
              tab === t
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t === "info" ? "Client info" : t}
          </button>
        ))}
      </div>

      {tab === "info" && <ClientInfoTab workspace={workspace} onRefresh={onRefresh} />}
      {tab === "branding" && (
        <ClientBrandingEditor workspaceId={workspace.id} workspaceName={workspace.name} />
      )}
      {tab === "access" && (
        <AccessTab
          workspace={workspace}
          onRefresh={onRefresh}
          onDeleted={onDeleted}
          isOwner={isOwner}
        />
      )}
      {tab === "media" && <WorkspaceMediaSourcesTab workspaceId={workspace.id} />}
      {tab === "deliveries" && <DeliveriesTab workspaceId={workspace.id} />}
      {tab === "documents" && (
        <DocumentsTab
          workspaceId={workspace.id}
          clientName={workspace.name}
          invoicesSlot={<InvoicesTab workspaceId={workspace.id} clientName={workspace.name} />}
          contractsSlot={<ContractsTab workspaceId={workspace.id} clientLabel={workspace.name} />}
        />
      )}
      {tab === "contracts" && (
        <ContractsTab workspaceId={workspace.id} clientLabel={workspace.name} />
      )}
      {tab === "invoices" && <InvoicesTab workspaceId={workspace.id} clientName={workspace.name} focusInvoiceId={attentionInvoice} />}
      {tab === "invites" && <InvitesTab workspace={workspace} onNewInvite={onNewInvite} />}
    </ModalShell>
  );
}

function WorkspaceMediaSourcesTab({ workspaceId }: { workspaceId: string }) {
  const qc = useQueryClient();
  const [shareUrl, setShareUrl] = useState("");
  const [label, setLabel] = useState("Frame.io media");
  const sourceQ = useQuery({
    queryKey: ["workspace-frameio-source", workspaceId],
    queryFn: async () => {
      const { data, error } = await db
        .from("workspace_frameio_sources")
        .select("share_url,label,sync_status,sync_error,updated_at")
        .eq("workspace_id", workspaceId)
        .maybeSingle();
      if (error) throw error;
      return data as {
        share_url: string;
        label: string;
        sync_status: "pending" | "ready" | "error";
        sync_error: string | null;
        updated_at: string;
      } | null;
    },
  });

  useEffect(() => {
    setShareUrl(sourceQ.data?.share_url ?? "");
    setLabel(sourceQ.data?.label ?? "Frame.io media");
  }, [sourceQ.data?.share_url, sourceQ.data?.label, workspaceId]);

  const save = useMutation({
    mutationFn: async () => {
      const url = normalizeFrameIoShareUrl(shareUrl);
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await db.from("workspace_frameio_sources").upsert({
        workspace_id: workspaceId,
        share_url: url,
        label: label.trim() || "Frame.io media",
        sync_status: "pending",
        sync_error: null,
        frameio_account_id: null,
        frameio_project_id: null,
        frameio_share_id: null,
        assigned_by: auth.user?.id ?? null,
      });
      if (error) throw error;
      await syncFrameioWorkspaceShare(workspaceId);
    },
    onSuccess: () => toast.success("Frame.io Share assigned and ready for this client."),
    onError: (error) => toast.error(frameioAssignmentMessage(error)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["workspace-frameio-source", workspaceId] }),
  });

  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await db
        .from("workspace_frameio_sources")
        .delete()
        .eq("workspace_id", workspaceId);
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["workspace-frameio-source", workspaceId] });
      toast.success("Frame.io Share removed.");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not remove Frame.io Share."),
  });

  if (sourceQ.isLoading) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
        <h3 className="text-sm font-semibold text-foreground">Curated Frame.io media</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Paste the Share link approved for this client. They will not be able to connect a Frame.io
          account or replace this source.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Gallery name">
          <input
            value={label}
            disabled={save.isPending}
            onChange={(event) => setLabel(event.target.value)}
            maxLength={120}
            className={inputCls}
            placeholder="Latest campaign media"
          />
        </Field>
        <Field label="Frame.io Share link">
          <input
            value={shareUrl}
            disabled={save.isPending}
            onChange={(event) => setShareUrl(event.target.value)}
            className={inputCls}
            placeholder="https://f.io/..."
            inputMode="url"
          />
        </Field>
      </div>
      {sourceQ.data && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="rounded-full border border-border bg-elevated px-2.5 py-1 capitalize">
            {sourceQ.data.sync_status === "pending"
              ? "Awaiting Frame.io sync"
              : sourceQ.data.sync_status}
          </span>
          {sourceQ.data.sync_error && (
            <span className="text-destructive">{sourceQ.data.sync_error}</span>
          )}
          <a
            href={sourceQ.data.share_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            <ExternalLink className="h-3 w-3" /> Open Share
          </a>
        </div>
      )}
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending || !shareUrl.trim()}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Assign Frame.io Share
        </button>
        {sourceQ.data && (
          <button
            type="button"
            onClick={() => confirm("Remove this client's Frame.io source?") && remove.mutate()}
            disabled={remove.isPending}
            className="inline-flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm font-medium text-destructive disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" /> Remove
          </button>
        )}
      </div>
    </div>
  );
}

function frameioAssignmentMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("frameio_not_connected"))
    return "Connect the Dream Wave Frame.io account in Settings first.";
  if (message.includes("frameio_share_downloads_required"))
    return "Turn on Downloads for this Frame.io Share, then try again.";
  if (message.includes("frameio_share_not_found"))
    return "WaveOS could not find that Share. Confirm the link belongs to the connected Frame.io account.";
  if (message.includes("workspace_frameio_sources"))
    return "The Frame.io database update has not deployed yet. Redeploy the latest main branch.";
  return message || "Could not assign Frame.io Share.";
}

function normalizeFrameIoShareUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("Paste a valid Frame.io Share link.");
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (url.protocol !== "https:" || !["f.io", "frame.io", "next.frame.io"].includes(host))
    throw new Error("Use an HTTPS link from Frame.io or f.io.");
  url.hash = "";
  return url.toString();
}

// ─── Client information ──────────────────────────────────────────────────

function ClientInfoTab({
  workspace,
  onRefresh,
}: {
  workspace: ClientWorkspace;
  onRefresh: () => void;
}) {
  const qc = useQueryClient();
  const inputTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [form, setForm] = useState({
    name: workspace.name,
    industry: workspace.industry ?? "",
    timezone: workspace.timezone,
    email: "",
    phone: "",
    website: "",
    address1: "",
    address2: "",
    city: "",
    state: "",
    postalCode: "",
    country: "US",
    leadSource: "",
    referralName: "",
    services: "",
    preferredContact: "",
    priority: "normal",
    estimatedValue: "",
    nextFollowUp: "",
    contactFirst: "",
    contactLast: "",
    contactTitle: "",
    contactEmail: "",
    contactPhone: "",
    contactPreference: "",
  });

  const crmQ = useQuery({
    queryKey: ["client-crm-record", workspace.id],
    queryFn: async (): Promise<ClientCrmRecord | null> => {
      const { data, error } = await db
        .from("crm_accounts")
        .select(
          "*,crm_contacts(id,first_name,last_name,job_title,email,phone,preferred_contact_method,is_primary)",
        )
        .eq("linked_workspace_id", workspace.id)
        .maybeSingle();
      if (error) throw error;
      return (data as ClientCrmRecord | null) ?? null;
    },
  });

  useEffect(() => {
    const account = crmQ.data;
    if (!account) return;
    const contact =
      account.crm_contacts?.find((item) => item.is_primary) ?? account.crm_contacts?.[0];
    setForm({
      name: workspace.name,
      industry: account.industry ?? workspace.industry ?? "",
      timezone: workspace.timezone,
      email: account.email ?? "",
      phone: account.phone ?? "",
      website: account.website ?? "",
      address1: account.address_line1 ?? "",
      address2: account.address_line2 ?? "",
      city: account.city ?? "",
      state: account.state ?? "",
      postalCode: account.postal_code ?? "",
      country: account.country ?? "US",
      leadSource: account.lead_source ?? "",
      referralName: account.referral_name ?? "",
      services: account.interested_services?.join(", ") ?? "",
      preferredContact: account.preferred_contact_method ?? "",
      priority: account.priority,
      estimatedValue:
        account.estimated_value_cents == null ? "" : String(account.estimated_value_cents / 100),
      nextFollowUp: account.next_follow_up_at ? isoToDateTimeLocal(account.next_follow_up_at, inputTimeZone) : "",
      contactFirst: contact?.first_name ?? "",
      contactLast: contact?.last_name ?? "",
      contactTitle: contact?.job_title ?? "",
      contactEmail: contact?.email ?? "",
      contactPhone: contact?.phone ?? "",
      contactPreference: contact?.preferred_contact_method ?? "",
    });
  }, [crmQ.data, inputTimeZone, workspace.industry, workspace.name, workspace.timezone]);

  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const save = useMutation({
    mutationFn: async () => {
      const name = form.name.trim();
      if (!name) throw new Error("Client name is required.");
      const renamed = name !== workspace.name.trim();
      const account = crmQ.data;
      const originalFollowUp = account?.next_follow_up_at
        ? isoToDateTimeLocal(account.next_follow_up_at, inputTimeZone)
        : "";
      const nextFollowUp = editedDateTimeToIso(form.nextFollowUp, originalFollowUp, inputTimeZone);

      if (renamed) {
        const { error: nameError } = await db.rpc("admin_update_workspace_name", {
          _workspace_id: workspace.id,
          _name: name,
        });
        if (nameError) throw nameError;
      }

      const { error: workspaceError } = await supabase
        .from("workspaces")
        .update({
          industry: form.industry.trim() || null,
          timezone: form.timezone,
        })
        .eq("id", workspace.id);
      if (workspaceError) throw workspaceError;

      if (!account) return;
      const { data: auth } = await supabase.auth.getUser();
      const { error: crmError } = await db
        .from("crm_accounts")
        .update({
          ...(renamed ? { business_name: name } : {}),
          industry: form.industry.trim() || null,
          email: form.email.trim() || null,
          phone: form.phone.trim() || null,
          website: form.website.trim() || null,
          address_line1: form.address1.trim() || null,
          address_line2: form.address2.trim() || null,
          city: form.city.trim() || null,
          state: form.state.trim() || null,
          postal_code: form.postalCode.trim() || null,
          country: form.country.trim() || "US",
          lead_source: form.leadSource.trim() || null,
          referral_name: form.referralName.trim() || null,
          interested_services: form.services
            .split(",")
            .map((service) => service.trim())
            .filter(Boolean),
          preferred_contact_method: form.preferredContact.trim() || null,
          priority: form.priority,
          estimated_value_cents: form.estimatedValue
            ? Math.round(Number(form.estimatedValue) * 100)
            : null,
          next_follow_up_at: nextFollowUp,
          updated_by: auth.user?.id ?? null,
        })
        .eq("id", account.id);
      if (crmError) throw crmError;

      const primary =
        account.crm_contacts?.find((item) => item.is_primary) ?? account.crm_contacts?.[0];
      if (primary) {
        const { error } = await db
          .from("crm_contacts")
          .update({
            first_name: form.contactFirst.trim() || primary.first_name,
            last_name: form.contactLast.trim() || null,
            job_title: form.contactTitle.trim() || null,
            email: form.contactEmail.trim() || null,
            phone: form.contactPhone.trim() || null,
            preferred_contact_method: form.contactPreference.trim() || null,
          })
          .eq("id", primary.id);
        if (error) throw error;
      } else if (form.contactFirst.trim()) {
        const { error } = await db.from("crm_contacts").insert({
          account_id: account.id,
          first_name: form.contactFirst.trim(),
          last_name: form.contactLast.trim() || null,
          job_title: form.contactTitle.trim() || null,
          email: form.contactEmail.trim() || null,
          phone: form.contactPhone.trim() || null,
          preferred_contact_method: form.contactPreference.trim() || null,
          is_primary: true,
          created_by: auth.user?.id,
        });
        if (error) throw error;
      }
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["client-crm-record", workspace.id] }),
        qc.invalidateQueries({ queryKey: ["clients", "workspaces"] }),
        qc.invalidateQueries({ queryKey: ["crm", "accounts"] }),
        qc.invalidateQueries({ queryKey: ["waveos", "workspaces"] }),
      ]);
      onRefresh();
      toast.success("Client information updated.");
    },
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not update client information."),
  });

  if (crmQ.isLoading) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading client information…
      </div>
    );
  }

  const primaryContactId = crmQ.data
    ? (crmQ.data.crm_contacts.find((contact) => contact.is_primary) ?? crmQ.data.crm_contacts[0])
        ?.id
    : null;

  return (
    <div className="space-y-5">
      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Client profile</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            The account name and workspace details used throughout WaveOS.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Client / business name">
            <input
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Industry">
            <input
              value={form.industry}
              onChange={(e) => set("industry", e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Timezone">
            <input
              value={form.timezone}
              onChange={(e) => set("timezone", e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Workspace URL">
            <input value={`/${workspace.slug}`} readOnly className={cn(inputCls, "opacity-70")} />
          </Field>
        </div>
      </section>

      {crmQ.data ? (
        <>
          <section className="space-y-4 border-t border-border pt-5">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Lead information</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                This is the original CRM record linked during client conversion. Changes stay in
                sync with the CRM.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Business email">
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => set("email", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Business phone">
                <input
                  value={form.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Website">
                <input
                  value={form.website}
                  onChange={(e) => set("website", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Preferred contact method">
                <input
                  value={form.preferredContact}
                  onChange={(e) => set("preferredContact", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Address">
                <input
                  value={form.address1}
                  onChange={(e) => set("address1", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Address line 2">
                <input
                  value={form.address2}
                  onChange={(e) => set("address2", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="City">
                <input
                  value={form.city}
                  onChange={(e) => set("city", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="State">
                <input
                  value={form.state}
                  onChange={(e) => set("state", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Postal code">
                <input
                  value={form.postalCode}
                  onChange={(e) => set("postalCode", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Country">
                <input
                  value={form.country}
                  onChange={(e) => set("country", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Lead source">
                <input
                  value={form.leadSource}
                  onChange={(e) => set("leadSource", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Referral name">
                <input
                  value={form.referralName}
                  onChange={(e) => set("referralName", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Interested services">
                <input
                  value={form.services}
                  onChange={(e) => set("services", e.target.value)}
                  className={inputCls}
                  placeholder="Brand story, reels, photography"
                />
              </Field>
              <Field label="Estimated value ($)">
                <input
                  type="number"
                  min="0"
                  value={form.estimatedValue}
                  onChange={(e) => set("estimatedValue", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Priority">
                <select
                  value={form.priority}
                  onChange={(e) => set("priority", e.target.value)}
                  className={inputCls}
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </Field>
              <Field label="Next follow-up">
                <input
                  type="datetime-local"
                  value={form.nextFollowUp}
                  onChange={(e) => set("nextFollowUp", e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>
            <div className="grid gap-2 rounded-lg border border-border/70 bg-background/30 p-3 text-xs sm:grid-cols-3">
              <span>
                <strong className="text-foreground">CRM stage:</strong>{" "}
                {crmQ.data.stage.replaceAll("_", " ")}
              </span>
              <span>
                <strong className="text-foreground">Added:</strong>{" "}
                {new Date(crmQ.data.created_at).toLocaleDateString()}
              </span>
              <span>
                <strong className="text-foreground">Last contacted:</strong>{" "}
                {crmQ.data.last_contacted_at
                  ? new Date(crmQ.data.last_contacted_at).toLocaleString()
                  : "—"}
              </span>
            </div>
            {crmQ.data.social_links &&
              typeof crmQ.data.social_links === "object" &&
              !Array.isArray(crmQ.data.social_links) &&
              Object.keys(crmQ.data.social_links).length > 0 && (
                <div className="rounded-lg border border-border/70 bg-background/30 p-3 text-xs">
                  <strong className="text-foreground">Social links</strong>
                  <div className="mt-2 grid gap-1 sm:grid-cols-2">
                    {Object.entries(crmQ.data.social_links).map(([platform, value]) => (
                      <span key={platform} className="break-all text-muted-foreground">
                        <span className="capitalize text-foreground">{platform}:</span>{" "}
                        {typeof value === "string" ? value : JSON.stringify(value)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
          </section>

          <section className="space-y-4 border-t border-border pt-5">
            <h3 className="text-sm font-semibold text-foreground">Primary contact</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name">
                <input
                  value={form.contactFirst}
                  onChange={(e) => set("contactFirst", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Last name">
                <input
                  value={form.contactLast}
                  onChange={(e) => set("contactLast", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Job title">
                <input
                  value={form.contactTitle}
                  onChange={(e) => set("contactTitle", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Contact preference">
                <input
                  value={form.contactPreference}
                  onChange={(e) => set("contactPreference", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Email">
                <input
                  type="email"
                  value={form.contactEmail}
                  onChange={(e) => set("contactEmail", e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Phone">
                <input
                  value={form.contactPhone}
                  onChange={(e) => set("contactPhone", e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>
            {crmQ.data.crm_contacts.filter((contact) => contact.id !== primaryContactId).length >
              0 && (
              <div className="rounded-lg border border-border/70 bg-background/30 p-3">
                <p className="text-xs font-semibold text-foreground">Additional contacts</p>
                <ul className="mt-2 space-y-2 text-xs text-muted-foreground">
                  {crmQ.data.crm_contacts
                    .filter((contact) => contact.id !== primaryContactId)
                    .map((contact) => (
                      <li key={contact.id}>
                        <span className="font-medium text-foreground">
                          {contact.first_name} {contact.last_name ?? ""}
                        </span>
                        {contact.job_title ? ` · ${contact.job_title}` : ""}
                        {contact.email ? ` · ${contact.email}` : ""}
                        {contact.phone ? ` · ${contact.phone}` : ""}
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </section>
        </>
      ) : (
        <div className="rounded-lg border border-border bg-background/30 p-4 text-sm text-muted-foreground">
          No CRM lead is linked to this client. Workspace information can still be edited here.
        </div>
      )}

      <div className="flex justify-end border-t border-border pt-4">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending || !form.name.trim()}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Save client info
        </button>
      </div>
    </div>
  );
}

// ─── Access tab ───────────────────────────────────────────────────────────

function AccessTab({
  workspace,
  onRefresh,
  onDeleted,
  isOwner,
}: {
  workspace: ClientWorkspace;
  onRefresh: () => void;
  onDeleted: () => void;
  isOwner: boolean;
}) {
  const qc = useQueryClient();
  const [businessNameOnly, setBusinessNameOnly] = useState(
    workspace.feature_overrides.business_name_only === true,
  );
  const [tier, setTier] = useState<ClientAccessTier>(workspace.access_tier);
  const [status, setStatus] = useState<AccountStatus>(workspace.account_status);
  const [term, setTerm] = useState<AgreementTerm | "">(workspace.agreement_term ?? "");
  const [startsAt, setStartsAt] = useState(
    workspace.access_starts_at ? workspace.access_starts_at.slice(0, 10) : "",
  );
  const [expiresAt, setExpiresAt] = useState(
    workspace.access_expires_at ? workspace.access_expires_at.slice(0, 10) : "",
  );
  const [weddingDisplayName, setWeddingDisplayName] = useState(
    workspace.wedding_display_name ?? workspace.name,
  );
  const [weddingTheme, setWeddingTheme] = useState(
    workspace.wedding_theme === "gold" ? "gold" : "olive",
  );
  const [weddingSchedulingUrl, setWeddingSchedulingUrl] = useState(
    workspace.wedding_scheduling_url ?? "",
  );
  const [weddingDate, setWeddingDate] = useState(workspace.wedding_date?.slice(0, 10) ?? "");
  const [weddingVenue, setWeddingVenue] = useState(workspace.wedding_venue ?? "");
  const [weddingCity, setWeddingCity] = useState(workspace.wedding_city ?? "");
  const [weddingState, setWeddingState] = useState(workspace.wedding_state ?? "");
  const [weddingLocation, setWeddingLocation] = useState(workspace.wedding_location ?? "");
  const [weddingMeetingAt, setWeddingMeetingAt] = useState(
    workspace.wedding_meeting_at ? toLocalInput(workspace.wedding_meeting_at) : "",
  );
  const [weddingStage, setWeddingStage] = useState(workspace.wedding_stage ?? "");
  const [weddingWelcome, setWeddingWelcome] = useState(workspace.wedding_welcome_message ?? "");

  const notesQ = useQuery({
    queryKey: ["workspace-internal-notes", workspace.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("workspace_internal_notes")
        .select("notes")
        .eq("workspace_id", workspace.id)
        .maybeSingle();
      if (error) throw error;
      return data?.notes ?? "";
    },
  });
  const [notes, setNotes] = useState("");
  useEffect(() => {
    if (notesQ.data !== undefined) setNotes(notesQ.data);
  }, [notesQ.data]);

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("workspaces")
        .update({
          ...tierStorage(tier, {
            ...workspace.feature_overrides,
            business_name_only: businessNameOnly,
          }),
          account_status: status,
          agreement_term: term || null,
          access_starts_at: startsAt ? new Date(startsAt).toISOString() : null,
          access_expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
          wedding_display_name:
            tier === "wedding_client"
              ? weddingDisplayName.trim() || workspace.name
              : workspace.wedding_display_name,
          wedding_theme: tier === "wedding_client" ? weddingTheme : workspace.wedding_theme,
          wedding_scheduling_url:
            tier === "wedding_client"
              ? weddingSchedulingUrl.trim().startsWith("https://")
                ? weddingSchedulingUrl.trim()
                : null
              : workspace.wedding_scheduling_url,
          ...(tier === "wedding_client"
            ? {
                wedding_date: weddingDate || null,
                wedding_venue: weddingVenue.trim() || null,
                wedding_city: weddingCity.trim() || null,
                wedding_state: weddingState.trim() || null,
                wedding_location: weddingLocation.trim() || null,
                wedding_meeting_at: weddingMeetingAt
                  ? new Date(weddingMeetingAt).toISOString()
                  : null,
                wedding_stage: weddingStage || null,
                wedding_welcome_message: weddingWelcome.trim() || null,
              }
            : {}),
        })
        .eq("id", workspace.id);
      if (error) throw error;
      const { data: auth } = await supabase.auth.getUser();
      const { error: nerr } = await supabase.from("workspace_internal_notes").upsert({
        workspace_id: workspace.id,
        notes: notes.trim(),
        updated_by: auth.user?.id ?? null,
      });
      if (nerr) throw nerr;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clients", "workspaces"] });
      qc.invalidateQueries({ queryKey: ["workspace-access", workspace.id] });
      qc.invalidateQueries({ queryKey: ["waveos", "workspaces"] });
      toast.success("Access updated.");
      onRefresh();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed."),
  });

  const toggleWeddingPortal = useMutation({
    mutationFn: async () => {
      const nextStatus: AccountStatus = status === "active" ? "suspended" : "active";
      const { error } = await supabase
        .from("workspaces")
        .update({
          account_status: nextStatus,
          activated_at: nextStatus === "active" ? new Date().toISOString() : null,
          wedding_display_name: weddingDisplayName.trim() || workspace.name,
          wedding_theme: weddingTheme,
        })
        .eq("id", workspace.id);
      if (error) throw error;
      return nextStatus;
    },
    onSuccess: async (nextStatus) => {
      setStatus(nextStatus);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["clients", "workspaces"] }),
        qc.invalidateQueries({ queryKey: ["workspace-access", workspace.id] }),
        qc.invalidateQueries({ queryKey: ["wedding", "workspace", workspace.id] }),
      ]);
      toast.success(
        nextStatus === "active"
          ? "Deposit accepted — wedding portal is live."
          : "Wedding portal deactivated.",
      );
      onRefresh();
    },
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? e.message : "Could not update the wedding portal."),
  });

  const setLegacyStatus = useMutation({
    mutationFn: async (status: WorkspaceStatusLegacy) => {
      const { error } = await supabase
        .from("workspaces")
        .update({ status, is_archived: status === "archived" })
        .eq("id", workspace.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["clients", "workspaces"] }),
        qc.invalidateQueries({ queryKey: ["waveos", "workspaces"] }),
      ]);
      toast.success("Workspace updated.");
    },
    onError: (error: unknown) => toast.error(readableError(error, "Failed to update workspace.")),
  });

  const deleteWorkspace = useMutation({
    mutationFn: async () => {
      const confirmation = window.prompt(
        `Permanently delete ${workspace.name}?\n\nThis removes the client workspace, access, content, approvals, invoices, deliveries, and related records. The person's login account is not deleted. Type ${workspace.name} to confirm.`,
      );
      if (confirmation === null) return false;
      if (confirmation !== workspace.name) throw new Error("Workspace name did not match.");

      const { data: media, error: mediaError } = await supabase
        .from("media_assets")
        .select("storage_path")
        .eq("workspace_id", workspace.id);
      if (mediaError) throw mediaError;

      const mediaPaths = (media ?? [])
        .map((asset) => asset.storage_path)
        .filter((path): path is string => Boolean(path));
      if (mediaPaths.length > 0) {
        const { error: storageError } = await supabase.storage.from("media").remove(mediaPaths);
        if (storageError) throw storageError;
      }

      const { error } = await db.rpc("delete_client_workspace", {
        _workspace_id: workspace.id,
        _confirmation: confirmation,
      });
      if (error) throw error;
      return true;
    },
    onSuccess: (deleted) => {
      if (!deleted) return;
      toast.success("Client permanently deleted.");
      onDeleted();
    },
    onError: (e: unknown) => {
      const message = e instanceof Error ? e.message : "Could not delete client.";
      toast.error(clientDeleteMessage(message));
    },
  });

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex min-h-11 items-center gap-3 rounded-xl border border-border p-3 sm:col-span-2">
          <input
            type="checkbox"
            checked={businessNameOnly}
            onChange={(event) => setBusinessNameOnly(event.target.checked)}
          />
          <span className="text-sm">
            Show the business name in the client portal instead of the person’s name
          </span>
        </label>
        <Field label="Access tier">
          <select
            value={tier}
            onChange={(e) => setTier(e.target.value as ClientAccessTier)}
            className={inputCls}
          >
            <option value="project_client">Project Client — profile + invoices only</option>
            <option value="growth_90">Growth (90 days) — review + brand voice</option>
            <option value="retainer_full">Tier 3 — Full access, client managed</option>
            <option value="social_management">Tier 4 — Full access + Social Manager</option>
            <option value="wedding_client">Layer 5 — Wedding portal only</option>
          </select>
        </Field>
        <Field label="Account status">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as AccountStatus)}
            className={inputCls}
          >
            <option value="pending">Pending — awaiting activation</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended — read-only</option>
            <option value="expired">Expired — falls back to project tier</option>
            <option value="archived">Archived</option>
          </select>
        </Field>
      </div>

      {tier === "wedding_client" && isOwner && (
        <div className="space-y-4 rounded-2xl border border-primary/25 bg-primary/[0.06] p-4">
          <div>
            <p className="text-sm font-semibold text-foreground">Wedding portal</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Activate only after the deposit is accepted. Activation reveals the Creative Strategy
              Meeting, contracts, and payments.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Couple / client display name">
              <input
                value={weddingDisplayName}
                maxLength={120}
                onChange={(e) => setWeddingDisplayName(e.target.value)}
                placeholder="Jean & Alex"
                className={inputCls}
              />
            </Field>
            <Field label="Wedding theme">
              <select
                value={weddingTheme}
                onChange={(e) => setWeddingTheme(e.target.value)}
                className={inputCls}
              >
                <option value="olive">Olive green & white</option>
                <option value="gold">Gold & white</option>
              </select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Wedding date">
              <input
                type="date"
                value={weddingDate}
                onChange={(e) => setWeddingDate(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Wedding stage">
              <select
                value={weddingStage}
                onChange={(e) => setWeddingStage(e.target.value)}
                className={inputCls}
              >
                <option value="">Not set</option>
                {WEDDING_STAGES.map((stage) => (
                  <option key={stage.value} value={stage.value}>
                    {stage.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Venue name">
              <input
                value={weddingVenue}
                maxLength={160}
                onChange={(e) => setWeddingVenue(e.target.value)}
                placeholder="The Ringling Museum"
                className={inputCls}
              />
            </Field>
            <Field label="City">
              <input
                value={weddingCity}
                maxLength={120}
                onChange={(e) => setWeddingCity(e.target.value)}
                placeholder="Sarasota"
                className={inputCls}
              />
            </Field>
            <Field label="State">
              <input
                value={weddingState}
                maxLength={120}
                onChange={(e) => setWeddingState(e.target.value)}
                placeholder="Florida"
                className={inputCls}
              />
            </Field>
            <Field label="Creative Strategy Meeting date & time (optional)">
              <input
                type="datetime-local"
                value={weddingMeetingAt}
                onChange={(e) => setWeddingMeetingAt(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Full location or address (optional)">
            <input
              value={weddingLocation}
              maxLength={400}
              onChange={(e) => setWeddingLocation(e.target.value)}
              placeholder="5401 Bay Shore Rd, Sarasota, Florida"
              className={inputCls}
            />
          </Field>
          <Field label="Short welcome message (optional)">
            <textarea
              value={weddingWelcome}
              maxLength={600}
              rows={3}
              onChange={(e) => setWeddingWelcome(e.target.value)}
              placeholder="We can't wait for October."
              className={inputCls}
            />
          </Field>
          <Field label="Creative strategy scheduling link (https)">
            <input
              value={weddingSchedulingUrl}
              onChange={(e) => setWeddingSchedulingUrl(e.target.value)}
              placeholder="https://calendly.com/dreamwave/strategy"
              className={inputCls}
            />
          </Field>
          <p className="text-xs text-muted-foreground">
            Portal status:{" "}
            {status === "active"
              ? "Active — private wedding experience is open."
              : "Awaiting activation — the couple sees the private welcome screen only."}
          </p>
          <button
            type="button"
            disabled={toggleWeddingPortal.isPending}
            onClick={() => toggleWeddingPortal.mutate()}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-60",
              status === "active"
                ? "bg-success/15 text-success ring-1 ring-success/30"
                : "bg-primary text-primary-foreground",
            )}
          >
            {toggleWeddingPortal.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : status === "active" ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            {toggleWeddingPortal.isPending
              ? "Updating…"
              : status === "active"
                ? "Deactivate wedding portal"
                : "Accept deposit & activate portal"}
          </button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Agreement term">
          <select
            value={term}
            onChange={(e) => setTerm(e.target.value as AgreementTerm | "")}
            className={inputCls}
          >
            <option value="">—</option>
            <option value="one_time">One-time</option>
            <option value="90_day">90 days</option>
            <option value="6_month">6 months</option>
            <option value="12_month">12 months</option>
          </select>
        </Field>
        <Field label="Starts">
          <input
            type="date"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="Expires">
          <input
            type="date"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            className={inputCls}
          />
        </Field>
      </div>

      <Field label="Internal notes (staff only)">
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          className={cn(inputCls, "font-normal")}
          placeholder="Context, upgrade path, renewal notes…"
        />
      </Field>

      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <button
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-[var(--shadow-glow)] hover:brightness-110 disabled:opacity-60"
        >
          {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Save access
        </button>
        {workspace.status !== "archived" && (
          <button
            onClick={() => {
              if (confirm(`Archive ${workspace.name}? Members lose access.`))
                setLegacyStatus.mutate("archived");
            }}
            disabled={setLegacyStatus.isPending}
            className="inline-flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive hover:bg-destructive/20 disabled:opacity-50"
          >
            <Archive className="h-3.5 w-3.5" /> Archive
          </button>
        )}
        {workspace.status === "archived" && (
          <button
            onClick={() => setLegacyStatus.mutate("active")}
            disabled={setLegacyStatus.isPending}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface/60 px-3 py-2 text-xs text-foreground hover:bg-elevated disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" /> Restore
          </button>
        )}
        {workspace.status === "active" && (
          <button
            onClick={() => setLegacyStatus.mutate("paused")}
            disabled={setLegacyStatus.isPending}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface/60 px-3 py-2 text-xs text-foreground hover:bg-elevated disabled:opacity-50"
          >
            <Pause className="h-3.5 w-3.5" /> Pause workspace
          </button>
        )}
        {isOwner && (
          <button
            onClick={() => deleteWorkspace.mutate()}
            disabled={deleteWorkspace.isPending}
            className="inline-flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive hover:bg-destructive/20 disabled:opacity-60"
          >
            {deleteWorkspace.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            Delete client
          </button>
        )}
      </div>
    </div>
  );
}

function clientDeleteMessage(message: string) {
  if (message.includes("owner_required"))
    return "Only the WaveOS owner can permanently delete clients.";
  if (message.includes("confirmation_name_mismatch")) return "Client name did not match.";
  if (message.includes("client_not_found")) return "This client no longer exists.";
  return message;
}

// ─── Deliveries tab ───────────────────────────────────────────────────────

function DeliveriesTab({ workspaceId }: { workspaceId: string }) {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const q = useQuery({
    queryKey: ["client-deliveries", workspaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_deliveries")
        .select("id,title,description,kind,url,delivered_at,is_pinned")
        .eq("workspace_id", workspaceId)
        .order("delivered_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("client_deliveries").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["client-deliveries", workspaceId] });
      qc.invalidateQueries({ queryKey: ["your-content", workspaceId] });
      qc.invalidateQueries({ queryKey: ["layer1", "deliveries", workspaceId] });
      toast.success("Delivery removed.");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed."),
  });

  const notifyRevisions = useMutation({
    mutationFn: async (deliveryId: string) => {
      const { data, error } = await db.rpc("notify_delivery_revisions_updated", {
        _delivery_id: deliveryId,
      });
      if (error) throw error;
      const inApp = typeof data === "number" ? data : 0;
      if (inApp < 0) return { locked: true, inApp: 0, email: { sent: 0 } };
      const delivery = q.data?.find((item) => item.id === deliveryId);
      const email = await tryEmail(() =>
        sendWorkspaceEmail({
          workspaceId,
          event: "revisions_updated",
          title: delivery?.title ?? "Your content",
          url: delivery?.url,
        }),
      );
      return { locked: false, inApp, email };
    },
    onSuccess: ({ locked, inApp: recipientCount, email }) => {
      if (locked) {
        toast.success("Revisions saved. Client access will unlock after the invoice is paid.");
        return;
      }
      toast.success(
        email.sent
          ? `Revision update emailed to ${email.sent} client member${email.sent === 1 ? "" : "s"}.`
          : recipientCount === 1
            ? "Revision notification sent to 1 client member."
            : `Revision notification sent to ${recipientCount} client members.`,
      );
    },
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? e.message : "Could not notify the client."),
  });

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button
          onClick={() => setShowForm((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:brightness-110"
        >
          <Plus className="h-3.5 w-3.5" /> Add delivery
        </button>
      </div>
      {showForm && <DeliveryForm workspaceId={workspaceId} onDone={() => setShowForm(false)} />}
      {q.isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No deliveries yet.</p>
      ) : (
        <ul className="space-y-2">
          {q.data!.map((d) => (
            <li
              key={d.id}
              className="flex items-start justify-between gap-3 rounded-lg border border-border/60 bg-surface/40 p-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{d.title}</span>
                  <span className="rounded-md bg-elevated px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                    {d.kind}
                  </span>
                </div>
                {d.description && (
                  <p className="mt-1 text-xs text-muted-foreground">{d.description}</p>
                )}
                <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <span>{new Date(d.delivered_at).toLocaleDateString()}</span>
                  <a
                    href={d.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" /> Open link
                  </a>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => notifyRevisions.mutate(d.id)}
                  disabled={notifyRevisions.isPending}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-primary/30 px-2.5 py-1.5 text-xs text-primary hover:bg-primary/10 disabled:opacity-50"
                  title="Notify this client that revisions are updated"
                >
                  <BellRing className="h-3.5 w-3.5" /> Revisions updated
                </button>
                <button
                  onClick={() => confirm("Remove this delivery?") && del.mutate(d.id)}
                  aria-label={`Remove delivery ${d.title}`}
                  className="rounded-md p-1.5 text-destructive hover:bg-destructive/15"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DeliveryForm({ workspaceId, onDone }: { workspaceId: string; onDone: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<DeliveryKind>("link");

  const create = useMutation({
    mutationFn: async () => {
      const trimmed = url.trim();
      if (!isValidHttpsUrl(trimmed)) throw new Error(URL_VALIDATION_MESSAGE);
      const { data: auth } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("client_deliveries")
        .insert({
          workspace_id: workspaceId,
          title: title.trim(),
          url: trimmed,
          description: description.trim() || null,
          kind,
          created_by: auth.user?.id ?? null,
        })
        .select("id")
        .single();
      if (error) {
        if (error.message.includes("client_deliveries_url_https")) {
          throw new Error(URL_VALIDATION_MESSAGE);
        }
        throw error;
      }
      const access = await db.rpc("delivery_access_unlocked", { _delivery_id: data.id });
      if (access.error) return "unconfirmed" as const;
      if (access.data === true) {
        await tryEmail(() =>
          sendWorkspaceEmail({
            workspaceId,
            event: "content_added",
            title: title.trim(),
            url: trimmed,
          }),
        );
      }
      return access.data === true ? "unlocked" as const : "locked" as const;
    },
    onSuccess: (access) => {
      qc.invalidateQueries({ queryKey: ["client-deliveries", workspaceId] });
      qc.invalidateQueries({ queryKey: ["your-content", workspaceId] });
      qc.invalidateQueries({ queryKey: ["layer1", "deliveries", workspaceId] });
      if (access === "unconfirmed")
        toast.warning("Delivery added. Access could not be confirmed, so no email was sent.");
      else toast.success(access === "locked" ? "Delivery added and locked until the invoice is paid." : "Delivery added.");
      onDone();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed."),
  });

  const urlValid = isValidHttpsUrl(url);
  const canSubmit = title.trim().length > 0 && urlValid;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) create.mutate();
      }}
      className="space-y-3 rounded-lg border border-dashed border-border bg-surface/40 p-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={inputCls}
            placeholder="July Photo Shoot"
          />
        </Field>
        <Field label="Kind">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as DeliveryKind)}
            className={inputCls}
          >
            {(
              [
                "photos",
                "videos",
                "reels",
                "graphics",
                "documents",
                "link",
                "other",
              ] as DeliveryKind[]
            ).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="URL">
        <input
          required
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className={inputCls}
          placeholder="https://drive.google.com/…"
        />
        {url.trim() && !urlValid && (
          <p className="mt-1 text-xs text-destructive">{URL_VALIDATION_MESSAGE}</p>
        )}
      </Field>
      <Field label="Description (optional)">
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          className={inputCls}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onDone}
          className="rounded-lg border border-border bg-surface/60 px-3 py-1.5 text-xs text-foreground hover:bg-elevated"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!canSubmit || create.isPending}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
        >
          {create.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Save
        </button>
      </div>
    </form>
  );
}

// ─── External contracts tab ───────────────────────────────────────────────

function ContractsTab({ workspaceId, clientLabel }: { workspaceId: string; clientLabel: string }) {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(true);
  const [creationMode, setCreationMode] = useState<"external" | "template">("template");
  const [editingDraft, setEditingDraft] = useState<ContractRow | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [hostedUrl, setHostedUrl] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["client-contracts", workspaceId] }),
      qc.invalidateQueries({ queryKey: ["layer1", "contracts", workspaceId] }),
    ]);
  const q = useQuery({
    queryKey: ["client-contracts", workspaceId],
    queryFn: async (): Promise<ContractRow[]> => {
      const legacyColumns =
        "id,title,description,provider,hosted_url,status,sent_at,signed_at,expires_at,signer_name,signer_email,published_at,provider_document_id,source_template_id,source_template_version";
      const { data, error } = await db
        .from("client_contracts")
        .select(`${legacyColumns},contract_data`)
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false });
      if (error && error.message?.includes("contract_data")) {
        const fallback = await db
          .from("client_contracts")
          .select(legacyColumns)
          .eq("workspace_id", workspaceId)
          .order("created_at", { ascending: false });
        if (fallback.error) throw fallback.error;
        return (fallback.data ?? []).map((row: ContractRow) => ({ ...row, contract_data: {} }));
      }
      if (error) throw error;
      return data ?? [];
    },
  });
  const create = useMutation({
    mutationFn: async () => {
      const url = normalizeHttpsUrl(hostedUrl);
      if (!isValidHttpsUrl(url)) throw new Error(URL_VALIDATION_MESSAGE);
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error("Your session expired. Please sign in again.");
      const { data, error } = await db
        .from("client_contracts")
        .insert({
          workspace_id: workspaceId,
          title: title.trim(),
          description: description.trim() || null,
          provider: url.includes("bloom.io") ? "bloom" : "other",
          hosted_url: url,
          status: "sent",
          sent_at: new Date().toISOString(),
          published_at: new Date().toISOString(),
          expires_at: dateInputToIso(expiresAt),
          created_by: auth.user.id,
        })
        .select("id")
        .single();
      if (error) throw error;
      await tryEmail(() =>
        sendWorkspaceEmail({
          workspaceId,
          event: "contract_ready",
          title: title.trim(),
          status: "sent",
          url,
        }),
      );
      return data;
    },
    onSuccess: async () => {
      setTitle("");
      setDescription("");
      setHostedUrl("");
      setExpiresAt("");
      setCreationMode("template");
      setShowForm(false);
      await refresh();
      toast.success("Contract link added.");
    },
    onError: (error: unknown) => toast.error(readableError(error, "Could not add contract.")),
  });
  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: ContractStatus }) => {
      const { error } = await db
        .from("client_contracts")
        .update({
          status,
          signed_at: status === "signed" ? new Date().toISOString() : null,
        })
        .eq("id", id)
        .eq("workspace_id", workspaceId);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: (error: unknown) =>
      toast.error(readableError(error, "Could not update the contract.")),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db
        .from("client_contracts")
        .delete()
        .eq("id", id)
        .eq("workspace_id", workspaceId);
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Contract removed.");
    },
    onError: (error: unknown) =>
      toast.error(readableError(error, "Could not remove the contract.")),
  });
  const inputCls =
    "min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary";

  return (
    <div className="space-y-3">
      {q.isSuccess && <ContractExportTools key={workspaceId} contracts={q.data ?? []} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Choose a template, complete its required details, then review and send it in SignWell.
        </p>
        <button
          type="button"
          onClick={() => {
            setEditingDraft(null);
            setShowForm((value) => !value);
          }}
          className="inline-flex min-h-12 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
        >
          {showForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          {showForm ? "Hide new contract" : "New contract"}
        </button>
      </div>
      {showForm && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCreationMode("template")}
            className={cn(
              "min-h-11 rounded-lg border px-3 text-sm",
              creationMode === "template" ? "border-primary bg-primary/10" : "border-border",
            )}
          >
            Contract template
          </button>
          <button
            type="button"
            onClick={() => setCreationMode("external")}
            className={cn(
              "min-h-11 rounded-lg border px-3 text-sm",
              creationMode === "external" ? "border-primary bg-primary/10" : "border-border",
            )}
          >
            External signing link
          </button>
        </div>
      )}
      {(editingDraft || (showForm && creationMode === "template")) && (
        <ContractBuilder
          key={editingDraft?.id ?? `new-${workspaceId}`}
          workspaceId={workspaceId}
          clientLabel={clientLabel}
          draft={editingDraft}
          onDone={async () => {
            setEditingDraft(null);
            setShowForm(false);
            await refresh();
          }}
        />
      )}
      {showForm && creationMode === "external" && !editingDraft && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
          className="grid gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4 sm:grid-cols-2"
        >
          <Field label="Contract title">
            <input
              required
              minLength={2}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Media services agreement"
              className={inputCls}
            />
          </Field>
          <Field label="Contract link">
            <input
              required
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              value={hostedUrl}
              onChange={(event) => setHostedUrl(event.target.value)}
              onBlur={() => setHostedUrl(normalizeHttpsUrl(hostedUrl))}
              placeholder="bloom.io/your-contract"
              className={inputCls}
            />
            {hostedUrl && !isValidHttpsUrl(normalizeHttpsUrl(hostedUrl)) && (
              <p className="mt-1 text-xs text-destructive">{URL_VALIDATION_MESSAGE}</p>
            )}
          </Field>
          <Field label="Description">
            <textarea
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional client note"
              className={inputCls}
            />
          </Field>
          <Field label="Expires">
            <input
              type="date"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
              className={inputCls}
            />
          </Field>
          <button
            type="submit"
            disabled={create.isPending || title.trim().length < 2 || !hostedUrl.trim()}
            className="min-h-12 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50 sm:col-span-2"
          >
            {create.isPending ? "Saving…" : "Add contract link"}
          </button>
        </form>
      )}
      {q.isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : q.isError ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <p className="text-sm font-medium text-destructive">Contracts could not be loaded.</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {readableError(q.error, "Please try again.")}
          </p>
          <button
            type="button"
            onClick={() => q.refetch()}
            className="mt-2 min-h-10 rounded-lg border border-border px-3 text-xs font-semibold"
          >
            Try again
          </button>
        </div>
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No contracts yet.</p>
      ) : (
        <ul className="space-y-2">
          {q.data?.map((contract) => (
            <li
              key={contract.id}
              className="flex flex-col gap-3 rounded-xl border border-border/60 bg-surface/40 p-3 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{contract.title}</p>
                {contract.description && (
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    {contract.description}
                  </p>
                )}
                {contract.hosted_url && (
                  <a
                    href={contract.hosted_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-primary"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open {contract.provider === "bloom" ? "in Bloom" : "contract"}
                  </a>
                )}
                {!contract.hosted_url && contract.status === "draft" && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Private template draft · no signing link sent
                  </p>
                )}
                <div className="mt-2">
                  <ContractSigningActions contract={contract} onChanged={refresh} />
                </div>
              </div>
              <div className="flex items-center gap-2">
                {contract.status === "draft" && !contract.hosted_url && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDraft(contract);
                      setShowForm(false);
                    }}
                    className="min-h-10 rounded-lg border border-border px-3 text-xs font-semibold hover:border-primary/40"
                  >
                    {!contract.signer_name || !contract.signer_email
                      ? "Complete details"
                      : "Edit details"}
                  </button>
                )}
                <select aria-label={`Status for ${contract.title}`}
                  value={contract.status}
                  disabled={
                    contract.provider === "signwell" ||
                    (contract.status === "draft" && !contract.hosted_url)
                  }
                  onChange={(event) =>
                    updateStatus.mutate({
                      id: contract.id,
                      status: event.target.value as ContractStatus,
                    })
                  }
                  className="min-h-10 rounded-lg border border-border bg-background px-2 text-xs capitalize disabled:opacity-60"
                >
                  {(
                    [
                      "draft",
                      "sent",
                      "viewed",
                      "signed",
                      "declined",
                      "expired",
                      "void",
                    ] as ContractStatus[]
                  ).map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
                <button aria-label={`Remove contract ${contract.title}`}
                  type="button"
                  onClick={() =>
                    confirm("Remove this contract link?") && remove.mutate(contract.id)
                  }
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Invoices tab ─────────────────────────────────────────────────────────

function InvoicesTab({
  workspaceId,
  clientName,
  focusInvoiceId,
}: {
  workspaceId: string;
  clientName?: string | null;
  focusInvoiceId?: string;
}) {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<InvoiceListItem | null>(null);
  const [mobileInvoiceFilter, setMobileInvoiceFilter] = useState("all");
  const closeForm = () => {
    setShowForm(false);
    setEditingInvoice(null);
  };
  const refreshInvoices = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["client-invoices", workspaceId] }),
      qc.invalidateQueries({ queryKey: ["layer1", "invoices", workspaceId] }),
      qc.invalidateQueries({ queryKey: ["wedding", "invoices", workspaceId] }),
    ]);
  const q = useQuery({
    queryKey: ["client-invoices", workspaceId],
    queryFn: async () => {
      const invoiceColumns =
        "id,number,description,amount_cents,currency,status,hosted_url,issued_at,due_at,paid_at,amount_paid_cents,payment_plan,billing_month,published_at,subtotal_cents,discount_type,discount_value,service_fee_percent,service_fee_cents,processing_fee_at_checkout,checkout_payment_type,checkout_payment_cents,delivery_lock_enabled,payment_provider,provider_payment_id";
      const { data, error } = await supabase
        .from("client_invoices")
        .select(`${invoiceColumns},line_items`)
        .eq("workspace_id", workspaceId)
        .order("issued_at", { ascending: false });
      if (
        error &&
        (error.code === "42703" ||
          error.code === "PGRST204" ||
          error.message.includes("line_items"))
      ) {
        const fallback = await supabase
          .from("client_invoices")
          .select(invoiceColumns)
          .eq("workspace_id", workspaceId)
          .order("issued_at", { ascending: false });
        if (fallback.error) throw fallback.error;
        return (fallback.data ?? []).map((row) => ({
          ...row,
          line_items: [],
        })) as InvoiceListItem[];
      }
      if (error) throw error;
      return (data ?? []) as InvoiceListItem[];
    },
  });

  useEffect(() => {
    if (!focusInvoiceId || !q.data) return;
    setMobileInvoiceFilter("all");
    const frame = requestAnimationFrame(() =>
      document.getElementById(`client-invoice-${focusInvoiceId}`)?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [focusInvoiceId, q.data]);

  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("client_invoices")
        .delete()
        .eq("id", id)
        .eq("workspace_id", workspaceId);
      if (error) throw error;
    },
    onSuccess: async (_, id) => {
      if (editingInvoice?.id === id) closeForm();
      await refreshInvoices();
      toast.success("Invoice removed.");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed."),
  });

  const updateDeliveryLock = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      const { error } = await supabase
        .from("client_invoices")
        .update({ delivery_lock_enabled: enabled })
        .eq("id", id)
        .eq("workspace_id", workspaceId);
      if (error) throw error;
      return { id, enabled };
    },
    onSuccess: async ({ enabled }) => {
      await refreshInvoices();
      toast.success(
        enabled
          ? "Invoice lock is on for new and revised deliveries."
          : "Invoice lock is off. Associated deliveries are available now.",
      );
    },
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? e.message : "Could not update the invoice lock."),
  });

  return (
    <div className="space-y-3">
      {q.isSuccess && (
        <div className="hidden sm:block">
          <InvoiceDocumentTools
            key={`doc-${workspaceId}`}
            invoices={q.data ?? []}
            clientName={clientName ?? null}
          />
        </div>
      )}
      {!showForm && <div className="grid grid-cols-2 gap-3 sm:hidden">
        <Button className="min-h-20 flex-col gap-2 rounded-xl" onClick={() => { setEditingInvoice(null); setShowForm(true); }}><Plus /> Create Invoice</Button>
        {[{key:"draft",label:"View Drafts"},{key:"outstanding",label:"Outstanding"},{key:"paid",label:"Paid"}].map(({key,label}) => <Button key={key} variant="outline" aria-pressed={mobileInvoiceFilter === key} className={cn("min-h-20 flex-col gap-2 rounded-xl", mobileInvoiceFilter === key && "border-primary bg-primary/10")} onClick={() => setMobileInvoiceFilter((value) => value === key ? "all" : key)}><Eye />{label}</Button>)}
      </div>}
      {q.isSuccess && (
        <div className="hidden sm:block">
          <InvoiceExportTools key={workspaceId} invoices={q.data ?? []} />
        </div>
      )}
      <div className="hidden justify-end sm:flex">
        <button
          onClick={() => {
            if (showForm && !editingInvoice) {
              closeForm();
              return;
            }
            setEditingInvoice(null);
            setShowForm(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:brightness-110"
        >
          {showForm && !editingInvoice ? (
            <>
              <X className="h-3.5 w-3.5" /> Cancel new invoice
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" /> Add invoice
            </>
          )}
        </button>
      </div>
      {showForm && (
        <InvoiceForm
          key={editingInvoice?.id ?? "new-invoice"}
          workspaceId={workspaceId}
          invoice={editingInvoice}
          onDone={closeForm}
        />
      )}
      {q.isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No invoices yet.</p>
      ) : (
        <ul className="space-y-2">
          {(q.data ?? []).map((i) => (
            <li
              key={i.id}
              id={`client-invoice-${i.id}`}
              tabIndex={-1}
              className={cn("flex flex-col items-stretch justify-between gap-3 rounded-lg border border-border/60 bg-surface/40 p-3 sm:flex-row sm:items-start", mobileInvoiceFilter !== "all" && (mobileInvoiceFilter === "outstanding" ? !["sent","unpaid","overdue","deposit"].includes(i.status) : i.status !== mobileInvoiceFilter) && "hidden sm:flex")}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground">
                    {i.number || "Invoice"}
                  </span>
                  <InvoiceStatusBadge
                    status={i.status}
                    partial={
                      (i.amount_paid_cents ?? 0) > 0 && i.amount_paid_cents! < (i.amount_cents ?? 0)
                    }
                  />
                </div>
                <PaymentProgress invoice={i} />
                {i.description && (
                  <p className="mt-1 text-xs text-muted-foreground">{i.description}</p>
                )}
                {invoiceItemsFromJson(i.line_items).length > 0 && (
                  <ul className="mt-2 space-y-1 border-l border-border/60 pl-2">
                    {invoiceItemsFromJson(i.line_items).map((item, index) => (
                      <li key={index} className="text-[11px] text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {item.title ?? item.description}
                        </span>
                        {item.title && <span> — {item.description}</span>}
                        <span className="ml-1 whitespace-nowrap">
                          {item.quantity} ×{" "}
                          {(item.unitCents / 100).toLocaleString("en-US", {
                            style: "currency",
                            currency: i.currency,
                          })}{" "}
                          ={" "}
                          <span className="font-medium text-foreground">
                            {((item.quantity * item.unitCents) / 100).toLocaleString("en-US", {
                              style: "currency",
                              currency: i.currency,
                            })}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                  {i.amount_cents !== null && (
                    <span className="font-medium text-foreground">
                      {(i.amount_cents / 100).toLocaleString("en-US", {
                        style: "currency",
                        currency: i.currency,
                      })}
                    </span>
                  )}
                  <span>Issued {new Date(i.issued_at).toLocaleDateString()}</span>
                  {i.status === "paid" && i.payment_provider?.startsWith("manual_") && (
                    <span className="capitalize">Paid via {i.payment_provider.replace("manual_", "").replaceAll("_", " / ")}</span>
                  )}
                  {i.due_at && <span>Due {new Date(i.due_at).toLocaleDateString()}</span>}
                  {i.hosted_url && (
                    <a
                      href={i.hosted_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" /> Open
                    </a>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <div
                  className="mr-1 flex min-h-11 items-center gap-2 rounded-lg border border-border/60 px-2.5 text-xs text-muted-foreground"
                  title="Lock deliveries created or revised while this invoice is unpaid"
                >
                  <Switch
                    checked={i.delivery_lock_enabled}
                    disabled={updateDeliveryLock.isPending}
                    onCheckedChange={(enabled) => updateDeliveryLock.mutate({ id: i.id, enabled })}
                    aria-label={`${i.number || "Invoice"} delivery lock`}
                  />
                  <span className="whitespace-nowrap">
                    Delivery lock {i.delivery_lock_enabled ? "on" : "off"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingInvoice(i);
                    setShowForm(true);
                  }}
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-primary hover:bg-primary/15 sm:h-9 sm:w-9"
                  aria-label={`Edit ${i.number || "invoice"}`}
                  title="Edit invoice"
                >
                  <Pencil className="h-4 w-4" />
                </button>

                <button
                  onClick={() => confirm("Remove this invoice?") && del.mutate(i.id)}
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-destructive hover:bg-destructive/15 sm:h-9 sm:w-9"
                  aria-label={`Remove ${i.number || "invoice"}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function InvoiceStatusBadge({
  status,
  partial = false,
}: {
  status: InvoiceStatus;
  partial?: boolean;
}) {
  const tone: Record<InvoiceStatus, string> = {
    draft: "bg-elevated text-muted-foreground ring-border",
    sent: "bg-primary/12 text-primary ring-primary/30",
    paid: "bg-success/15 text-success ring-success/30",
    overdue: "bg-warning/15 text-warning ring-warning/30",
    void: "bg-muted/20 text-muted-foreground ring-border",
    deposit: "bg-primary/15 text-primary ring-primary/30",
    unpaid: "bg-warning/15 text-warning ring-warning/30",
  };
  return (
    <span
      className={cn(
        "rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider ring-1",
        tone[status],
      )}
    >
      {partial && ["unpaid", "sent", "deposit"].includes(status) ? "Partially paid" : status}
    </span>
  );
}

function dateInputToIso(value: string): string | null {
  return value ? `${value}T12:00:00.000Z` : null;
}

function InvoiceForm({
  workspaceId,
  invoice,
  onDone,
}: {
  workspaceId: string;
  invoice: InvoiceListItem | null;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const savedInvoice = useRef<{ id: string; number: string; publishedAt: string | null }>(null);
  const recordManualPayment = useServerFn(recordManualInvoicePayment);
  const [mobileStep, setMobileStep] = useState(0);
  const mobileSteps = ["Invoice", "Pricing", "Payment", "Preview", "Save"];
  const [number, setNumber] = useState(invoice?.number ?? "");
  const [description, setDescription] = useState(invoice?.description ?? "");
  const [items, setItems] = useState<DraftInvoiceItem[]>(() =>
    invoiceItemsFromJson(invoice?.line_items),
  );
  const [amount, setAmount] = useState(
    (invoice?.subtotal_cents ?? invoice?.amount_cents) === null ||
      (invoice?.subtotal_cents ?? invoice?.amount_cents) === undefined
      ? ""
      : ((invoice?.subtotal_cents ?? invoice?.amount_cents ?? 0) / 100).toFixed(2),
  );
  const [discountType, setDiscountType] = useState<InvoiceDiscountType>(
    invoice?.discount_type === "fixed" || invoice?.discount_type === "percentage"
      ? invoice.discount_type
      : "none",
  );
  const [discountValue, setDiscountValue] = useState(
    storedDiscountDisplay(invoice?.discount_type, invoice?.discount_value),
  );
  const [serviceFeeEnabled, setServiceFeeEnabled] = useState(
    invoice ? invoice.service_fee_percent > 0 : true,
  );
  const [paymentPlan, setPaymentPlan] = useState(invoice?.payment_plan ?? "one_time");
  const [checkoutPaymentAmount, setCheckoutPaymentAmount] = useState(
    invoice?.checkout_payment_cents == null
      ? invoice?.payment_plan === "deposit_balance" && invoice.amount_cents
        ? (Math.round(invoice.amount_cents / 2) / 100).toFixed(2)
        : ""
      : (invoice.checkout_payment_cents / 100).toFixed(2),
  );
  const [billingMonth, setBillingMonth] = useState(invoice?.billing_month?.slice(0, 7) ?? "");
  const [amountPaid, setAmountPaid] = useState(
    invoice?.amount_paid_cents == null ? "" : (invoice.amount_paid_cents / 100).toFixed(2),
  );
  const [currency, setCurrency] = useState(invoice?.currency ?? "USD");
  const [status, setStatus] = useState<InvoiceStatus>(invoice?.status ?? "unpaid");
  const [manualPaymentMethod, setManualPaymentMethod] = useState(
    invoice?.payment_provider?.startsWith("manual_")
      ? invoice.payment_provider.replace("manual_", "")
      : "",
  );
  const [manualPaymentReference, setManualPaymentReference] = useState(
    invoice?.payment_provider?.startsWith("manual_") ? (invoice.provider_payment_id ?? "") : "",
  );
  const [manualPaidDate, setManualPaidDate] = useState(
    invoice?.paid_at?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
  );
  const [hostedUrl, setHostedUrl] = useState(invoice?.hosted_url ?? "");
  const [issuedAt, setIssuedAt] = useState(
    invoice?.issued_at.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
  );
  const [dueAt, setDueAt] = useState(invoice?.due_at?.slice(0, 10) ?? "");
  const [autopayEnabled, setAutopayEnabled] = useState(false);
  const [autopayFrequency, setAutopayFrequency] = useState("one_time");
  const [autopayAt, setAutopayAt] = useState("");
  const autopayQ = useQuery({
    queryKey: ["invoice-autopay", invoice?.id],
    enabled: Boolean(invoice?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("invoice_autopay_schedules")
        .select("*")
        .eq("source_invoice_id", invoice!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  useEffect(() => {
    if (!autopayQ.data) return;
    setAutopayEnabled(autopayQ.data.enabled);
    setAutopayFrequency(autopayQ.data.frequency);
    setAutopayAt(isoToDateTimeLocal(autopayQ.data.charge_at, "America/New_York"));
  }, [autopayQ.data]);

  const save = useMutation({
    mutationFn: async () => {
      const trimmedUrl = hostedUrl.trim();
      if (trimmedUrl && !isValidHttpsUrl(trimmedUrl)) {
        throw new Error(URL_VALIDATION_MESSAGE);
      }
      if (!validInvoiceItems(items))
        throw new Error("Check the item titles, descriptions, quantities, and prices.");
      const subtotalCents = items.length
        ? invoiceItemTotal(items)
        : amount
          ? Math.round(parseFloat(amount) * 100)
          : null;
      if (subtotalCents === null || !Number.isSafeInteger(subtotalCents) || subtotalCents <= 0)
        throw new Error("Add a priced item or enter an invoice amount greater than zero.");
      const discount = invoiceDiscount({
        subtotalCents,
        type: discountType,
        value: Number(discountValue || 0),
      });
      const serviceFeeCents = serviceFeeEnabled ? invoiceServiceFeeCents(discount.totalCents) : 0;
      // New manual-pay invoices show the agreed amount in WaveOS and add the
      // fee only in Stripe Checkout. Existing invoices retain their recorded
      // model; automatic charges retain the legacy inclusive total.
      const processingFeeAtCheckout =
        serviceFeeEnabled && (invoice?.processing_fee_at_checkout ?? !autopayEnabled);
      const cents = discount.totalCents + (processingFeeAtCheckout ? 0 : serviceFeeCents);
      if (cents <= 0)
        throw new Error("The discount must leave an invoice total greater than zero.");
      let autopayChargeAt: string | null = null;
      if (autopayEnabled) {
        if (!autopayAt) throw new Error("Choose the automatic charge date and time.");
        autopayChargeAt = zonedDateTimeToIso(autopayAt, "America/New_York");
        if (new Date(autopayChargeAt).getTime() <= Date.now()) {
          throw new Error("Automatic charge time must be in the future.");
        }
      }
      const received =
        status === "paid" ? cents : amountPaid === "" ? null : Math.round(Number(amountPaid) * 100);
      const scheduledCents =
        checkoutPaymentType === "remaining"
          ? null
          : Math.round(Number(checkoutPaymentAmount) * 100);
      if (
        checkoutPaymentType !== "remaining" &&
        (scheduledCents == null ||
          !Number.isSafeInteger(scheduledCents) ||
          scheduledCents <= 0 ||
          scheduledCents > cents)
      ) {
        throw new Error(
          "Enter a scheduled payment greater than zero and no more than the invoice total.",
        );
      }
      const autopayAmountCents = autopayChargeAt
        ? autopayFrequency === "monthly"
          ? cents
          : nextInvoicePaymentCents({
              amountCents: cents,
              amountPaidCents: received ?? 0,
              paymentPlan,
              checkoutPaymentType,
              checkoutPaymentCents: scheduledCents,
            })
        : null;
      if (autopayAmountCents !== null && autopayAmountCents <= 0) {
        throw new Error(
          "There is nothing left to charge automatically on this invoice. Turn off automatic payments or adjust the amounts.",
        );
      }
      const effectiveStatus =
        status !== "void" && status !== "draft" && cents != null && cents > 0 && received === cents
          ? "paid"
          : status;
      const isStripePaid = invoice?.payment_provider === "stripe" && Boolean(invoice?.provider_payment_id);
      const manualPaid = effectiveStatus === "paid" && !isStripePaid;
      if (manualPaid && !manualPaymentMethod) {
        throw new Error("Choose how this manual payment was received.");
      }
      const manualPaidAt = manualPaid && manualPaidDate
        ? `${manualPaidDate}T12:00:00.000Z`
        : null;
      const invoiceId = invoice?.id ?? savedInvoice.current?.id;
      let invoiceNumber = number.trim() || savedInvoice.current?.number || "";
      if (!invoiceId && !invoiceNumber) {
        const generated = await supabase.rpc("next_invoice_number", { _workspace_id: workspaceId });
        if (generated.error) throw generated.error;
        if (!generated.data) throw new Error("Could not assign an invoice number.");
        invoiceNumber = generated.data;
      }
      const values = {
        number: invoiceNumber || null,
        description: description.trim() || null,
        amount_cents: cents,
        subtotal_cents: discount.subtotalCents,
        discount_type: discount.discountType,
        discount_value: discount.discountValue,
        service_fee_percent: serviceFeeEnabled ? DEFAULT_SERVICE_FEE_BASIS_POINTS : 0,
        service_fee_cents: serviceFeeCents,
        processing_fee_at_checkout: processingFeeAtCheckout,
        line_items: items as never,
        amount_paid_cents: received ?? 0,
        payment_plan: paymentPlan,
        checkout_payment_type: checkoutPaymentType,
        checkout_payment_cents: scheduledCents,
        billing_month: paymentPlan === "monthly_retainer" ? `${billingMonth}-01` : null,
        currency: currency.trim().toUpperCase(),
        status: effectiveStatus,
        published_at:
          effectiveStatus === "draft" ? null : (invoice?.published_at ?? savedInvoice.current?.publishedAt ?? new Date().toISOString()),
        hosted_url: trimmedUrl || null,
        issued_at: dateInputToIso(issuedAt)!,
        due_at: dateInputToIso(dueAt),
        paid_at: effectiveStatus === "paid"
          ? (manualPaidAt ?? invoice?.paid_at ?? new Date().toISOString())
          : null,
        payment_provider: manualPaid
          ? `manual_${manualPaymentMethod}`
          : (invoice?.payment_provider ?? "manual"),
        provider_payment_id: manualPaid
          ? (manualPaymentReference.trim() || null)
          : (invoice?.provider_payment_id ?? null),
      };

      let result: { data: { id: string } | null; error: { message: string; code?: string } | null };
      if (invoiceId) {
        result = await supabase
          .from("client_invoices")
          .update(values)
          .eq("id", invoiceId)
          .eq("workspace_id", workspaceId)
          .select("id")
          .single();
      } else {
        const { data: auth } = await supabase.auth.getUser();
        result = await supabase
          .from("client_invoices")
          .insert({
            workspace_id: workspaceId,
            ...values,
            created_by: auth.user?.id ?? null,
          })
          .select("id")
          .single();
      }
      const { data, error } = result;
      if (error) {
        if (
          (error.message.includes("line_items") || error.message.includes("published_at")) &&
          (error.code === "PGRST204" ||
            error.code === "42703" ||
            error.message.includes("schema cache"))
        ) {
          throw new Error(
            "Invoice items cannot be saved until the invoice line-items database migration is applied. Your draft is still on this screen.",
          );
        }
        if (error.message.includes("client_invoices_hosted_url_https")) {
          throw new Error(URL_VALIDATION_MESSAGE);
        }
        throw error;
      }
      if (!data?.id) throw new Error("The invoice changes were not saved. Please try again.");
      if (!invoice) {
        savedInvoice.current = { id: data.id, number: invoiceNumber, publishedAt: values.published_at };
      }
      if (manualPaid) {
        try {
          await recordManualPayment({
            data: {
              invoiceId: data.id,
              method: manualPaymentMethod as "cash" | "check" | "zelle" | "ach" | "venmo_cashapp" | "card_other" | "other",
              reference: manualPaymentReference.trim() || undefined,
              paidAt: manualPaidAt ?? undefined,
            },
          });
        } catch {
          void qc.invalidateQueries({ queryKey: ["client-invoices", workspaceId] });
          throw new Error("Invoice saved. The payment ledger couldn’t be updated. Save again to retry.");
        }
      }
      if (autopayChargeAt && autopayAmountCents !== null) {
        const { data: auth } = await supabase.auth.getUser();
        const authorizationMatches =
          autopayQ.data?.amount_cents === autopayAmountCents &&
          autopayQ.data.currency.toUpperCase() === currency.trim().toUpperCase() &&
          autopayQ.data.frequency === autopayFrequency &&
          new Date(autopayQ.data.charge_at).getTime() === new Date(autopayChargeAt).getTime();
        const authorizationChanged = Boolean(
          autopayQ.data?.stripe_payment_method_id && !authorizationMatches,
        );
        const schedule = {
          source_invoice_id: data.id,
          current_invoice_id: data.id,
          workspace_id: workspaceId,
          enabled: true,
          frequency: autopayFrequency,
          charge_at: autopayChargeAt,
          timezone: "America/New_York",
          amount_cents: autopayAmountCents,
          service_fee_percent:
            serviceFeeEnabled && !processingFeeAtCheckout ? DEFAULT_SERVICE_FEE_BASIS_POINTS : 0,
          service_fee_cents: serviceFeeEnabled && !processingFeeAtCheckout ? serviceFeeCents : 0,
          currency: currency.trim().toUpperCase(),
          description: description.trim() || invoiceNumber || "Dream Wave Media service",
          status:
            autopayQ.data?.stripe_payment_method_id && !authorizationChanged
              ? "active"
              : "pending_authorization",
          ...(authorizationChanged
            ? {
                stripe_payment_method_id: null,
                stripe_setup_session_id: null,
                authorized_at: null,
              }
            : {}),
          created_by: auth.user?.id ?? null,
        };
        const autoResult = await supabase
          .from("invoice_autopay_schedules")
          .upsert(schedule, { onConflict: "source_invoice_id" });
        if (autoResult.error) {
          void qc.invalidateQueries({ queryKey: ["client-invoices", workspaceId] });
          throw new Error("Invoice saved. The automatic payment schedule could not be confirmed. Save again to retry.");
        }
      } else if (invoice?.id) {
        const autoResult = await supabase
          .from("invoice_autopay_schedules")
          .update({
            enabled: false,
            status: "disabled",
            stripe_payment_method_id: null,
            stripe_setup_session_id: null,
            authorized_at: null,
          })
          .eq("source_invoice_id", invoice.id);
        if (autoResult.error) throw autoResult.error;
      }
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["client-invoices", workspaceId] }),
        qc.invalidateQueries({ queryKey: ["layer1", "invoices", workspaceId] }),
        qc.invalidateQueries({ queryKey: ["layer1", "autopay", workspaceId] }),
        qc.invalidateQueries({ queryKey: ["invoice-autopay", invoice?.id] }),
        qc.invalidateQueries({ queryKey: ["wedding", "invoices", workspaceId] }),
      ]);
      toast.success(invoice ? "Invoice updated." : "Invoice added.");
      onDone();
    },
    onError: (e: unknown) => toast.error(readableError(e, "Could not save the invoice.")),
  });

  const hostedUrlValid = !hostedUrl.trim() || isValidHttpsUrl(hostedUrl);
  const currencyValid = /^[A-Za-z]{3}$/.test(currency.trim());
  const subtotalAmount = items.length ? (invoiceItemTotal(items) / 100).toFixed(2) : amount;
  const discountValid =
    discountType === "none" ||
    (Number.isFinite(Number(discountValue)) &&
      Number(discountValue) >= 0 &&
      (discountType !== "percentage" || Number(discountValue) <= 100) &&
      (discountType !== "fixed" || Number(discountValue) < Number(subtotalAmount)));
  const previewDiscount = invoiceDiscount({
    subtotalCents: Math.max(0, Math.round(Number(subtotalAmount || 0) * 100)),
    type: discountType,
    value: Number(discountValue || 0),
  });
  const previewServiceFeeCents = serviceFeeEnabled
    ? invoiceServiceFeeCents(previewDiscount.totalCents)
    : 0;
  const previewProcessingFeeAtCheckout =
    serviceFeeEnabled && (invoice?.processing_fee_at_checkout ?? !autopayEnabled);
  const previewInvoiceCents =
    previewDiscount.totalCents + (previewProcessingFeeAtCheckout ? 0 : previewServiceFeeCents);
  const effectiveAmount = (previewInvoiceCents / 100).toFixed(2);
  const checkoutPaymentType =
    paymentPlan === "deposit_balance"
      ? "deposit"
      : paymentPlan === "installments"
        ? "fixed"
        : "remaining";
  const amountValid = items.length
    ? validInvoiceItems(items)
    : Number.isFinite(Number(amount)) && Number(amount) > 0;
  const paidValid =
    status === "paid" ||
    amountPaid === "" ||
    (effectiveAmount !== "" &&
      Number.isFinite(Number(amountPaid)) &&
      Number(amountPaid) >= 0 &&
      Number(amountPaid) <= Number(effectiveAmount));
  const checkoutPaymentValid =
    checkoutPaymentType === "remaining" ||
    (Number.isFinite(Number(checkoutPaymentAmount)) &&
      Number(checkoutPaymentAmount) > 0 &&
      Number(checkoutPaymentAmount) <= Number(effectiveAmount));
  const canSave =
    hostedUrlValid &&
    currencyValid &&
    amountValid &&
    discountValid &&
    previewDiscount.totalCents > 0 &&
    paidValid &&
    checkoutPaymentValid &&
    (!invoice || !autopayQ.isLoading) &&
    Boolean(issuedAt) &&
    (paymentPlan !== "monthly_retainer" || Boolean(billingMonth));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) save.mutate();
      }}
      className="space-y-3 rounded-lg border border-dashed border-border bg-surface/40 p-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-foreground">
            {invoice ? `Edit ${invoice.number || "invoice"}` : "New invoice"}
          </p>
          <p className="text-xs text-muted-foreground sm:hidden">You can leave this editor without saving.</p>
        </div>
        <button
          type="button"
          onClick={onDone}
          className="min-h-10 rounded-lg border border-border px-3 text-xs font-semibold sm:hidden"
        >
          Cancel
        </button>
      </div>
      <MobileWorkflowSteps steps={mobileSteps} step={mobileStep} onChange={setMobileStep} />
      <MobileWorkflowSection active={mobileStep === 0}>
      <div className="space-y-4 rounded-xl border border-primary/35 bg-primary/5 p-4">
        <div>
          <p className="text-sm font-semibold text-foreground">What is the client paying for?</p>
          <p className="mt-1 text-xs text-muted-foreground">
            For a custom or one-time invoice, description + amount is all you need. Saved services and invoice items are optional below.
          </p>
        </div>
        <Field label="Description">
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            placeholder="Example: 3-hour corporate seminar video coverage + 60–90 second highlight reel"
            className={inputCls}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={items.length ? "Amount (calculated from items)" : "Amount"}>
            <input
              aria-label="Invoice amount"
              type="number"
              min="0"
              step="0.01"
              value={subtotalAmount}
              readOnly={items.length > 0}
              onChange={(event) => setAmount(event.target.value)}
              className={inputCls}
              placeholder="1250.00"
            />
          </Field>
          <Field label="Currency">
            <input
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              maxLength={3}
              className={inputCls}
            />
          </Field>
        </div>
      </div>

      <details className="rounded-xl border border-border bg-background/40">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-foreground">
          Add saved services or invoice items <span className="font-normal text-muted-foreground">(optional)</span>
        </summary>
        <div className="space-y-3 border-t border-border p-3">
          <CatalogItemPicker
            currency={currency}
            onAdd={(item) => setItems((current) => [...current, item])}
          />
          <InvoiceItemPicker
            currency={currency}
            onAdd={(item) => setItems((current) => [...current, item])}
          />
        </div>
      </details>
      {items.length > 0 && (
        <div className="space-y-2 rounded-lg border border-border p-3">
          <p className="text-sm font-medium">Invoice items</p>
          {items.map((item, index) => (
            <div
              key={`${item.templateId ?? "manual"}-${index}`}
              className="space-y-2 rounded-lg border border-border/60 p-2"
            >
              <input
                aria-label={`Item ${index + 1} title`}
                value={item.title ?? ""}
                onChange={(e) =>
                  setItems((current) =>
                    current.map((row, i) =>
                      i === index ? { ...row, title: e.target.value } : row,
                    ),
                  )
                }
                placeholder="Item title"
                className={inputCls}
              />
              <div className="grid gap-2 sm:grid-cols-[1fr_80px_120px_auto]">
                <input
                  aria-label={`Item ${index + 1} description`}
                  value={item.description}
                  onChange={(e) =>
                    setItems((current) =>
                      current.map((row, i) =>
                        i === index ? { ...row, description: e.target.value } : row,
                      ),
                    )
                  }
                  className={inputCls}
                />
                <input
                  aria-label={`Item ${index + 1} quantity`}
                  type="number"
                  min="1"
                  step="1"
                  value={item.quantity}
                  onChange={(e) =>
                    setItems((current) =>
                      current.map((row, i) =>
                        i === index ? { ...row, quantity: Number(e.target.value) } : row,
                      ),
                    )
                  }
                  className={inputCls}
                />
                <input
                  aria-label={`Item ${index + 1} unit price`}
                  type="number"
                  min="0"
                  step="0.01"
                  value={(item.unitCents / 100).toFixed(2)}
                  onChange={(e) =>
                    setItems((current) =>
                      current.map((row, i) =>
                        i === index
                          ? { ...row, unitCents: Math.round(Number(e.target.value) * 100) }
                          : row,
                      ),
                    )
                  }
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => setItems((current) => current.filter((_, i) => i !== index))}
                  className="min-h-11 rounded-lg border border-border px-3 text-sm"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            Total updates automatically. Template item values are copied into this invoice.
          </p>
        </div>
      )}
      </MobileWorkflowSection>
      <MobileWorkflowSection active={mobileStep === 1}>
      <div className="flex flex-col gap-3 rounded-xl border border-primary/50 bg-primary/10 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-foreground">Service fee</p>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                serviceFeeEnabled
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {serviceFeeEnabled ? "On" : "Off"}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Add 2.9% at Stripe Checkout. The invoice keeps the agreed base amount.
          </p>
          {serviceFeeEnabled && (
            <p className="mt-1 text-xs font-medium text-primary">
              Checkout fee: {currency.toUpperCase()} {(previewServiceFeeCents / 100).toFixed(2)} ·
              card total {currency.toUpperCase()}{" "}
              {((previewDiscount.totalCents + previewServiceFeeCents) / 100).toFixed(2)}
            </p>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={serviceFeeEnabled}
          aria-label="Add 2.9% service fee"
          onClick={() => setServiceFeeEnabled((enabled) => !enabled)}
          className={`inline-flex min-h-11 min-w-36 items-center justify-center rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
            serviceFeeEnabled
              ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
              : "border-border bg-background text-foreground hover:border-primary/50 hover:text-primary"
          }`}
        >
          {serviceFeeEnabled ? "Fee on — remove" : "Fee off — add 2.9%"}
        </button>
      </div>
      </MobileWorkflowSection>
      <MobileWorkflowSection active={mobileStep === 1}>
      <div className="grid gap-3 sm:grid-cols-3">
        {invoice ? (
          <Field label="Number">
            <input
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              className={inputCls}
            />
          </Field>
        ) : (
          <div className="rounded-lg border border-border bg-background px-3 py-2">
            <p className="text-xs font-medium text-muted-foreground">Invoice number</p>
            <p className="mt-1 text-sm font-semibold text-foreground">Assigned automatically</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              WaveOS assigns the next agency invoice number when you save.
            </p>
          </div>
        )}
        <div className="rounded-lg border border-border bg-background px-3 py-2">
          <p className="text-xs font-medium text-muted-foreground">Subtotal</p>
          <p className="mt-1 text-sm font-semibold text-foreground">
            {currency.toUpperCase()} {subtotalAmount || "0.00"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Edit description and amount on the Invoice step.
          </p>
        </div>
        <div className="rounded-lg border border-border bg-background px-3 py-2">
          <p className="text-xs font-medium text-muted-foreground">Currency</p>
          <p className="mt-1 text-sm font-semibold text-foreground">{currency.toUpperCase()}</p>
          {!currencyValid && <p className="mt-1 text-xs text-destructive">Use a three-letter currency code.</p>}
        </div>
      </div>
      </MobileWorkflowSection>
      <MobileWorkflowSection active={mobileStep === 1}>
      <div className="grid gap-3 rounded-lg border border-border/70 bg-background/40 p-3 sm:grid-cols-2">
        <Field label="Discount">
          <select
            value={discountType}
            onChange={(event) => setDiscountType(event.target.value as InvoiceDiscountType)}
            className={inputCls}
          >
            <option value="none">No discount</option>
            <option value="fixed">Fixed amount</option>
            <option value="percentage">Percentage</option>
          </select>
        </Field>
        {discountType !== "none" && (
          <Field label={discountType === "fixed" ? "Discount amount" : "Discount percent"}>
            <input
              type="number" aria-label={discountType === "fixed" ? "Discount amount" : "Discount percent"}
              min="0"
              max={discountType === "percentage" ? "100" : subtotalAmount || undefined}
              step="0.01"
              value={discountValue}
              onChange={(event) => setDiscountValue(event.target.value)}
              className={inputCls}
              placeholder={discountType === "fixed" ? "100.00" : "10"}
            />
            {!discountValid && (
              <p className="mt-1 text-xs text-destructive">Enter a discount below the subtotal.</p>
            )}
          </Field>
        )}
        <div className="rounded-lg border border-border bg-surface/70 px-3 py-2">
          <p className="text-xs font-medium text-muted-foreground">Invoice total</p>
          <p className="mt-1 text-lg font-semibold text-foreground">
            {currency.toUpperCase()} {effectiveAmount}
          </p>
          {serviceFeeEnabled && (
            <p className="mt-1 text-xs text-muted-foreground">
              {previewProcessingFeeAtCheckout
                ? `Stripe adds ${currency.toUpperCase()} ${(previewServiceFeeCents / 100).toFixed(2)} when the client clicks Pay.`
                : `Includes ${currency.toUpperCase()} ${(previewServiceFeeCents / 100).toFixed(2)} service fee for this existing or automatic-payment invoice.`}
            </p>
          )}
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          Manual Stripe payments show the processing fee as a separate checkout line. Existing
          issued invoices and automatic charges keep their original recorded totals.
        </p>
      </div>
      </MobileWorkflowSection>
      <MobileWorkflowSection active={mobileStep === 2}>
      <div className="space-y-3 rounded-xl border border-border/70 bg-background/40 p-3">
        <div>
          <p className="text-sm font-semibold text-foreground">Client payment options</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Pay in full is always available. Turn on one scheduled-payment option if you want to
            offer the client more flexibility.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex min-h-24 flex-col justify-between rounded-xl border border-emerald-400/30 bg-emerald-500/5 p-3">
            <div>
              <p className="text-sm font-semibold text-foreground">Pay in full</p>
              <p className="mt-1 text-xs text-muted-foreground">Full remaining balance</p>
            </div>
            <span className="mt-3 w-fit rounded-full bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold uppercase text-emerald-400">
              Always on
            </span>
          </div>
          <PaymentOptionSwitch
            label="Deposit"
            description="Collect a deposit, then the balance."
            enabled={paymentPlan === "deposit_balance"}
            onToggle={() => {
              const enabled = paymentPlan !== "deposit_balance";
              setPaymentPlan(enabled ? "deposit_balance" : "one_time");
              setCheckoutPaymentAmount(
                enabled
                  ? checkoutPaymentAmount || (Number(effectiveAmount || 0) / 2).toFixed(2)
                  : "",
              );
            }}
          />
          <PaymentOptionSwitch
            label="Installment payments"
            description="Offer a fixed amount per payment."
            enabled={paymentPlan === "installments"}
            onToggle={() => {
              const enabled = paymentPlan !== "installments";
              setPaymentPlan(enabled ? "installments" : "one_time");
              setCheckoutPaymentAmount(
                enabled
                  ? checkoutPaymentAmount || (Number(effectiveAmount || 0) / 2).toFixed(2)
                  : "",
              );
            }}
          />
          <PaymentOptionSwitch
            label="Monthly retainer"
            description="Bill a set amount for a specific month."
            enabled={paymentPlan === "monthly_retainer"}
            onToggle={() => {
              const enabled = paymentPlan !== "monthly_retainer";
              setPaymentPlan(enabled ? "monthly_retainer" : "one_time");
              if (enabled) setCheckoutPaymentAmount("");
            }}
          />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Total received so far">
          <input
            type="number" aria-label="Total received so far"
            min="0"
            max={effectiveAmount || undefined}
            step="0.01"
            value={status === "paid" ? effectiveAmount : amountPaid}
            disabled={status === "paid"}
            onChange={(e) => setAmountPaid(e.target.value)}
            className={inputCls}
            placeholder="Enter confirmed payments"
          />
          {!paidValid && (
            <p className="text-xs text-destructive">
              Received amount must be between zero and the invoice total.
            </p>
          )}
          <button
            type="button"
            className="mt-1 text-xs text-primary"
            disabled={!effectiveAmount || status === "paid"}
            onClick={() =>
              setAmountPaid((Math.round((Number(effectiveAmount) * 100) / 2) / 100).toFixed(2))
            }
          >
            Set 50% received
          </button>
        </Field>
        {checkoutPaymentType !== "remaining" && (
          <Field
            label={checkoutPaymentType === "deposit" ? "Deposit amount" : "Fixed payment amount"}
          >
            <input
              type="number" aria-label={checkoutPaymentType === "deposit" ? "Deposit amount" : "Fixed payment amount"}
              min="0.01"
              max={effectiveAmount || undefined}
              step="0.01"
              value={checkoutPaymentAmount}
              onChange={(e) => setCheckoutPaymentAmount(e.target.value)}
              className={inputCls}
              placeholder={checkoutPaymentType === "deposit" ? "500.00" : "250.00"}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {checkoutPaymentType === "deposit"
                ? "After the first payment, the button collects the remaining balance."
                : "Each payment uses this amount; the final payment is reduced to the exact balance."}
            </p>
            {!checkoutPaymentValid && (
              <p className="mt-1 text-xs text-destructive">
                Enter an amount greater than zero and no more than the invoice total.
              </p>
            )}
          </Field>
        )}
        <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 sm:col-span-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">
            Stripe Checkout preview
          </p>
          <p className="mt-1 text-sm text-foreground">
            {checkoutPaymentType === "deposit"
              ? `Deposit · ${currency.toUpperCase()} ${checkoutPaymentAmount || "0.00"} due now, then the remaining balance.`
              : checkoutPaymentType === "fixed"
                ? `Installment · ${currency.toUpperCase()} ${checkoutPaymentAmount || "0.00"} per payment; the final payment adjusts to the exact balance.`
                : `Full balance · ${currency.toUpperCase()} ${Math.max(0, Number(effectiveAmount) - Number(amountPaid || 0)).toFixed(2)} due now.`}
          </p>
        </div>
        {paymentPlan === "monthly_retainer" && (
          <Field label="Billing month">
            <input
              type="month"
              required
              value={billingMonth}
              onChange={(e) => setBillingMonth(e.target.value)}
              className={inputCls}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              This option is saved on the invoice and can be changed later. Add one invoice per
              billing month so each retainer payment keeps its own receipt and history.
            </p>
          </Field>
        )}
      </div>
      <div className="space-y-3 rounded-lg border border-primary/25 bg-primary/5 p-3">
        <div className="flex min-h-12 items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-foreground">Automatic payments</p>
            <p className="mt-1 text-xs text-muted-foreground">
              The client must authorize their card before a scheduled charge.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Automatic payments"
            aria-checked={autopayEnabled}
            onClick={() => setAutopayEnabled((enabled) => !enabled)}
            className={cn(
              "inline-flex min-h-11 min-w-20 items-center justify-center rounded-full border px-3 text-xs font-semibold uppercase transition",
              autopayEnabled
                ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-300"
                : "border-border bg-background text-muted-foreground",
            )}
          >
            {autopayEnabled ? "On" : "Off"}
          </button>
        </div>
        {autopayEnabled && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Automatic charge type">
              <select
                value={autopayFrequency}
                onChange={(event) => setAutopayFrequency(event.target.value)}
                className={inputCls}
              >
                <option value="one_time">One-time fixed service</option>
                <option value="monthly">Monthly retainer</option>
              </select>
            </Field>
            <Field
              label={
                autopayFrequency === "monthly" ? "First monthly charge" : "Charge date and time"
              }
            >
              <input
                type="datetime-local"
                value={autopayAt}
                onChange={(event) => setAutopayAt(event.target.value)}
                className={inputCls}
                required
              />
            </Field>
            <p className="text-xs leading-5 text-muted-foreground sm:col-span-2">
              The client must authorize their card in Stripe before any automatic charge. Admins can
              edit this date until the charge is processed. Monthly retainers repeat on the same
              calendar day.
            </p>
            {autopayQ.data && (
              <p className="text-xs font-medium text-primary sm:col-span-2">
                Authorization status: {autopayQ.data.status.replaceAll("_", " ")}
              </p>
            )}
          </div>
        )}
      </div>
      </MobileWorkflowSection>
      <MobileWorkflowSection active={mobileStep === 4}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Status">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as InvoiceStatus)}
            className={inputCls}
          >
            {(
              ["deposit", "paid", "unpaid", "draft", "sent", "overdue", "void"] as InvoiceStatus[]
            ).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        {status === "paid" && !(invoice?.payment_provider === "stripe" && invoice?.provider_payment_id) && (
          <>
            <Field label="How was this paid?">
              <select value={manualPaymentMethod} onChange={(e)=>setManualPaymentMethod(e.target.value)} className={inputCls} required>
                <option value="">Choose payment method</option>
                <option value="cash">Cash</option>
                <option value="check">Check</option>
                <option value="zelle">Zelle</option>
                <option value="ach">ACH / bank transfer</option>
                <option value="venmo_cashapp">Venmo / Cash App</option>
                <option value="card_other">Card outside Stripe</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Payment date">
              <input type="date" value={manualPaidDate} onChange={(e)=>setManualPaidDate(e.target.value)} className={inputCls} required />
            </Field>
            <Field label="Reference / note (optional)">
              <input value={manualPaymentReference} onChange={(e)=>setManualPaymentReference(e.target.value)} className={inputCls} placeholder="Check #, Zelle name, confirmation…" />
            </Field>
          </>
        )}
        <Field label="Issued">
          <input
            type="date"
            value={issuedAt}
            onChange={(e) => setIssuedAt(e.target.value)}
            className={inputCls}
            required
          />
        </Field>
        <Field label="Due">
          <input
            type="date"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
            className={inputCls}
          />
        </Field>
      </div>
      <Field label="Hosted URL">
        <input
          type="url"
          value={hostedUrl}
          onChange={(e) => setHostedUrl(e.target.value)}
          className={inputCls}
          placeholder="https://…"
        />
        {!hostedUrlValid && (
          <p className="mt-1 text-xs text-destructive">{URL_VALIDATION_MESSAGE}</p>
        )}
      </Field>
      </MobileWorkflowSection>
      {mobileStep === 3 && <div className="space-y-4 rounded-xl border border-border bg-background p-4 sm:hidden" aria-label="Invoice preview">
        <div className="border-b border-border pb-3"><p className="text-xs text-primary">Dream Wave Media</p><h3 className="mt-1 text-lg font-semibold">Invoice {number || "Draft"}</h3><p className="mt-1 text-sm text-muted-foreground">{description || "Services"}</p></div>
        {items.map((item,index) => <div key={index} className="flex justify-between gap-3 text-sm"><span className="min-w-0 break-words">{item.quantity} × {item.title || item.description}</span><span className="shrink-0">{currency} {(item.quantity * item.unitCents / 100).toFixed(2)}</span></div>)}
        <div className="flex justify-between border-t border-border pt-3 font-semibold"><span>Total</span><span>{currency} {effectiveAmount}</span></div>
        <p className="text-xs text-muted-foreground">{paymentPlan.replaceAll("_", " ")} · {dueAt ? `Due ${dueAt}` : "No due date"}</p>
        {serviceFeeEnabled && <p className="text-xs text-muted-foreground">{previewProcessingFeeAtCheckout ? "Processing fee added at checkout" : "Processing fee included"}: {currency} {(previewServiceFeeCents / 100).toFixed(2)}</p>}
      </div>}
      <div className="hidden justify-end gap-2 sm:flex">
        <button
          type="button"
          onClick={onDone}
          className="rounded-lg border border-border bg-surface/60 px-3 py-1.5 text-xs text-foreground hover:bg-elevated"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!canSave || save.isPending}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
        >
          {save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {invoice ? "Save changes" : "Add invoice"}
        </button>
      </div>
      <MobileWorkflowFooter step={mobileStep} total={mobileSteps.length} onChange={setMobileStep} canNext={mobileStep === 0 ? amountValid : mobileStep === 1 ? discountValid && currencyValid : mobileStep === 2 ? checkoutPaymentValid && paidValid : true} final={<Button type="submit" className="min-h-12" disabled={!canSave || save.isPending}>{save.isPending && <Loader2 className="animate-spin" />} {invoice ? "Save changes" : "Save invoice"}</Button>} />
      <Button type="button" variant="ghost" className="min-h-11 w-full sm:hidden" onClick={onDone}>Cancel</Button>
    </form>
  );
}

// ─── Invites tab ──────────────────────────────────────────────────────────

function InvitesTab({
  workspace,
  onNewInvite,
}: {
  workspace: ClientWorkspace;
  onNewInvite: (p: { link: string; email: string; workspace: string }) => void;
}) {
  const qc = useQueryClient();
  const membersQ = useQuery({
    queryKey: ["clients", "members", workspace.id],
    queryFn: async () => {
      const { data, error } = await db.rpc("get_client_member_directory", {
        _workspace_id: workspace.id,
      });
      if (error) throw error;
      return (data ?? []) as Array<{
        user_id: string;
        email: string | null;
        first_name: string | null;
        last_name: string | null;
        workspace_role: string;
      }>;
    },
  });
  const invitesQ = useQuery({
    queryKey: ["clients", "invites", workspace.id],
    queryFn: async () => {
      const { data, error } = await db.rpc("get_client_invite_overview", {
        _workspace_id: workspace.id,
      });
      if (error) throw error;
      return (data ?? []) as Array<{
        invite_id: string;
        email: string;
        first_name: string | null;
        last_name: string | null;
        workspace_role: string;
        status: string;
        expires_at: string | null;
        created_at: string;
        resend_count: number;
        account_state: "invited" | "pending_signup" | "active";
      }>;
    },
  });

  const changeRole = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: string }) => {
      const { error } = await db.rpc("admin_set_workspace_member_role", {
        _workspace_id: workspace.id,
        _user_id: userId,
        _role: role,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clients", "members", workspace.id] });
      qc.invalidateQueries({ queryKey: ["waveos", "workspaces"] });
      qc.invalidateQueries({ queryKey: ["workspace-access", workspace.id] });
      toast.success("Role updated. Permissions apply immediately.");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not change role."),
  });

  const changeInviteAccess = useMutation({
    mutationFn: async ({ inviteId, access }: { inviteId: string; access: ClientAccountAccess }) => {
      const { error } = await db.rpc("admin_set_client_invite_access", {
        _invite_id: inviteId,
        _access: access,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clients", "invites", workspace.id] });
      toast.success("Invite access updated.");
    },
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? e.message : "Could not update invite access."),
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("revoke_invite", { _invite_id: id });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clients", "invites", workspace.id] });
      toast.success("Invite revoked.");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed."),
  });

  const resend = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.rpc("resend_invite", {
        _invite_id: id,
        _extend_days: 14,
      });
      if (error) throw error;
      const token = (data as { raw_token: string }[] | null)?.[0]?.raw_token ?? "";
      const link = `${window.location.origin}/accept-invite?token=${encodeURIComponent(token)}`;
      const delivery = await tryEmail(() => sendInviteEmail(id, link));
      return { token, delivery };
    },
    onSuccess: ({ token, delivery }, id) => {
      qc.invalidateQueries({ queryKey: ["clients", "invites", workspace.id] });
      const row = invitesQ.data?.find((i) => i.invite_id === id);
      onNewInvite({
        link: `${window.location.origin}/accept-invite?token=${encodeURIComponent(token)}`,
        email: row?.email ?? "",
        workspace: workspace.name,
      });
      toast.success(
        delivery.sent
          ? "Client invitation emailed."
          : "Invite refreshed. Copy the link to send it manually.",
      );
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed."),
  });

  const sendPasswordReset = useMutation({
    mutationFn: async (targetEmail: string) => {
      const { error } = await supabase.auth.resetPasswordForEmail(targetEmail, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      return targetEmail;
    },
    onSuccess: (targetEmail) => toast.success(`Password reset sent to ${targetEmail}.`),
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? e.message : "Could not send password reset."),
  });

  return (
    <div className="space-y-3">
      <InviteQuickForm key={workspace.id} workspace={workspace} onNewInvite={onNewInvite} />
      {(membersQ.data ?? []).length > 0 && (
        <div className="rounded-lg border border-border/60 bg-surface/40 p-3">
          <p className="mb-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Current client members
          </p>
          <ul className="space-y-2">
            {membersQ.data!.map((member) => (
              <ClientMemberRow
                key={member.user_id}
                workspaceId={workspace.id}
                workspaceTier={workspace.access_tier}
                member={member}
                roleBusy={changeRole.isPending}
                onChangeRole={(role) => changeRole.mutate({ userId: member.user_id, role })}
                onPasswordReset={(target) => sendPasswordReset.mutate(target)}
                resetBusy={sendPasswordReset.isPending}
              />
            ))}
          </ul>
        </div>
      )}
      {invitesQ.isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : (invitesQ.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No invitations yet.</p>
      ) : (
        <ul className="space-y-2">
          {invitesQ.data!.map((inv) => {
            const stateLabel =
              inv.status === "revoked"
                ? "Revoked"
                : inv.status === "expired"
                  ? "Expired"
                  : inv.account_state === "active"
                    ? "Active"
                    : inv.account_state === "pending_signup"
                      ? "Pending signup"
                      : "Invited";
            const stateCls =
              stateLabel === "Active"
                ? "border-primary/40 bg-primary/10 text-primary"
                : stateLabel === "Pending signup"
                  ? "border-warning/40 bg-warning/10 text-warning"
                  : stateLabel === "Invited"
                    ? "border-border bg-elevated text-muted-foreground"
                    : "border-destructive/40 bg-destructive/10 text-destructive";
            return (
              <li
                key={inv.invite_id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-surface/40 p-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm text-foreground">
                    {[inv.first_name, inv.last_name].filter(Boolean).join(" ") || inv.email}
                  </div>
                  {(inv.first_name || inv.last_name) && (
                    <div className="truncate text-xs text-muted-foreground">{inv.email}</div>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${stateCls}`}
                    >
                      {stateLabel}
                    </span>
                    <span>{clientAccountAccessLabel(clientAccountAccess(inv.workspace_role))}</span>
                    {inv.status === "pending" && inv.expires_at && (
                      <span>expires {new Date(inv.expires_at).toLocaleDateString()}</span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {inv.status === "pending" && (
                    <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground">
                      <Switch
                        checked={clientAccountAccess(inv.workspace_role) === "client_admin"}
                        disabled={changeInviteAccess.isPending}
                        onCheckedChange={(checked) =>
                          changeInviteAccess.mutate({
                            inviteId: inv.invite_id,
                            access: checked ? "client_admin" : "client_second_account",
                          })
                        }
                        aria-label={`Set ${inv.email} as Client Admin`}
                      />
                      {clientAccountAccessLabel(clientAccountAccess(inv.workspace_role))}
                    </label>
                  )}
                  {inv.status === "pending" && (
                    <button
                      onClick={() => revoke.mutate(inv.invite_id)}
                      className="rounded-md p-1.5 text-destructive hover:bg-destructive/15"
                      title="Revoke"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  {(inv.status === "pending" ||
                    inv.status === "expired" ||
                    inv.status === "revoked") && (
                    <button
                      onClick={() => resend.mutate(inv.invite_id)}
                      className="rounded-md p-1.5 text-primary hover:bg-primary/15"
                      title="Regenerate & resend"
                    >
                      <RefreshCw className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

type ClientMember = {
  user_id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  workspace_role: string;
};

function ClientMemberRow({
  workspaceId,
  workspaceTier,
  member,
  roleBusy,
  resetBusy,
  onChangeRole,
  onPasswordReset,
}: {
  workspaceId: string;
  workspaceTier: ClientWorkspace["access_tier"];
  member: ClientMember;
  roleBusy: boolean;
  resetBusy: boolean;
  onChangeRole: (role: string) => void;
  onPasswordReset: (email: string) => void;
}) {
  const qc = useQueryClient();
  const impersonate = useImpersonateClient();
  const [editing, setEditing] = useState(false);
  const [firstName, setFirstName] = useState(member.first_name ?? "");
  const [lastName, setLastName] = useState(member.last_name ?? "");
  const [health, setHealth] = useState<AccountHealth | null>(null);

  const email = visibleAccountEmail(member.email);
  const access = clientAccountAccess(member.workspace_role);
  const roleLabel = clientAccountAccessLabel(access);
  const name = accountDisplayName({
    firstName: member.first_name,
    lastName: member.last_name,
    email,
    fallback: roleLabel,
  });

  const saveName = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("admin_set_client_member_name", {
        _workspace_id: workspaceId,
        _user_id: member.user_id,
        _first_name: firstName.trim() || null,
        _last_name: lastName.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setEditing(false);
      qc.invalidateQueries({ queryKey: ["clients", "members", workspaceId] });
      toast.success("Name updated. Their login and business name are unchanged.");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not save name."),
  });

  const checkHealth = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("admin_account_health", {
        _user_id: member.user_id,
        _workspace_id: workspaceId,
      });
      if (error) throw error;
      return data as AccountHealth;
    },
    onSuccess: (data) => setHealth(data),
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? e.message : "Could not run the account check."),
  });

  return (
    <li className="rounded-lg border border-border/50 p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-foreground">{name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {[email, roleLabel].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/home"
            onClick={() => {
              localStorage.setItem("waveos.active-workspace", workspaceId);
              impersonate.enable(workspaceTier, {
                role: member.workspace_role as "owner" | "admin" | "editor" | "approver" | "viewer",
                name,
                email: email || undefined,
              });
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-primary/30 px-3 py-1.5 text-xs text-primary hover:bg-primary/10"
          >
            <Eye className="h-3.5 w-3.5" /> View as this account
          </Link>
          <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground">
            <Switch
              checked={access === "client_admin"}
              disabled={roleBusy}
              onCheckedChange={(checked) =>
                onChangeRole(
                  workspaceRoleForClientAccess(checked ? "client_admin" : "client_second_account"),
                )
              }
              aria-label={`Set ${email || name} as Client Admin`}
            />
            {roleLabel}
          </label>
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="whitespace-nowrap rounded-lg border border-border px-3 py-1.5 text-xs text-foreground hover:bg-elevated"
          >
            {editing ? "Cancel" : "Edit name"}
          </button>
          <button
            type="button"
            onClick={() => checkHealth.mutate()}
            disabled={checkHealth.isPending}
            className="whitespace-nowrap rounded-lg border border-border px-3 py-1.5 text-xs text-foreground hover:bg-elevated disabled:opacity-50"
          >
            {checkHealth.isPending ? "Checking…" : "Account health"}
          </button>
          {email && (
            <button
              onClick={() => onPasswordReset(email)}
              disabled={resetBusy}
              className="whitespace-nowrap rounded-lg border border-primary/30 px-3 py-1.5 text-xs text-primary hover:bg-primary/10 disabled:opacity-50"
            >
              Send password reset
            </button>
          )}
        </div>
      </div>

      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveName.mutate();
          }}
          className="mt-2 flex flex-wrap items-end gap-2 border-t border-border/50 pt-2"
        >
          <div className="min-w-[130px] flex-1">
            <label htmlFor={`client-first-name-${member.user_id}`} className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              First name
            </label>
            <input id={`client-first-name-${member.user_id}`}
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="min-w-[130px] flex-1">
            <label htmlFor={`client-last-name-${member.user_id}`} className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Last name
            </label>
            <input id={`client-last-name-${member.user_id}`}
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className={inputCls}
            />
          </div>
          <button
            type="submit"
            disabled={saveName.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-60"
          >
            {saveName.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save name
          </button>
        </form>
      )}

      {health && <AccountHealthList health={health} />}
    </li>
  );
}

type HealthCheck = { ok: boolean; detail: string | null; reason: string | null };
type AccountHealth = Record<string, HealthCheck>;

const HEALTH_LABELS: Array<[string, string]> = [
  ["auth", "Login"],
  ["profile", "Profile"],
  ["role", "Role"],
  ["membership", "Workspace membership"],
  ["workspace", "Workspace"],
  ["access", "Access"],
];

function AccountHealthList({ health }: { health: AccountHealth }) {
  return (
    <ul className="mt-2 space-y-1 border-t border-border/50 pt-2">
      {HEALTH_LABELS.map(([key, label]) => {
        const check = health[key];
        if (!check) return null;
        return (
          <li key={key} className="flex flex-wrap items-baseline gap-2 text-xs">
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                check.ok
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-warning/40 bg-warning/10 text-warning"
              }`}
            >
              {check.ok ? "OK" : "Needs attention"}
            </span>
            <span className="text-foreground">{label}</span>
            {check.detail && <span className="text-muted-foreground">{check.detail}</span>}
            {!check.ok && check.reason && (
              <span className="text-muted-foreground">{check.reason}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function InviteQuickForm({
  workspace,
  onNewInvite,
}: {
  workspace: ClientWorkspace;
  onNewInvite: (p: { link: string; email: string; workspace: string }) => void;
}) {
  const qc = useQueryClient();
  // Null means untouched; an explicitly cleared field must stay cleared even
  // if the CRM request finishes or refetches while the user is typing.
  const [emailOverride, setEmail] = useState<string | null>(null);
  const [firstNameOverride, setFirstName] = useState<string | null>(null);
  const [lastNameOverride, setLastName] = useState<string | null>(null);
  const contactQ = useQuery({
    queryKey: ["clients", "invitation-contact", workspace.id],
    queryFn: async () => {
      const { data, error } = await db
        .from("crm_accounts")
        .select("email,crm_contacts(first_name,last_name,email,is_primary)")
        .eq("linked_workspace_id", workspace.id)
        .maybeSingle();
      if (error) throw error;
      return invitationContact(data);
    },
  });
  const email = emailOverride ?? contactQ.data?.email ?? "";
  const firstName = firstNameOverride ?? contactQ.data?.firstName ?? "";
  const lastName = lastNameOverride ?? contactQ.data?.lastName ?? "";
  const [access, setAccess] = useState<ClientAccountAccess>("client_admin");
  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("create_invite", {
        _email: email.trim().toLowerCase(),
        _workspace_id: workspace.id,
        _workspace_role: workspaceRoleForClientAccess(access),
        _app_role: appRoleForClientAccess(access),
        _expires_days: 14,
      });
      if (error) throw error;
      const row = (data as { invite_id: string; raw_token: string }[] | null)?.[0];
      if (!row?.raw_token || !row.invite_id) throw new Error("No token returned");
      // Person names are optional metadata; never block the invite on them.
      if (firstName.trim() || lastName.trim()) {
        await db.rpc("admin_set_invite_person_name", {
          _invite_id: row.invite_id,
          _first_name: firstName.trim() || null,
          _last_name: lastName.trim() || null,
        });
      }
      const link = `${window.location.origin}/accept-invite?token=${encodeURIComponent(row.raw_token)}`;
      const delivery = await tryEmail(() => sendInviteEmail(row.invite_id, link));
      return {
        link,
        email: email.trim(),
        workspace: workspace.name,
        delivery,
      };
    },
    onSuccess: (payload) => {
      qc.invalidateQueries({ queryKey: ["clients", "invites", workspace.id] });
      setEmail("");
      setFirstName("");
      setLastName("");
      onNewInvite(payload);
      toast.success(
        payload.delivery.sent
          ? "Client invitation emailed."
          : "Invite created. Copy the link to send it manually.",
      );
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed."),
  });
  const canSubmit = /@/.test(email);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) create.mutate();
      }}
      className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed border-border bg-surface/40 p-3"
    >
      <p className="w-full text-xs text-muted-foreground" role="status">
        {contactQ.isLoading
          ? "Loading saved CRM contact…"
          : contactQ.isError
            ? "Saved contact could not be loaded. Enter the invitation details below."
            : "Review the saved contact details. Nothing is sent until you select Send invite."}
      </p>
      <div className="min-w-0 basis-full sm:flex-1">
        <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          Invite email
        </label>
        <input
          required
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputCls}
          placeholder="owner@client.com"
        />
      </div>
      <div className="min-w-[130px] flex-1">
        <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          First name
        </label>
        <input
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          className={inputCls}
          placeholder="Optional"
        />
      </div>
      <div className="min-w-[130px] flex-1">
        <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          Last name
        </label>
        <input
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
          className={inputCls}
          placeholder="Optional"
        />
      </div>
      <div className="min-w-[190px]">
        <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          Access
        </label>
        <label className="flex h-10 items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs text-foreground">
          <Switch
            checked={access === "client_admin"}
            onCheckedChange={(checked) =>
              setAccess(checked ? "client_admin" : "client_second_account")
            }
            aria-label="Invite as Client Admin"
          />
          {clientAccountAccessLabel(access)}
        </label>
      </div>
      <button
        type="submit"
        disabled={!canSubmit || create.isPending}
        className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-60"
      >
        {create.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        Send invite
      </button>
    </form>
  );
}

// ─── Onboarding modal (new client) ────────────────────────────────────────

function OnboardingModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (payload: { link: string; email: string; workspace: string }) => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [industry, setIndustry] = useState("");
  const [tier, setTier] = useState<ClientAccessTier>("retainer_full");
  const [term, setTerm] = useState<AgreementTerm | "">("");
  const [expiresAt, setExpiresAt] = useState("");
  const [timezone, setTimezone] = useState("America/New_York");
  const [email, setEmail] = useState("");
  const [contact, setContact] = useState({
    first: "", last: "", phone: "", services: "", source: "", priority: "normal", value: "", followUp: "",
  });
  const [workspaceId] = useState(() => crypto.randomUUID());
  const [matchId, setMatchId] = useState("");
  const [candidates, setCandidates] = useState<
    { id: string; name: string; email: string | null; selectable: boolean }[]
  >([]);
  const [statusMessage, setStatusMessage] = useState("");
  const [access, setAccess] = useState<ClientAccountAccess>("client_admin");
  const [weddingDisplayName, setWeddingDisplayName] = useState("");
  const [weddingTheme, setWeddingTheme] = useState("olive");

  const create = useMutation({
    mutationFn: async ({ sendInvite }: { sendInvite: boolean }) => {
      setStatusMessage("");
      const finalSlug =
        (slug.trim() || name.trim())
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || `client-${workspaceId.slice(0, 8)}`;

      const { data: result, error: wsErr } = await db.rpc("create_client_with_crm", {
        _workspace_id: workspaceId,
        _workspace: {
          name: name.trim(), slug: finalSlug, industry: industry.trim() || null, timezone,
          ...tierStorage(tier),
          agreement_term: term || null,
          access_expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
          wedding_display_name: tier === "wedding_client" ? weddingDisplayName.trim() || name.trim() : null,
          wedding_theme: tier === "wedding_client" ? weddingTheme : "olive",
        },
        _contact: {
          first: contact.first, last: contact.last, email, phone: contact.phone,
          services: contact.services.split(",").map((value) => value.trim()).filter(Boolean),
          lead_source: contact.source.trim() || null,
          priority: contact.priority,
          value_cents: contact.value ? Math.round(Number(contact.value) * 100) : null,
          follow_up: contact.followUp ? new Date(contact.followUp).toISOString() : null,
        },
        _match_id: matchId || null,
      });
      if (wsErr) throw wsErr;
      const ws = result as { id: string; name: string; crm: "linked" | "created" | "already_saved" } | { candidates: typeof candidates };
      if ("candidates" in ws) return { kind: "match" as const, candidates: ws.candidates };

      if (!sendInvite) {
        return { kind: "workspace_only" as const, crm: ws.crm, inviteFailed: false };
      }

      const { data: inviteData, error: invErr } = await supabase.rpc("create_invite", {
        _email: email.trim().toLowerCase(),
        _workspace_id: ws.id,
        _workspace_role: workspaceRoleForClientAccess(access),
        _app_role: appRoleForClientAccess(access),
        _expires_days: 14,
      });
      const invite = (inviteData as { invite_id: string; raw_token: string }[] | null)?.[0];
      if (invErr || !invite?.raw_token || !invite.invite_id) {
        return { kind: "workspace_only" as const, crm: ws.crm, inviteFailed: true };
      }

      const link = `${window.location.origin}/accept-invite?token=${encodeURIComponent(invite.raw_token)}`;
      const delivery = await tryEmail(() => sendInviteEmail(invite.invite_id, link));
      return {
        kind: "invited" as const,
        link,
        email: email.trim(),
        workspace: ws.name,
        crm: ws.crm,
        delivery,
      };
    },
    onSuccess: (data) => {
      if (data.kind === "match") {
        setCandidates(data.candidates);
        setMatchId(data.candidates.length === 1 && data.candidates[0].selectable ? data.candidates[0].id : "");
        return;
      }
      qc.invalidateQueries({ queryKey: ["clients", "workspaces"] });
      qc.invalidateQueries({ queryKey: ["waveos", "workspaces"] });
      qc.invalidateQueries({ queryKey: ["client-work-status"] });
      qc.invalidateQueries({ queryKey: ["crm", "accounts"] });
      const crmMessage = data.crm === "linked" ? "Linked to the existing CRM record." : data.crm === "created" ? "Created the CRM record." : "The CRM record is already saved.";
      if (data.kind === "workspace_only") {
        if (data.inviteFailed) {
          toast.warning(`${crmMessage} The invite couldn’t be created. Retry from the client’s Invites tab.`);
        } else {
          toast.success(`Client saved. ${crmMessage}`);
        }
        onClose();
        return;
      }
      toast.success(
        data.delivery.sent
          ? `Client invitation emailed. ${crmMessage}`
          : `Copy the invite link to send it manually. ${crmMessage}`,
      );
      onCreated(data);
    },
    onError: (error: unknown) => {
      const message = readableError(error, "");
      if (message.includes("client_match_")) {
        setMatchId("");
        setCandidates([]);
        setStatusMessage("The CRM match changed. Review the matching records again.");
      } else if (message.includes("client_intake_invalid")) {
        setStatusMessage("Check the business name, contact name, email and phone number.");
      } else if (message.includes("workspaces_slug") || message.includes("duplicate key")) {
        setStatusMessage("That workspace slug is already in use. Choose a different slug or open the existing client.");
      } else {
        setStatusMessage("The client and CRM record couldn’t be saved. Try again.");
      }
    },
  });

  const emailValid = /^[^\s@]+@[^\s@]+$/.test(email.trim());
  const phoneLength = contact.phone.replace(/\D/g, "").length;
  const canCreate = name.trim().length >= 2 && name.trim().length <= 160 &&
    contact.first.trim().length >= 1 && contact.first.trim().length <= 80 &&
    (!email.trim() || emailValid) &&
    (!contact.phone.trim() || (phoneLength >= 7 && phoneLength <= 18)) &&
    (!contact.value || (Number(contact.value) >= 0 && Number(contact.value) <= 21_474_836.47)) &&
    (candidates.length === 0 || Boolean(matchId));
  const canInvite = canCreate && emailValid;

  return (
    <ModalShell title="Onboard a new client" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canInvite) create.mutate({ sendInvite: true });
        }}
        className="space-y-4"
      >
        <p className="text-xs text-muted-foreground">
          Create the client workspace now, then choose whether to email their private invite today
          or send it later from the client's Invites tab.
        </p>

        <Field label="Client / brand name">
          <input
            required
            autoFocus
            minLength={2}
            maxLength={160}
            value={name}
            onChange={(e) => {
              setCandidates([]);
              setMatchId("");
              setName(e.target.value);
            }}
            placeholder="Acme Coffee Co."
            className={inputCls}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Contact first name">
            <input required maxLength={80} autoComplete="given-name" value={contact.first} onChange={(event) => setContact({ ...contact, first: event.target.value })} className={inputCls} />
          </Field>
          <Field label="Contact last name">
            <input autoComplete="family-name" value={contact.last} onChange={(event) => setContact({ ...contact, last: event.target.value })} className={inputCls} />
          </Field>
          <Field label="Phone">
            <input type="tel" autoComplete="tel" maxLength={60} value={contact.phone} onChange={(event) => {
              setCandidates([]);
              setMatchId("");
              setContact({ ...contact, phone: event.target.value });
            }} className={inputCls} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="URL slug (optional)">
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="acme-coffee"
              className={inputCls}
            />
          </Field>
          <Field label="Industry">
            <input
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="Coffee shop"
              className={inputCls}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Access tier">
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value as ClientAccessTier)}
              className={inputCls}
            >
              <option value="project_client">Project Client</option>
              <option value="growth_90">Growth (90 days)</option>
              <option value="retainer_full">Tier 3 — Full access, client managed</option>
              <option value="social_management">Tier 4 — Full access + Social Manager</option>
              <option value="wedding_client">Layer 5 — Wedding portal</option>
            </select>
          </Field>
          <Field label="Agreement term">
            <select
              value={term}
              onChange={(e) => setTerm(e.target.value as AgreementTerm | "")}
              className={inputCls}
            >
              <option value="">—</option>
              <option value="one_time">One-time</option>
              <option value="90_day">90 days</option>
              <option value="6_month">6 months</option>
              <option value="12_month">12 months</option>
            </select>
          </Field>
        </div>

        {tier === "wedding_client" && (
          <div className="grid gap-4 rounded-2xl border border-primary/25 bg-primary/[0.06] p-4 sm:grid-cols-2">
            <Field label="Couple / client display name">
              <input
                value={weddingDisplayName}
                onChange={(e) => setWeddingDisplayName(e.target.value)}
                placeholder="Jean & Alex"
                className={inputCls}
              />
            </Field>
            <Field label="Wedding theme">
              <select
                value={weddingTheme}
                onChange={(e) => setWeddingTheme(e.target.value)}
                className={inputCls}
              >
                <option value="olive">Olive green & white</option>
                <option value="gold">Gold & white</option>
              </select>
            </Field>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Access expires (optional)">
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Timezone">
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className={inputCls}
            >
              {[
                "America/New_York",
                "America/Chicago",
                "America/Denver",
                "America/Los_Angeles",
                "Europe/London",
                "Europe/Paris",
                "Asia/Dubai",
                "Asia/Tokyo",
                "Australia/Sydney",
              ].map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="my-2 h-px bg-border" />

        <Field label="Client contact email (optional)">
          <input
            type="email"
            value={email}
            onChange={(e) => {
              setCandidates([]);
              setMatchId("");
              setEmail(e.target.value);
            }}
            placeholder="owner@acmecoffee.com"
            className={inputCls}
          />
          <p className="mt-1.5 text-xs text-muted-foreground">
            Required only when sending the invitation now.
          </p>
        </Field>

        <details className="space-y-3 rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">CRM details</summary>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Interested services"><input value={contact.services} onChange={(event) => setContact({ ...contact, services: event.target.value })} className={inputCls} /></Field>
            <Field label="Lead source"><input value={contact.source} onChange={(event) => setContact({ ...contact, source: event.target.value })} className={inputCls} /></Field>
            <Field label="Estimated value ($)"><input type="number" min={0} max={21474836.47} step=".01" value={contact.value} onChange={(event) => setContact({ ...contact, value: event.target.value })} className={inputCls} /></Field>
            <Field label="Next follow-up"><input type="datetime-local" value={contact.followUp} onChange={(event) => setContact({ ...contact, followUp: event.target.value })} className={inputCls} /></Field>
            <Field label="Priority"><select value={contact.priority} onChange={(event) => setContact({ ...contact, priority: event.target.value })} className={inputCls}>
              <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option>
            </select></Field>
          </div>
        </details>

        {candidates.length > 0 && (
          <div role="status" className="space-y-2 rounded-lg border border-warning/30 bg-warning/10 p-3">
            <p className="text-sm">Confirm which existing CRM record to link, then save the client.</p>
            <Field label="Matching CRM record">
              <select value={matchId} onChange={(event) => setMatchId(event.target.value)} className={inputCls}>
                <option value="">Select a matching record</option>
                {candidates.map((record) => (
                  <option key={record.id} value={record.id} disabled={!record.selectable}>
                    {record.name}{record.email ? ` · ${record.email}` : ""}{record.selectable ? "" : " · Already linked or archived"}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        {statusMessage && <p role="alert" className="text-sm text-warning">{statusMessage}</p>}

        <Field label="Access in this workspace">
          <label className="flex items-center gap-3 rounded-xl border border-border bg-surface/60 p-3 text-sm text-foreground">
            <Switch
              checked={access === "client_admin"}
              onCheckedChange={(checked) =>
                setAccess(checked ? "client_admin" : "client_second_account")
              }
              aria-label="Invite as Client Admin"
            />
            <span>
              <span className="block font-medium">{clientAccountAccessLabel(access)}</span>
              <span className="block text-xs text-muted-foreground">
                {access === "client_admin"
                  ? "Can access invoices, contracts, and payment documents."
                  : "Can use content and social tools, without billing or contract access."}
              </span>
            </span>
          </label>
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-surface/60 px-3 py-2 text-sm text-foreground hover:bg-elevated"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => canCreate && create.mutate({ sendInvite: false })}
            disabled={!canCreate || create.isPending}
            className="inline-flex items-center gap-2 rounded-lg border border-primary/35 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15 disabled:opacity-60"
          >
            {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Create without invite
          </button>
          <button
            type="submit"
            disabled={!canInvite || create.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-[var(--shadow-glow)] hover:brightness-110 disabled:opacity-60"
          >
            {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Create & send invite
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function InviteLinkModal({
  link,
  email,
  workspace,
  onClose,
}: {
  link: string;
  email: string;
  workspace: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <ModalShell title="Invite ready" onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm">
          <Check className="mt-0.5 h-4 w-4 text-primary" />
          <div>
            <div className="font-medium text-foreground">{workspace} is ready.</div>
            <p className="mt-1 text-xs text-muted-foreground">
              Send this private link to <span className="text-foreground">{email}</span>. It's
              single-use, expires in 14 days, and can only be redeemed by that email. We won't show
              this link again.
            </p>
          </div>
        </div>
        <div className="flex items-stretch gap-2">
          <input
            readOnly
            value={link}
            onFocus={(e) => e.currentTarget.select()}
            className={cn(inputCls, "font-mono text-xs")}
          />
          <button
            onClick={async () => {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              toast.success("Copied to clipboard.");
              setTimeout(() => setCopied(false), 2000);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:brightness-110"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <div className="flex justify-end">
          <button
            onClick={onClose}
            className="rounded-lg border border-border bg-surface/60 px-3 py-2 text-sm text-foreground hover:bg-elevated"
          >
            Done
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

const inputCls =
  "w-full rounded-lg border border-input bg-surface/60 px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40";

function PaymentOptionSwitch({
  label,
  description,
  enabled,
  onToggle,
}: {
  label: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      className={cn(
        "flex min-h-24 flex-col justify-between rounded-xl border p-3 transition-colors",
        enabled ? "border-primary/50 bg-primary/10" : "border-border bg-background",
      )}
    >
      <div>
        <p className="text-sm font-semibold text-foreground">{label}</p>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </div>
      <button
        type="button"
        role="switch" aria-label={label}
        aria-checked={enabled}
        onClick={onToggle}
        className={cn(
          "mt-3 min-h-11 w-full rounded-full border px-3 text-xs font-semibold uppercase transition",
          enabled
            ? "border-primary/50 bg-primary/15 text-primary"
            : "border-border text-muted-foreground",
        )}
      >
        {enabled ? "On" : "Off"}
      </button>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  const generatedId = useId();
  const labelClass = "mb-1.5 block text-xs font-medium text-muted-foreground";
  if (isValidElement<{ id?: string }>(children) &&
      (children.type === "input" || children.type === "select" || children.type === "textarea")) {
    const id = children.props.id ?? generatedId;
    return (
      <div>
        <label htmlFor={id} className={labelClass}>{label}</label>
        {cloneElement(children, { id })}
      </div>
    );
  }
  return (
    <div role="group" aria-labelledby={generatedId}>
      <p id={generatedId} className={labelClass}>{label}</p>
      {children}
    </div>
  );
}

function ModalShell({
  children,
  onClose,
  title,
  wide,
}: {
  children: ReactNode;
  onClose: () => void;
  title: string;
  wide?: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:px-4 sm:py-8"
      role="dialog"
      aria-label={title}
    >
      <div className="absolute inset-0 bg-background/70 backdrop-blur" onClick={onClose} />
      <div
        className={cn(
          "surface-card relative h-[100dvh] w-full overflow-y-auto rounded-none p-0 pb-[max(1rem,env(safe-area-inset-bottom))] sm:h-auto sm:max-h-[90vh] sm:rounded-xl",
          wide ? "max-w-2xl" : "max-w-lg",
        )}
      >
        <div className="sticky top-0 z-20 flex items-center justify-between border-b border-border/70 bg-background/95 px-3 pb-2 pt-[max(0.375rem,env(safe-area-inset-top))] backdrop-blur sm:px-6 sm:pb-3 sm:pt-4">
          <h2 className="min-w-0 truncate pr-3 text-base font-semibold text-foreground">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-foreground shadow-sm hover:bg-elevated"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-3 sm:p-6">{children}</div>
      </div>
    </div>
  );
}
