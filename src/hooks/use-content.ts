import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { deleteContentItem } from "@/lib/content-management.functions";

export type ContentStatus = Database["public"]["Enums"]["content_status"];
export type SocialPlatform = Database["public"]["Enums"]["social_platform"];
export type ApprovalDecision = Database["public"]["Enums"]["approval_decision"];

export type ContentItem = Database["public"]["Tables"]["content_items"]["Row"];
export type PostVariant = Database["public"]["Tables"]["post_variants"]["Row"];
export type ApprovalRow = Database["public"]["Tables"]["approvals"]["Row"];
export type CommentRow = Database["public"]["Tables"]["comments"]["Row"];

export const PLATFORM_LABEL: Record<SocialPlatform, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  x: "X",
  pinterest: "Pinterest",
  threads: "Threads",
  bluesky: "Bluesky",
  gmb: "Google Business",
  snapchat: "Snapchat",
};

export const ALL_PLATFORMS: SocialPlatform[] = [
  "instagram",
  "facebook",
  "gmb",
  "tiktok",
  "youtube",
  "linkedin",
  "x",
  "pinterest",
  "threads",
];

export function useContentItems(workspaceId: string | null, status?: ContentStatus[]) {
  return useQuery({
    queryKey: ["content-items", workspaceId, status?.join(",") ?? "all"],
    enabled: !!workspaceId,
    queryFn: async () => {
      let q = supabase.from("content_items").select("*").eq("workspace_id", workspaceId!);
      if (status?.length) q = q.in("status", status);
      q = q.order("created_at", { ascending: false });
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as ContentItem[];
    },
  });
}

export function useContentItem(id: string | null) {
  return useQuery({
    queryKey: ["content-item", id],
    enabled: !!id,
    queryFn: async () => {
      const [{ data: item, error: e1 }, { data: variants, error: e2 }] = await Promise.all([
        supabase.from("content_items").select("*").eq("id", id!).maybeSingle(),
        supabase.from("post_variants").select("*").eq("content_item_id", id!),
      ]);
      if (e1) throw e1;
      if (e2) throw e2;
      return { item: item as ContentItem | null, variants: (variants ?? []) as PostVariant[] };
    },
  });
}

export function useCreateContentItem(workspaceId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      title?: string;
      primary_caption?: string;
      media_asset_ids?: string[];
      metadata?: ContentItem["metadata"];
      platforms: SocialPlatform[];
      platform_options?: Partial<Record<SocialPlatform, PostVariant["platform_options"]>>;
      scheduled_at?: string | null;
    }) => {
      if (!workspaceId) throw new Error("No workspace");
      const { data: user } = await supabase.auth.getUser();
      const { data: item, error } = await supabase
        .from("content_items")
        .insert({
          workspace_id: workspaceId,
          title: input.title ?? null,
          primary_caption: input.primary_caption ?? null,
          media_asset_ids: input.media_asset_ids ?? [],
          ...(input.metadata ? { metadata: input.metadata } : {}),
          scheduled_at: input.scheduled_at ?? null,
          status: "draft",
          created_by: user.user?.id,
        })
        .select()
        .single();
      if (error) throw error;

      if (input.platforms.length) {
        const rows = input.platforms.map((p) => ({
          content_item_id: item.id,
          workspace_id: workspaceId,
          platform: p,
          caption: input.primary_caption ?? "",
          platform_options: input.platform_options?.[p] ?? {},
        }));
        const { error: ve } = await supabase.from("post_variants").insert(rows);
        if (ve) throw ve;
      }
      return item as ContentItem;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["content-items"] });
    },
  });
}

export function useUpdateContentItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<ContentItem> }) => {
      const { error } = await supabase.from("content_items").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["content-items"] });
      qc.invalidateQueries({ queryKey: ["content-item", v.id] });
    },
  });
}

export function useUpdateVariant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<PostVariant> }) => {
      const { error } = await supabase.from("post_variants").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["content-item"] });
      void v;
    },
  });
}

export function useSyncPostVariants() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      contentId,
      workspaceId,
      platforms,
      primaryCaption,
      platformOptions,
    }: {
      contentId: string;
      workspaceId: string;
      platforms: SocialPlatform[];
      primaryCaption: string;
      platformOptions?: Partial<Record<SocialPlatform, PostVariant["platform_options"]>>;
    }) => {
      const { data: existing, error: readError } = await supabase
        .from("post_variants")
        .select("id,platform,enabled")
        .eq("content_item_id", contentId);
      if (readError) throw readError;

      const existingPlatforms = new Set((existing ?? []).map((variant) => variant.platform));
      const missing = platforms.filter((platform) => !existingPlatforms.has(platform));

      if (missing.length) {
        const { error } = await supabase.from("post_variants").insert(
          missing.map((platform) => ({
            content_item_id: contentId,
            workspace_id: workspaceId,
            platform,
            caption: primaryCaption,
            platform_options: platformOptions?.[platform] ?? {},
            enabled: true,
          })),
        );
        if (error) throw error;
      }

      if (platforms.length) {
        const { error } = await supabase
          .from("post_variants")
          .update({ enabled: true })
          .eq("content_item_id", contentId)
          .in("platform", platforms);
        if (error) throw error;
      }

      const removed = (existing ?? [])
        .filter((variant) => !platforms.includes(variant.platform))
        .map((variant) => variant.platform);
      if (removed.length) {
        const { error } = await supabase
          .from("post_variants")
          .update({ enabled: false })
          .eq("content_item_id", contentId)
          .in("platform", removed);
        if (error) throw error;
      }
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ["content-item", variables.contentId] });
    },
  });
}

