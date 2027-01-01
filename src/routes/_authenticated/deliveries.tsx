import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, File, Film, Image as ImageIcon, Video } from "lucide-react";
import { DeliveryCard } from "@/components/app/layer1-overview";
import { FrameioLibrary, FrameioPostedBadge } from "@/components/media/frameio-library";
import { frameioMediaKind } from "@/lib/frameio-library";
import { DeliveryGallery } from "@/components/deliveries/delivery-gallery";
import { useWorkspace } from "@/components/app/workspace-context";
import { useClientDeliveries } from "@/hooks/use-client-deliveries";
import { useImpersonateClient } from "@/hooks/use-impersonation";
import { LockedDeliveryCard } from "@/components/deliveries/locked-delivery-card";
import { ShareDeliveryButton } from "@/components/deliveries/share-delivery-button";
import {
  getFrameioWorkspaceStatus,
  listFrameioWorkspaceMedia,
  type FrameioProviderFile,
} from "@/hooks/use-frameio";
import { isValidHttpsUrl } from "@/lib/url-validation";
export const Route = createFileRoute("/_authenticated/deliveries")({
  component: YourContentRoute,
  head: () => ({ meta: [{ title: "Your Content — WaveOS" }] }),
});
function YourContentRoute() {
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;
  const deliveriesQ = useClientDeliveries(workspaceId);
  const { on: viewingAsClient } = useImpersonateClient();
  const frameioQ = useQuery({
    queryKey: ["your-content", "frameio", workspaceId, viewingAsClient],
    enabled: !!workspaceId,
    staleTime: 60_000,
    refetchOnWindowFocus: "always",
    refetchInterval: (query) => (query.state.data?.locked ? 20_000 : false),
    queryFn: async () => {
      const status = await getFrameioWorkspaceStatus(workspaceId!);
      if (status.locked) return { locked: true as const, files: [], label: status.label ?? null };
      if (!status.connected) return null;
      return { locked: false as const, ...(await listFrameioWorkspaceMedia(workspaceId!, "")) };
    },
    retry: false,
  });
  const frameioLocked = frameioQ.data?.locked === true;
  if (!workspaceId)
    return (
      <p className="py-8 text-sm text-muted-foreground">
        Choose a workspace to see its deliveries.
      </p>
    );
  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">Your library</p>
        <h1 className="mt-2 text-3xl font-semibold">Your Content</h1>
      </header>
      <DeliveryGallery
        key={workspaceId}
        workspaceId={workspaceId}
        name={activeWorkspace?.name ?? "Your collection"}
        hideFrameio={viewingAsClient && frameioLocked}
      />
      <section id="delivery-links" className="scroll-mt-24 space-y-3">
        <h2 className="text-lg font-semibold">Project links and deliverables</h2>
        {deliveriesQ.isLoading ? (
          <p role="status">Loading project links…</p>
        ) : deliveriesQ.isError ? (
          <div role="alert" className="rounded-xl border border-border p-4">
            Project links couldn’t load.{" "}
            <button
              type="button"
              className="min-h-11 px-3 text-primary"
              onClick={() => deliveriesQ.refetch()}
            >
              Try again
            </button>
          </div>
        ) : deliveriesQ.data?.length ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {deliveriesQ.data.map((delivery) => (
              <DeliveryCard key={delivery.id} delivery={delivery} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Your project links will appear here when delivered.
          </p>
        )}
      </section>
      {frameioQ.isLoading ? (
        <p role="status" className="text-sm text-muted-foreground">
          Checking connected media…
        </p>
      ) : frameioQ.isError ? (
        <div role="alert" className="rounded-xl border border-border p-4 text-sm">
          Connected media is temporarily unavailable.{" "}
          <button
            type="button"
            className="min-h-11 px-3 text-primary"
            onClick={() => frameioQ.refetch()}
          >
            Try again
          </button>
        </div>
      ) : frameioLocked ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Frame.io delivery</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            <LockedDeliveryCard
              title={frameioQ.data?.label ?? "Your Frame.io delivery"}
              meta="Frame.io media"
              icon={<Film className="h-5 w-5" />}
            />
          </div>
        </section>
      ) : (
        frameioQ.data && (
          <section className="space-y-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-primary">
                Complete Frame.io delivery
              </p>
              <h2 className="mt-1 text-lg font-semibold">
                {frameioQ.data.label ?? "Connected media"}
              </h2>
            </div>
            <ShareDeliveryButton
              deliveryId={null}
              title={frameioQ.data.label ?? "Frame.io delivery"}
              locked={false}
              canOpen
            />
            <FrameioLibrary
              key={workspaceId}
              files={frameioQ.data.files}
              gridClassName="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
              renderFile={(file) => <FrameioCard key={file.id} file={file} />}
            />
          </section>
        )
      )}
    </div>
  );
}

function FrameioCard({ file }: { file: FrameioProviderFile }) {
  const kind = frameioMediaKind(file.mediaType, file.name);
  const KindIcon = kind === "video" ? Video : kind === "photo" ? ImageIcon : File;
  const kindLabel = kind === "video" ? "Video" : kind === "photo" ? "Photo" : "File";
  // Frame.io thumbnail links are signed and can expire; fall back to the icon.
  const [thumbFailed, setThumbFailed] = useState(false);
  return (
    <article className="surface-card overflow-hidden">
      <div className="relative aspect-square bg-elevated">
        {isValidHttpsUrl(file.thumbnailUrl) && !thumbFailed ? (
          <img
            src={file.thumbnailUrl!}
            alt={file.name}
            className="h-full w-full object-cover"
            loading="lazy"
            onError={() => setThumbFailed(true)}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <KindIcon className="h-8 w-8" />
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-full bg-background/80 px-2 py-1 text-[10px] font-semibold text-foreground backdrop-blur">
          {kindLabel}
        </span>
      </div>
      <div className="space-y-2 p-3">
        <div className="flex items-center gap-2">
          <KindIcon className="h-4 w-4 shrink-0 text-primary" />
          <p className="truncate text-sm font-medium text-foreground" title={file.name}>
            {file.name}
          </p>
        </div>
        {file.posted && <FrameioPostedBadge />}
        {!!file.folderPath.length && (
          <p className="truncate text-[11px] text-muted-foreground" title={file.folderPath.join(" / ")}>
            {file.folderPath.join(" / ")}
          </p>
        )}
        {isValidHttpsUrl(file.viewUrl) && (
          <a
            href={file.viewUrl!}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Frame.io
          </a>
        )}
      </div>
    </article>
  );
}
