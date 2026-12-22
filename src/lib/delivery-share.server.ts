import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decideReviewLink, type ReviewLinkRow, type ReviewTarget } from "./delivery-share";

/** Live target state for a review link, read with elevated access on the server only. */
export async function loadReviewTarget(link: {
  workspace_id: string;
  delivery_id: string | null;
}): Promise<ReviewTarget | null> {
  const { data: workspace } = await supabaseAdmin
    .from("workspaces")
    .select("id,name,data_source")
    .eq("id", link.workspace_id)
    .maybeSingle();
  if (!workspace) return null;

  let title: string;
  let url: string | null;
  let availableSince: string;
  if (link.delivery_id) {
    const { data: delivery } = await supabaseAdmin
      .from("client_deliveries")
      .select("id,workspace_id,title,url,updated_at")
      .eq("id", link.delivery_id)
      .maybeSingle();
    if (!delivery || delivery.workspace_id !== link.workspace_id) return null;
    ({ title, url } = delivery);
    availableSince = delivery.updated_at;
  } else {
    const { data: source } = await supabaseAdmin
      .from("workspace_frameio_sources")
      .select("workspace_id,label,share_url,assigned_at")
      .eq("workspace_id", link.workspace_id)
      .maybeSingle();
    if (!source) return null;
    title = source.label;
    url = source.share_url;
    availableSince = source.assigned_at;
  }

  // Same hold the client portal uses; any failure counts as held.
  const { data: blocked, error } = await (
    supabaseAdmin.rpc as unknown as (
      name: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: boolean | null; error: { code?: string } | null }>
  )("delivery_payment_blocked", {
    _workspace_id: link.workspace_id,
    _available_since: availableSince,
    _delivery_id: link.delivery_id,
  });
  if (error) console.error("[review-link] hold check failed", error.code);

  return {
    dataSource: workspace.data_source,
    businessName: workspace.name,
    title,
    url,
    blocked: error ? true : blocked !== false,
  };
}

export function resolveReviewLink(token: unknown) {
  return decideReviewLink(token, {
    findByHash: async (tokenHash) => {
      const { data } = await supabaseAdmin
        .from("delivery_review_links")
        .select("id,workspace_id,delivery_id,expires_at,revoked_at")
        .eq("token_hash", tokenHash)
        .maybeSingle();
      return (data as ReviewLinkRow | null) ?? null;
    },
    loadTarget: loadReviewTarget,
  });
}

export async function recordReviewOpen(linkId: string) {
  const { data } = await supabaseAdmin
    .from("delivery_review_links")
    .select("open_count")
    .eq("id", linkId)
    .maybeSingle();
  await supabaseAdmin
    .from("delivery_review_links")
    .update({ last_opened_at: new Date().toISOString(), open_count: (data?.open_count ?? 0) + 1 })
    .eq("id", linkId);
}
