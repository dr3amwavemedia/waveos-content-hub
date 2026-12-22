import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { approvalBypassTargets, runApprovalBypass } from "./approval-bypass";

const RELEASE_ERRORS: Record<string, string> = {
  social_media_staff_required:
    "You are not assigned as a Social Manager for this workspace, so this post still needs approval.",
  schedule_time_must_be_future: "Choose a future date and time to schedule this post.",
  content_cannot_be_released: "This post can no longer be published or scheduled.",
  content_not_found: "Post not found.",
};

/**
 * Publish without approval. Only a Dream Wave Media Social Manager passes, and
 * the database release re-checks that person against the post's workspace.
 * It only releases the post: publishing still goes through publishContentItem
 * and the scheduler, with every connection and content check they apply.
 */
export const releaseContentWithoutApproval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      contentId: z.string().uuid(),
      action: z.enum(["publish_now", "schedule"]),
      scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const client = context.supabase;
    return runApprovalBypass(
      {
        loadRoles: async () => {
          const { data: rows, error } = await client
            .from("user_roles")
            .select("role,staff_type")
            .eq("user_id", context.userId);
          if (error) throw error;
          return rows ?? [];
        },
        loadItem: async () => {
          const { data: item, error } = await client
            .from("content_items")
            .select("id,workspace_id,status,title,metadata")
            .eq("id", data.contentId)
            .maybeSingle();
          if (error) throw error;
          return item;
        },
        loadTargets: async (workspaceId) => {
          const [variants, connections] = await Promise.all([
            client
              .from("post_variants")
              .select("platform,platform_options")
              .eq("content_item_id", data.contentId)
              .eq("workspace_id", workspaceId)
              .eq("enabled", true),
            client
              .from("social_connections")
              .select("platform,provider_account_id")
              .eq("workspace_id", workspaceId)
              .eq("connected", true)
              .eq("connection_state", "connected"),
          ]);
          if (variants.error) throw variants.error;
          if (connections.error) throw connections.error;
          return approvalBypassTargets(variants.data ?? [], connections.data ?? []);
        },
        release: async (action, scheduledAt) => {
          const { data: status, error } = await (
            client.rpc as unknown as (
              name: string,
              args: Record<string, unknown>,
            ) => Promise<{ data: string | null; error: { message: string } | null }>
          )("staff_release_content", {
            _content_id: data.contentId,
            _release_mode: "direct",
            _requested_action: action,
            _scheduled_at: scheduledAt,
          });
          if (error) {
            const known = Object.keys(RELEASE_ERRORS).find((key) => error.message.includes(key));
            throw new Error(known ? RELEASE_ERRORS[known] : "This post could not be released.");
          }
          return status ?? (action === "schedule" ? "scheduled" : "approved");
        },
        closePendingReview: async (note) => {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          // Closes the open review so it can never be decided later. The decision
          // is left untouched: the review was skipped, not approved or rejected.
          const { error } = await supabaseAdmin
            .from("approvals")
            .update({ note, decided_at: new Date().toISOString() })
            .eq("content_item_id", data.contentId)
            .eq("decision", "pending");
          if (error) console.error("approval bypass review note failed", error.code);
        },
        writeAudit: async (entry) => {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { error } = await supabaseAdmin
            .from("activity_logs")
            .insert({ ...entry, safe_metadata: entry.safe_metadata as unknown as NonNullable<Json> });
          if (error) {
            console.error("approval bypass audit failed", error.message);
            throw new Error(
              "The post was released, but its audit record could not be saved. Tell an admin before publishing.",
            );
          }
        },
      },
      { userId: context.userId, action: data.action, scheduledAt: data.scheduledAt ?? null },
    );
  });
