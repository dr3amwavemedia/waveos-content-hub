import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  generateReviewToken,
  hashReviewToken,
  isReviewTokenShape,
  reviewLinkExpiry,
} from "./delivery-share";
import { safeDeliveryDestination } from "./delivery-access";

/**
 * Creates a guest review link for an open delivery in a Dream Wave Media
 * client workspace. The caller must belong to the workspace (or be DWM staff)
 * and the delivery must be unlocked right now. Only the token's hash is saved;
 * the token is returned once and cannot be read back.
 */
export const createDeliveryReviewLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ workspaceId: z.string().uuid(), deliveryId: z.string().uuid().nullable() }),
  )
  .handler(async ({ data, context }) => {
    const client = context.supabase;
    const [member, staff] = await Promise.all([
      client.rpc("is_workspace_member", {
        _user_id: context.userId,
        _workspace_id: data.workspaceId,
      }),
      client.rpc("is_dream_wave_staff", { _user_id: context.userId }),
    ]);
    if (member.data !== true && staff.data !== true)
      throw new Error("This delivery isn't available to your account.");

    const { loadReviewTarget } = await import("./delivery-share.server");
    const target = await loadReviewTarget({
      workspace_id: data.workspaceId,
      delivery_id: data.deliveryId,
    });
    if (!target || target.dataSource !== "client_data")
      throw new Error("Sharing isn't available for this delivery.");
    if (target.blocked)
      throw new Error("This delivery is locked until the invoice is paid in full.");
    if (!safeDeliveryDestination(target.url))
      throw new Error("This delivery can't be shared. Please contact Dream Wave Media.");

    const token = generateReviewToken();
    const expiresAt = reviewLinkExpiry(Date.now());
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: link, error } = await supabaseAdmin
      .from("delivery_review_links")
      .insert({
        workspace_id: data.workspaceId,
        delivery_id: data.deliveryId,
        token_hash: await hashReviewToken(token),
        created_by: context.userId,
        expires_at: expiresAt,
      })
      .select("id")
      .single();
    if (error) {
      console.error("[review-link] create failed", error.code);
      throw new Error("The review link couldn't be created. Please try again.");
    }
    await supabaseAdmin.from("activity_logs").insert({
      workspace_id: data.workspaceId,
      actor_user_id: context.userId,
      action: "delivery_review_link_created",
      entity_type: "delivery_review_link",
      entity_id: link.id,
      safe_metadata: { delivery_id: data.deliveryId, expires_at: expiresAt },
    });
    return {
      token,
      expiresAt,
      title: target.title,
      businessName: target.businessName,
    };
  });

/** Dream Wave staff only: turns a review link off immediately. */
export const revokeDeliveryReviewLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ linkId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const staff = await context.supabase.rpc("is_dream_wave_staff", { _user_id: context.userId });
    if (staff.data !== true) throw new Error("Only Dream Wave Media staff can revoke review links.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: link, error } = await supabaseAdmin
      .from("delivery_review_links")
      .update({ revoked_at: new Date().toISOString(), revoked_by: context.userId })
      .eq("id", data.linkId)
      .is("revoked_at", null)
      .select("id,workspace_id,delivery_id")
      .maybeSingle();
    if (error) throw new Error("The review link couldn't be revoked. Please try again.");
    if (link)
      await supabaseAdmin.from("activity_logs").insert({
        workspace_id: link.workspace_id,
        actor_user_id: context.userId,
        action: "delivery_review_link_revoked",
        entity_type: "delivery_review_link",
        entity_id: link.id,
        safe_metadata: { delivery_id: link.delivery_id },
      });
    return { revoked: true };
  });

/** Public: what the guest landing page may show. Never the destination. */
export const getDeliveryReview = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().max(100) }))
  .handler(async ({ data }) => {
    if (!isReviewTokenShape(data.token)) return { available: false as const };
    const { resolveReviewLink } = await import("./delivery-share.server");
    const decision = await resolveReviewLink(data.token);
    if (decision.outcome !== "ok") return { available: false as const };
    return { available: true as const, title: decision.title, businessName: decision.businessName };
  });
