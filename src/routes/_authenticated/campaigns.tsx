import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { z } from "zod";
import { RequireFeature } from "@/components/app/require-feature";
import { useWorkspace } from "@/components/app/workspace-context";
import { useActualCurrentUser } from "@/hooks/use-waveos";
import { useCampaignManager } from "@/components/campaign/use-campaign-manager";
import { MobileCampaignManager } from "@/components/campaign/mobile-campaign-manager";
import { DesktopCampaignManager } from "@/components/campaign/desktop-campaign-manager";
import { CAMPAIGN_PHONE_QUERY, useMatchesMedia } from "@/hooks/use-matches-media";

export const Route = createFileRoute("/_authenticated/campaigns")({
  validateSearch: (search: Record<string, unknown>): { draft?: string } => ({
    draft: z.string().uuid().safeParse(search.draft).data,
  }),
  component: () => (
    <RequireFeature
      feature="can_use_campaign_manager"
      title="Campaign Manager is available with Current or Tidal"
      description="Upgrade your WaveOS plan to build and organize multi-post campaigns."
    >
      <CampaignManagerEntry />
    </RequireFeature>
  ),
  head: () => ({
    meta: [
      { title: "Campaign Manager — WaveOS" },
      {
        name: "description",
        content: "Build reviewable internal social campaign plans without auto-publishing.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Campaign Manager — WaveOS" },
      { property: "og:description", content: "Build and review your next social campaign plan." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function CampaignManagerEntry() {
  const { draft } = Route.useSearch();
  const { activeWorkspace } = useWorkspace();
  const { data: user } = useActualCurrentUser();
  if (!user) return null;
  return <CampaignManagerPage key={`${user.actualUserId}:${activeWorkspace?.id ?? "none"}:${draft ?? "default"}`} draftId={draft} />;
}

/** Phones get the five-step builder; tablets and desktop keep the existing layout. Both share one controller. */
function CampaignManagerPage({ draftId }: { draftId?: string }) {
  const navigate = Route.useNavigate();
  const controller = useCampaignManager(draftId, () => void navigate({ search: {} }));
  const phone = useMatchesMedia(CAMPAIGN_PHONE_QUERY);
  if (!controller.activeWorkspace) return null;
  if (draftId && (controller.workflowDraft.isError || (controller.workflowDraft.isSuccess && !controller.workflowDraft.data))) {
    return (
      <div className="space-y-3 p-4" role="alert">
        <p>This campaign draft could not be opened in this workspace.</p>
        <Link to="/campaigns" search={{ draft: undefined }} className="text-primary underline">Open Campaign Manager</Link>
      </div>
    );
  }
  if (phone === null || (draftId && !controller.handoffReady)) {
    return (
      <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading Campaign Manager…
      </div>
    );
  }
  return phone ? <MobileCampaignManager controller={controller} /> : <DesktopCampaignManager controller={controller} />;
}
