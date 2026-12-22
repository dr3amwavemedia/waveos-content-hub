import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { revokeDeliveryReviewLink } from "@/lib/delivery-share.functions";

/** Dream Wave staff control: see and turn off guest review links for a client. */
export function ReviewLinksPanel({
  workspaceId,
  deliveries,
}: {
  workspaceId: string;
  deliveries: Array<{ id: string; title: string }>;
}) {
  const qc = useQueryClient();
  const revoke = useServerFn(revokeDeliveryReviewLink);
  const key = ["delivery-review-links", workspaceId];
  const links = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("delivery_review_links")
        .select("id,delivery_id,created_at,expires_at,revoked_at,last_opened_at,open_count")
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });
  const revokeLink = useMutation({
    mutationFn: (linkId: string) => revoke({ data: { linkId } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key });
      toast.success("Review link revoked. It no longer opens.");
    },
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not revoke the link."),
  });

  const titleFor = (deliveryId: string | null) =>
    deliveryId
      ? (deliveries.find((delivery) => delivery.id === deliveryId)?.title ?? "Delivery")
      : "Frame.io media";

  return (
    <section className="space-y-2 border-t border-border/60 pt-4">
      <h3 className="text-sm font-semibold text-foreground">Guest review links</h3>
      <p className="text-xs text-muted-foreground">
        Links clients created to share an open delivery. Each expires on its own and stops
        working while the delivery is locked. Revoke turns one off immediately.
      </p>
      {links.isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : links.isError ? (
        <p role="alert" className="text-sm text-muted-foreground">
          Review links couldn’t load.
        </p>
      ) : links.data?.length ? (
        <ul className="space-y-2">
          {links.data.map((link) => {
            const expired = Date.parse(link.expires_at) <= Date.now();
            const state = link.revoked_at ? "Revoked" : expired ? "Expired" : "Active";
            return (
              <li
                key={link.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border/60 bg-surface/40 p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {titleFor(link.delivery_id)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {state} · created {new Date(link.created_at).toLocaleDateString()} · expires{" "}
                    {new Date(link.expires_at).toLocaleDateString()} · opened {link.open_count}×
                  </p>
                </div>
                {state === "Active" && (
                  <button
                    type="button"
                    disabled={revokeLink.isPending}
                    onClick={() =>
                      confirm("Revoke this review link? It will stop opening immediately.") &&
                      revokeLink.mutate(link.id)
                    }
                    className="min-h-11 shrink-0 rounded-lg border border-destructive/40 px-3 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                  >
                    Revoke
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No review links yet.</p>
      )}
    </section>
  );
}
