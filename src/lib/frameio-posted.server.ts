import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { publishedMediaIds } from "@/lib/frameio-library";

export async function listPostedFrameioFileIds(
  db: SupabaseClient<Database>,
  workspaceId: string,
  accountId: string,
  shareId: string,
  fileIds: Set<string>,
) {
  const posted = new Set<string>();
  if (!fileIds.size) return posted;

  const assets = new Map<string, string>();
  const pageSize = 500;
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await db
      .from("media_assets")
      .select(
        "id,external_file_id,external_parent_id,frameio_account:source_metadata->>frameio_account_id",
      )
      .eq("workspace_id", workspaceId)
      .eq("source_provider", "frameio")
      .order("id")
      .range(start, start + pageSize - 1);
    if (error) throw error;
    for (const asset of data) {
      const sameSource = asset.frameio_account
        ? asset.frameio_account === accountId
        : asset.external_parent_id === shareId;
      if (sameSource && asset.external_file_id && fileIds.has(asset.external_file_id)) {
        assets.set(asset.id, asset.external_file_id);
      }
    }
    if (data.length < pageSize) break;
  }
  if (!assets.size) return posted;

  for (let start = 0; ; start += pageSize) {
    const { data, error } = await db
      .from("publish_attempts")
      .select(
        "media_ids:request_snapshot->waveosMediaAssetIds,content_items!inner(media_asset_ids)",
      )
      .eq("workspace_id", workspaceId)
      .eq("content_items.workspace_id", workspaceId)
      .eq("status", "success")
      .order("id")
      .range(start, start + pageSize - 1);
    if (error) throw error;
    for (const attempt of data) {
      for (const id of publishedMediaIds(
        attempt.media_ids,
        attempt.content_items.media_asset_ids,
      )) {
        const fileId = assets.get(id);
        if (fileId) posted.add(fileId);
      }
    }
    if (data.length < pageSize) break;
  }
  return posted;
}