export function usePublishAttempts(contentIds: string[]) {
  return useQuery({
    queryKey: ["publish-attempts", contentIds.join(",")],
    enabled: contentIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("publish_attempts")
        .select("*")
        .in("content_item_id", contentIds)
        .order("attempted_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useDeleteContentItem() {
  const qc = useQueryClient();
  const remove = useServerFn(deleteContentItem);
  return useMutation({
    mutationFn: async (id: string) => {
      await remove({ data: { contentId: id } });
    },
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: ["content-items"] });
      qc.removeQueries({ queryKey: ["content-item", id] });
      qc.invalidateQueries({ queryKey: ["publish-attempts"] });
    },
  });
}

export function useSubmitForApproval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      contentId: string;
      requestedAction: "publish_now" | "schedule";
      scheduledAt?: string | null;
    }) => {
      const { data, error } = await supabase.rpc("submit_content_for_approval", {
        _content_id: input.contentId,
        _requested_action: input.requestedAction,
        _scheduled_at: input.scheduledAt ?? undefined,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["content-items"] });
      qc.invalidateQueries({ queryKey: ["content-item"] });
    },
  });
}

export function useStaffContentRelease() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      contentId: string;
      releaseMode: "approval" | "direct";
      requestedAction: "publish_now" | "schedule";
      scheduledAt?: string | null;
    }) => {
      const { error } = await (
        supabase.rpc as unknown as (
          name: string,
          args: Record<string, unknown>,
        ) => Promise<{ error: Error | null }>
      )("staff_release_content", {
        _content_id: input.contentId,
        _release_mode: input.releaseMode,
        _requested_action: input.requestedAction,
        _scheduled_at: input.scheduledAt ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["content-items"] });
      qc.invalidateQueries({ queryKey: ["content-item"] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
    },
  });
}

export function useDecideApproval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      contentId: string;
      workspaceId: string;
      decision: ApprovalDecision;
      note?: string;
    }) => {
      const { error } = await supabase.rpc("decide_content_approval", {
        _content_id: input.contentId,
        _decision: input.decision,
        _note: input.note,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["content-items"] });
      qc.invalidateQueries({ queryKey: ["content-item"] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
    },
  });
}

export function useComments(contentId: string | null) {
  return useQuery({
    queryKey: ["comments", contentId],
    enabled: !!contentId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("comments")
        .select("*")
        .eq("content_item_id", contentId!)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as CommentRow[];
    },
  });
}

export function useAddComment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { contentId: string; workspaceId: string; body: string }) => {
      const { data: user } = await supabase.auth.getUser();
      const { error } = await supabase.from("comments").insert({
        content_item_id: input.contentId,
        workspace_id: input.workspaceId,
        author_id: user.user!.id,
        body: input.body,
      });
      if (error) throw error;
    },
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ["comments", v.contentId] }),
  });
}

export function useSocialConnections(workspaceId: string | null) {
  return useQuery({
    queryKey: ["social-connections", workspaceId],
    enabled: !!workspaceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("social_connections")
        .select("*")
        .eq("workspace_id", workspaceId!)
        .order("platform", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export type NotificationScope = {
  userId: string | null;
  workspaceId: string | null;
  includePersonal: boolean;
};

export function notificationQueryKey({ userId, workspaceId, includePersonal }: NotificationScope) {
  return ["notifications", userId, workspaceId, includePersonal] as const;
}

export function useNotifications(scope: NotificationScope) {
  const { userId, workspaceId, includePersonal } = scope;
  return useQuery({
    queryKey: notificationQueryKey(scope),
    enabled: Boolean(userId && workspaceId),
    queryFn: async () => {
      if (!userId || !workspaceId) return [];
      const query = supabase
        .from("notifications")
        .select("*")
        .eq("user_id", userId);
      const { data, error } = await (includePersonal
        ? query.or(`workspace_id.eq.${workspaceId},workspace_id.is.null`)
        : query.eq("workspace_id", workspaceId))
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 60_000,
  });
}

export async function markNotificationsRead(
  { userId, workspaceId, includePersonal }: NotificationScope,
  notificationId?: string,
) {
  if (!userId || !workspaceId) throw new Error("Choose a workspace first.");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || auth.user?.id !== userId) throw new Error("Please sign in again.");
  const query = supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", auth.user.id)
    .is("read_at", null);
  if (includePersonal) query.or(`workspace_id.eq.${workspaceId},workspace_id.is.null`);
  else query.eq("workspace_id", workspaceId);
  if (notificationId) query.eq("id", notificationId);
  const { error } = await query;
  if (error) throw error;
}
