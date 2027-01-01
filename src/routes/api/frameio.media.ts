import { createFileRoute } from "@tanstack/react-router";
import { matchesFrameioSearch } from "@/lib/frameio-library";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
  });

export const Route = createFileRoute("/api/frameio/media")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { requireExternalMediaWorkspace } = await import("@/lib/external-media.server");
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId : "";
        if (!workspaceId) return json({ error: "workspace_required" }, 400);
        const auth = await requireExternalMediaWorkspace(request, workspaceId);
        if (!auth) return json({ error: "not_authorized" }, 403);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error: sourceError } = await auth.db
          .from("workspace_frameio_sources" as never)
          .select("*")
          .eq("workspace_id", workspaceId)
          .maybeSingle();
        if (sourceError) return json({ error: "frameio_source_unavailable" }, 503);
        const source = data as unknown as {
          label: string;
          share_url: string;
          frameio_account_id: string | null;
          frameio_project_id: string | null;
          frameio_share_id: string | null;
          sync_status: string;
        } | null;
        if (!source) return json({ configured: true, connected: false, files: [] });

        // This handler reads with elevated access, so the payment hold has to be
        // applied here as well. Clients, and staff previewing as the client, get
        // the live answer on every request; staff managing the share are exempt.
        if (body.action !== "sync" && (auth.manageable !== true || body.asClient === true)) {
          const { data: unlocked } = await auth.db.rpc(
            "frameio_delivery_access_unlocked" as never,
            { _workspace_id: workspaceId } as never,
          );
          if ((unlocked as unknown) !== true)
            // Only the share's display name accompanies the locked state: no
            // file names, thumbnails or links are read from Frame.io.
            return json({
              configured: true,
              connected: false,
              locked: true,
              label: source.label,
              files: [],
            });
        }

        if (body.action === "status")
          return json({
            configured: true,
            connected: source.sync_status === "ready",
            label: source.label,
          });

        if (body.action === "sync") {
          const { requireDreamWaveOwner, resolveFrameioShare } =
            await import("@/lib/frameio.server");
          const owner = await requireDreamWaveOwner(request);
          if (!owner) return json({ error: "owner_required" }, 403);
          try {
            const resolved = await resolveFrameioShare(source.share_url);
            const { error } = await supabaseAdmin
              .from("workspace_frameio_sources" as never)
              .update({
                frameio_account_id: resolved.accountId,
                frameio_project_id: resolved.projectId,
                frameio_share_id: resolved.shareId,
                sync_status: "ready",
                sync_error: null,
              } as never)
              .eq("workspace_id", workspaceId);
            if (error) throw error;
            return json({ ready: true });
          } catch (error) {
            const message = error instanceof Error ? error.message : "frameio_sync_failed";
            await supabaseAdmin
              .from("workspace_frameio_sources" as never)
              .update({ sync_status: "error", sync_error: message } as never)
              .eq("workspace_id", workspaceId);
            return json(
              {
                error:
                  message === "frameio_reconnect_required" || message === "frameio_not_connected"
                    ? "Frame.io needs to be reconnected. Reconnect Frame.io in Settings, then sync again."
                    : message,
              },
              502,
            );
          }
        }

        if (
          !source.frameio_account_id ||
          !source.frameio_share_id ||
          source.sync_status !== "ready"
        )
          return json({ error: "frameio_share_not_ready" }, 409);

        let previewAsset: { external_file_id: string; mime_type: string } | null = null;
        if (body.action === "preview_url") {
          const assetId = typeof body.assetId === "string" ? body.assetId : "";
          if (!assetId) return json({ error: "asset_required" }, 400);
          const { data: assetData } = await auth.db
            .from("media_assets")
            .select("id,workspace_id,source_provider,external_file_id,mime_type")
            .eq("id", assetId)
            .maybeSingle();
          const asset = assetData as unknown as {
            workspace_id: string;
            source_provider: string | null;
            external_file_id: string | null;
            mime_type: string;
          } | null;
          if (
            !asset ||
            asset.workspace_id !== workspaceId ||
            asset.source_provider !== "frameio" ||
            !asset.external_file_id
          )
            return json({ error: "Media not found." }, 404);
          previewAsset = { external_file_id: asset.external_file_id, mime_type: asset.mime_type };
        }

        const { listFrameioShareFiles } = await import("@/lib/frameio.server");
        let allFiles;
        try {
          allFiles = await listFrameioShareFiles(
            source.frameio_account_id,
            source.frameio_share_id,
          );
        } catch (error) {
          const code = error instanceof Error ? error.message : "frameio_request_failed";
          if (code === "frameio_reconnect_required" || code === "frameio_not_connected") {
            await supabaseAdmin
              .from("workspace_frameio_sources" as never)
              .update({ sync_status: "error", sync_error: code } as never)
              .eq("workspace_id", workspaceId);
            return json(
              {
                error:
                  "Frame.io needs to be reconnected. Ask a Dream Wave owner to reconnect Frame.io in Settings.",
              },
              409,
            );
          }
          return json({ error: "Frame.io could not be reached. Try again in a moment." }, 502);
        }

        if (previewAsset) {
          const fileId = previewAsset.external_file_id;
          const listed = allFiles.find((file) => file.id === fileId);
          if (!listed)
            return json({ error: "This file is no longer in the assigned Frame.io gallery." }, 404);
          const { frameioFileThumbnailUrl, frameioFileOriginalUrl } =
            await import("@/lib/frameio.server");
          const { frameioOriginalPreviewKind } = await import("@/lib/frameio-media-preview");
          try {
            const thumbnail =
              (await frameioFileThumbnailUrl(source.frameio_account_id, fileId)) ??
              listed.thumbnailUrl;
            if (thumbnail) return json({ url: thumbnail, kind: "image" });
            const kind = frameioOriginalPreviewKind(previewAsset.mime_type);
            const original = kind
              ? await frameioFileOriginalUrl(source.frameio_account_id, fileId).catch(() => null)
              : null;
            if (kind && original) return json({ url: original, kind });
            return json({ error: "Frame.io is still preparing a preview for this file." }, 409);
          } catch {
            return json({ error: "Frame.io preview could not be loaded. Try again in a moment." }, 502);
          }
        }

        const query = typeof body.query === "string" ? body.query.trim().toLowerCase() : "";
        const files = allFiles.filter((file) => matchesFrameioSearch(file, query));

        if (body.action === "list") {
          const { listPostedFrameioFileIds } = await import("@/lib/frameio-posted.server");
          try {
            const posted = await listPostedFrameioFileIds(
              auth.db,
              workspaceId,
              source.frameio_account_id,
              source.frameio_share_id,
              new Set(files.map((file) => file.id)),
            );
            return json({
              files: files.map((file) => ({ ...file, posted: posted.has(file.id) })),
              label: source.label,
            });
          } catch {
            return json({ files, label: source.label });
          }
        }
        if (body.action !== "import") return json({ error: "invalid_action" }, 400);
        const ids = Array.isArray(body.fileIds)
          ? body.fileIds.filter((id): id is string => typeof id === "string")
          : [];
        if (!ids.length || ids.length > 20) return json({ error: "invalid_files" }, 400);
        const selected = files.filter((file) => ids.includes(file.id));
        if (selected.length !== new Set(ids).size)
          return json({ error: "file_not_in_assigned_share" }, 403);
        const imported: Array<{ id: string; name: string }> = [];
        for (const file of selected) {
          const row = {
            workspace_id: workspaceId,
            name: file.name,
            storage_path: null,
            mime_type: file.mediaType,
            size_bytes: file.sizeBytes,
            tags: [],
            uploaded_by: auth.user.id,
            source_provider: "frameio",
            external_file_id: file.id,
            external_parent_id: source.frameio_share_id,
            source_web_url: file.viewUrl,
            thumbnail_url: file.thumbnailUrl,
            width: file.width,
            height: file.height,
            duration_seconds: file.durationSeconds,
            source_metadata: {
              frameio_account_id: source.frameio_account_id,
              imported_at: new Date().toISOString(),
            },
          };
          const existing = await supabaseAdmin
            .from("media_assets")
            .select("id")
            .eq("workspace_id", workspaceId)
            .eq("source_provider", "frameio")
            .eq("external_file_id", file.id)
            .maybeSingle();
          const saved = existing.data?.id
            ? await supabaseAdmin
                .from("media_assets")
                .update(row as never)
                .eq("id", existing.data.id)
                .select("id,name")
                .single()
            : await supabaseAdmin
                .from("media_assets")
                .insert(row as never)
                .select("id,name")
                .single();
          if (saved.error) return json({ error: saved.error.message }, 500);
          imported.push(saved.data as { id: string; name: string });
        }
        return json({ imported });
      },
    },
  },
});
