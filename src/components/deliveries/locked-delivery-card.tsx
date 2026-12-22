import { Link } from "@tanstack/react-router";
import { ArrowRight, Lock } from "lucide-react";
import type { ReactNode } from "react";
import { useWorkspace } from "@/components/app/workspace-context";
import { canViewClientFinancials } from "@/lib/client-account-access";
import { DELIVERY_LOCKED_COPY, DELIVERY_PAY_TO_OPEN_COPY } from "@/lib/delivery-access";

/**
 * What a client sees under a held delivery: why it is locked and where to pay.
 * It links only to the WaveOS invoice area. Account members without access to
 * financial documents are told who can pay instead of being sent to a section
 * they cannot see.
 */
export function DeliveryLockedAction({
  invoiceHash = "invoices",
  variant = "default",
}: {
  invoiceHash?: string;
  variant?: "default" | "light";
}) {
  const { activeWorkspace } = useWorkspace();
  const canPay = canViewClientFinancials(activeWorkspace?.role);
  const light = variant === "light";
  return (
    <div className="space-y-3">
      <p
        role="status"
        className={
          "flex items-start gap-2 text-sm leading-6 " +
          (light ? "text-stone-600" : "text-muted-foreground")
        }
      >
        <Lock className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <span className={"font-semibold " + (light ? "text-stone-900" : "text-foreground")}>
            {DELIVERY_LOCKED_COPY}
          </span>{" "}
          {DELIVERY_PAY_TO_OPEN_COPY}
        </span>
      </p>
      {canPay ? (
        <Link
          to="/home"
          hash={invoiceHash}
          className={
            "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-all hover:brightness-110 sm:w-auto " +
            (light ? "bg-stone-900 text-white" : "bg-primary text-primary-foreground")
          }
        >
          View invoice &amp; pay <ArrowRight className="h-4 w-4" />
        </Link>
      ) : (
        <p className={"text-sm " + (light ? "text-stone-500" : "text-muted-foreground")}>
          Your account admin can complete the payment from Invoices &amp; Payments.
        </p>
      )}
    </div>
  );
}

/**
 * Sneak-peek card for a held delivery. Everything on it is safe to show: the
 * title, type and date. The cover is drawn here, so nothing is requested from
 * Frame.io or any other provider while the delivery is locked.
 */
export function LockedDeliveryCard({
  title,
  meta,
  delivered,
  icon,
  invoiceHash,
}: {
  title: string;
  meta: string;
  delivered?: string | null;
  icon?: ReactNode;
  invoiceHash?: string;
}) {
  return (
    <article className="surface-card overflow-hidden" aria-label={`${title} (locked)`}>
      <div className="relative flex aspect-[16/7] items-center justify-center overflow-hidden bg-gradient-to-br from-primary/30 via-elevated to-card">
        <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-primary/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-12 -left-8 h-40 w-40 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex flex-col items-center gap-2 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-background/60 text-primary ring-1 ring-primary/30 backdrop-blur">
            {icon ?? <Lock className="h-5 w-5" />}
          </span>
          <span className="text-[11px] font-medium uppercase tracking-[0.22em] text-foreground/80">
            Dream Wave Media delivery
          </span>
        </div>
        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-background/80 px-2.5 py-1 text-[11px] font-semibold text-foreground backdrop-blur">
          <Lock className="h-3 w-3" aria-hidden="true" /> Locked preview
        </span>
      </div>
      <div className="space-y-4 p-5 sm:p-6">
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold text-foreground sm:text-lg">{title}</h3>
          <p className="mt-0.5 text-xs uppercase tracking-wider text-muted-foreground">
            {meta}
            {delivered ? ` · Delivered ${delivered}` : ""}
          </p>
        </div>
        <DeliveryLockedAction invoiceHash={invoiceHash} />
      </div>
    </article>
  );
}
