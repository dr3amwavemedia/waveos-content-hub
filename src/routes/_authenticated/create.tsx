import { RequireFeature } from "@/components/app/require-feature";
import { scheduledMediaFailureMessage } from "@/lib/publish-failure-guidance";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DriveAuthorizedBrowser } from "@/components/media/drive-authorized-browser";
import {
  studioPostKey,
  studioReturnedMedia,
  type StudioPostSnapshot,
} from "@/lib/studio-post-handoff";
import {
  prepareDriveBrowserReturn,
  driveCheckpointKey,
  drivePickerOutcome,
  isIosHomeScreen,
  requiresExternalSafariForDrive,
  safariOpenUrl,
} from "@/lib/drive-picker-return";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  CalendarClock,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Cloud,
  FileImage,
  FileText,
  FileVideo,
  FolderOpen,
  ImagePlus,
  Loader2,
  MoreHorizontal,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { publishContentItem } from "@/lib/publish.functions";
import { waveAssist } from "@/lib/wave-assist.functions";
import { SOCIAL_PLATFORM_GUIDANCE } from "@/lib/social-platform-guidance";
import { preflightMediaAsset } from "@/lib/media-preflight";
import { VideoCoverChooser } from "@/components/social/video-cover-chooser";
import { readVideoCover, type VideoCover } from "@/lib/post-video-cover";
import { alsoPublishStory, STORY_PLATFORMS } from "@/lib/post-story-destination";

import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/app/empty-state";
import { useWorkspace } from "@/components/app/workspace-context";
import {
  getMediaPreview,
  useMediaAssets,
  useMediaStorageUsage,
  useUploadAsset,
} from "@/hooks/use-media";
import type { MediaAsset } from "@/hooks/use-media";
import { mediaThumbRenderKind } from "@/lib/frameio-media-preview";
import type { DuplicateGuardMatch } from "@/lib/publish-fingerprint";
import { destinationHeadline, destinationLines, sameDestinations } from "@/lib/publish-targets";
import {
  getExternalMediaStatus,
  getGooglePickerToken,
  importExternalMedia,
  listExternalMedia,
  startGoogleDriveFullConnection,
  startGoogleDriveMobilePicker,
  startExternalMediaConnection,
  type ExternalMediaProvider,
  type ExternalProviderFile,
  type ExternalProviderFolder,
} from "@/hooks/use-external-media";
import {
  getFrameioWorkspaceStatus,
  importFrameioWorkspaceMedia,
  listFrameioWorkspaceMedia,
  type FrameioProviderFile,
} from "@/hooks/use-frameio";
import {
  ALL_PLATFORMS,
  PLATFORM_LABEL,
  useContentItem,
  useCreateContentItem,
  useDeleteContentItem,
  useSocialConnections,
  useSubmitForApproval,
  useUpdateContentItem,
  useUpdateVariant,
  useSyncPostVariants,
  type PostVariant,
  type SocialPlatform,
} from "@/hooks/use-content";
import { PenSquare } from "lucide-react";
import { formatInTimeZone, isoToDateTimeLocal, zonedDateTimeToIso } from "@/lib/date-time";
import { usePermissions } from "@/hooks/use-permissions";
import { supabase } from "@/integrations/supabase/client";
import {
  getContentReviewAccess,
  saveContentReview,
  decideContentReview,
} from "@/lib/content-review.functions";
import { canManageContentReview } from "@/lib/content-review";
import { useCurrentUser } from "@/hooks/use-waveos";

export const Route = createFileRoute("/_authenticated/create")({
  component: () => (
    <RequireFeature
      feature="can_connect_socials"
      title="Social content creation isn't included in your plan"
      description="Social planning and post creation are available on Full Retainer and Social Management plans."
    >
      <CreatePost />
    </RequireFeature>
  ),
  validateSearch: (
    s: Record<string, unknown>,
  ): {
    id?: string;
    media?: string;
    driveMedia?: string;
    driveError?: string;
    studio?: string;
    destination?: "feed" | "story";
    brief?: string;
    briefWorkspace?: string;
  } => ({
    ...(typeof s.studio === "string" ? { studio: s.studio } : {}),
    ...(typeof s.brief === "string" && s.brief.length <= 6000 ? { brief: s.brief } : {}),
    ...(typeof s.briefWorkspace === "string" ? { briefWorkspace: s.briefWorkspace } : {}),
    ...(typeof s.id === "string" ? { id: s.id } : {}),
    ...(typeof s.media === "string" ? { media: s.media } : {}),
    ...(typeof s.drive_media === "string" && s.drive_media.length <= 800
      ? { driveMedia: s.drive_media }
      : {}),
    ...(typeof s.drive_error === "string" && s.drive_error.length <= 80
      ? { driveError: s.drive_error }
      : {}),
    ...(s.destination === "feed" || s.destination === "story"
      ? { destination: s.destination }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "Create Post — WaveOS" },
      { name: "description", content: "Review and draft social content in your WaveOS workspace." },
      { property: "og:title", content: "Create Post — WaveOS" },
      {
        property: "og:description",
        content: "Review and draft social content in your WaveOS workspace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

function CreatePost() {
  const { activeWorkspace } = useWorkspace();
  const { can } = usePermissions();
  const canUseAiAssist = can("can_use_ai_tools");
  const canSchedule = can("can_schedule_content");
  const navigate = useNavigate();
  const search = Route.useSearch();
  const qc = useQueryClient();

  const workspaceId = activeWorkspace?.id ?? null;
  const { data: reviewUser } = useCurrentUser();
  const reviewAccessFn = useServerFn(getContentReviewAccess);
  const saveReviewFn = useServerFn(saveContentReview);
  const decideReviewFn = useServerFn(decideContentReview);
  const reviewAccess = useQuery({
    queryKey: ["content-review-access", workspaceId, reviewUser?.userId],
    enabled: Boolean(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error("No workspace selected.");
      return reviewAccessFn({ data: { workspaceId } });
    },
  });
  const [reviewEditing, setReviewEditing] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const [reviewVariantEdits, setReviewVariantEdits] = useState<
    Record<string, Partial<PostVariant>>
  >({});
  const workspaceTimeZone = activeWorkspace?.timezone ?? "UTC";
  const [savedId, setSavedId] = useState<string | null>(search.id ?? null);
  const editingId = search.id ?? savedId ?? null;
  const existing = useContentItem(editingId);
  const existingMetadata = existing.data?.item?.metadata;
  const restoringAgentPlatforms =
    existingMetadata && typeof existingMetadata === "object" && !Array.isArray(existingMetadata) &&
    existingMetadata.source === "my_agent" && existing.data?.variants.length === 0;
  const socialConnections = useSocialConnections(workspaceId);
  const composerAssets = useMediaAssets(workspaceId, {});
  const create = useCreateContentItem(workspaceId);
  const update = useUpdateContentItem();
  const updateVariant = useUpdateVariant();
  const syncVariants = useSyncPostVariants();
  const del = useDeleteContentItem();
  const submitForApproval = useSubmitForApproval();

  const [title, setTitle] = useState("");
  const briefApplied = useRef<string | null>(null);
  const [pendingBrief, setPendingBrief] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [campaignBrief, setCampaignBrief] = useState("");
  const [platforms, setPlatforms] = useState<SocialPlatform[]>([]);
  const [pickedMedia, setPickedMedia] = useState<string[]>([]);
  const [videoCover, setVideoCover] = useState<VideoCover | null>(null);
  const [alsoStory, setAlsoStory] = useState(false);
  const [scheduledAt, setScheduledAt] = useState<string>("");
  const [activePlatform, setActivePlatform] = useState<SocialPlatform>("instagram");
  const [draftPlatformOptions, setDraftPlatformOptions] = useState<
    Partial<Record<SocialPlatform, { contentType?: "story" }>>
  >({});
  const [showLibrary, setShowLibrary] = useState(false);
  const restoredStudio = useRef<string | null>(null);
  const restoredDrive = useRef<string | null>(null);
  const [driveReturnNotice, setDriveReturnNotice] = useState<string | null>(null);
  const restoredMobileDrive = useRef<string | null>(null);

  useEffect(() => {
    if (
      search.studio ||
      !search.media ||
      editingId ||
      pickedMedia.length ||
      composerAssets.isPending
    )
      return;
    setPickedMedia([search.media]);
    const handedOffAsset = composerAssets.data?.find((asset) => asset.id === search.media);
    const mediaLabel = handedOffAsset?.mime_type.startsWith("video/") ? "Video" : "Media";
    if (search.destination === "story") {
      setPlatforms(["instagram"]);
      setActivePlatform("instagram");
      setDraftPlatformOptions({ instagram: { contentType: "story" } });
      toast.success(`${mediaLabel} added to an Instagram Story draft.`);
    } else {
      toast.success(`${mediaLabel} added to this feed post draft.`);
    }
  }, [
    composerAssets.data,
    composerAssets.isPending,
    editingId,
    pickedMedia.length,
    search.destination,
    search.media,
  ]);

  const mediaHandoff = !search.studio && !search.id && search.media && search.destination;
  const draftStorageKey = workspaceId
    ? `waveos-create-draft-${workspaceId}${mediaHandoff ? `-${search.destination}-${search.media}` : ""}`
    : null;

  useEffect(() => {
    if (
      search.brief &&
      search.briefWorkspace === workspaceId &&
      !editingId &&
      briefApplied.current !== search.brief
    ) {
      briefApplied.current = search.brief;
      const stored = draftStorageKey ? window.localStorage.getItem(draftStorageKey) : null;
      if (stored) setPendingBrief(search.brief);
      else {
        setTitle("Research-inspired content");
        setCaption(search.brief);
      }
    }
  }, [search.brief, search.briefWorkspace, workspaceId, editingId]);

  useEffect(() => {
    if (search.studio || !draftStorageKey || savedId) return;

    const storedDraft = window.localStorage.getItem(draftStorageKey);

    if (!storedDraft) return;

    try {
      const parsed = JSON.parse(storedDraft);

      if (typeof parsed.title === "string") {
        setTitle(parsed.title);
      }

      if (typeof parsed.caption === "string") {
        setCaption(parsed.caption);
      }

      if (Array.isArray(parsed.platforms)) {
        const validPlatforms = parsed.platforms.filter(
          (platform: unknown): platform is SocialPlatform =>
            typeof platform === "string" && ALL_PLATFORMS.includes(platform as SocialPlatform),
        );

        if (validPlatforms.length > 0) {
          setPlatforms(validPlatforms);
          setActivePlatform(validPlatforms[0]);
        }
      }

      if (Array.isArray(parsed.pickedMedia)) {
        const restoredMedia = parsed.pickedMedia.filter(
          (mediaId: unknown): mediaId is string => typeof mediaId === "string",
        );
        setPickedMedia(restoredMedia);
        setVideoCover(readVideoCover(parsed, restoredMedia));
      }

      if (typeof parsed.scheduledAt === "string") {
        setScheduledAt(parsed.scheduledAt);
      }
      setAlsoStory(alsoPublishStory(parsed));

      if (parsed.platformOptions && typeof parsed.platformOptions === "object") {
        const restored = Object.fromEntries(
          Object.entries(parsed.platformOptions).filter(
            ([platform, options]) =>
              ALL_PLATFORMS.includes(platform as SocialPlatform) &&
              options &&
              typeof options === "object" &&
              (options as { contentType?: unknown }).contentType === "story",
          ),
        ) as Partial<Record<SocialPlatform, { contentType?: "story" }>>;
        setDraftPlatformOptions(restored);
      }
    } catch {
      window.localStorage.removeItem(draftStorageKey);
    }
  }, [draftStorageKey, savedId]);
  useEffect(() => {
    if (!draftStorageKey || savedId) return;

    const timeout = window.setTimeout(() => {
      const hasDraftContent =
        title.trim().length > 0 ||
        caption.trim().length > 0 ||
        pickedMedia.length > 0 ||
        scheduledAt.length > 0;

      if (!hasDraftContent) {
        window.localStorage.removeItem(draftStorageKey);
        return;
      }

      window.localStorage.setItem(
        draftStorageKey,
        JSON.stringify({
          title,
          caption,
          platforms,
          pickedMedia,
          scheduledAt,
          videoCover,
          alsoPublishToStory: alsoStory,
          platformOptions: draftPlatformOptions,
        }),
      );
    }, 600);

    return () => window.clearTimeout(timeout);
  }, [
    draftStorageKey,
    savedId,
    title,
    caption,
    platforms,
    pickedMedia,
    scheduledAt,
    draftPlatformOptions,
    videoCover,
    alsoStory,
  ]);
  useEffect(() => {
    if (search.studio) return;
    if (!existing.data?.item) return;
    const it = existing.data.item;
    const metadata =
      it.metadata && typeof it.metadata === "object"
        ? (it.metadata as Record<string, unknown>)
        : {};
    const isCampaignDraft =
      metadata.source === "campaign_manager" || metadata.source === "my_agent_campaign";
    const legacyPlanningCaption =
      typeof it.primary_caption === "string" &&
      /^Draft an organic\b/i.test(it.primary_caption.trim());
    const needsCampaignCaption =
      isCampaignDraft &&
      (metadata.captionState === "needs_generation" ||
        legacyPlanningCaption ||
        !it.primary_caption?.trim());

    setTitle(it.title ?? "");
    setCampaignBrief(
      typeof metadata.campaignBrief === "string" && metadata.campaignBrief.trim()
        ? metadata.campaignBrief
        : legacyPlanningCaption
          ? (it.primary_caption ?? "")
          : "",
    );
    setCaption(needsCampaignCaption ? "" : (it.primary_caption ?? ""));
    setPickedMedia(it.media_asset_ids ?? []);
    setVideoCover(readVideoCover(it.metadata, it.media_asset_ids ?? []));
    setAlsoStory(alsoPublishStory(it.metadata));
    setScheduledAt(it.scheduled_at ? isoToDateTimeLocal(it.scheduled_at, workspaceTimeZone) : "");

    const vp = existing.data.variants.filter((v) => v.enabled).map((v) => v.platform);
    if (vp.length) {
      setPlatforms(vp);
      setActivePlatform(vp[0]);
    } else if (restoringAgentPlatforms && Array.isArray(metadata.platforms)) {
      const plannedPlatforms = Array.from(new Set(metadata.platforms.filter(
        (platform): platform is SocialPlatform => ALL_PLATFORMS.includes(platform as SocialPlatform),
      )));
      setPlatforms(plannedPlatforms);
      if (plannedPlatforms[0]) setActivePlatform(plannedPlatforms[0]);
      const contentType = metadata.placement === "story" || metadata.placement === "reel" ? metadata.placement : null;
      if (contentType) {
        setDraftPlatformOptions(Object.fromEntries(plannedPlatforms.map((platform) => [platform, { contentType }])));
      }
    } else if (
      isCampaignDraft &&
      typeof metadata.platform === "string" &&
      ALL_PLATFORMS.includes(metadata.platform as SocialPlatform)
    ) {
      const plannedPlatform = metadata.platform as SocialPlatform;
      setPlatforms([plannedPlatform]);
      setActivePlatform(plannedPlatform);
      if (metadata.contentFormat === "story") {
        setDraftPlatformOptions({ [plannedPlatform]: { contentType: "story" } });
      }
    }
    setSavedId(it.id);
  }, [existing.data?.item?.id]);
  useEffect(() => {
    if (!workspaceId || search.studio || (editingId && !existing.data?.item)) return;
    const key = driveCheckpointKey(workspaceId, editingId);
    if (restoredDrive.current === key) return;
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return;
      const snapshot = JSON.parse(raw) as StudioPostSnapshot;
      if (snapshot.workspaceId !== workspaceId || snapshot.id !== editingId) return;
      setTitle(snapshot.title);
      setCaption(snapshot.caption);
      setPlatforms(
        snapshot.platforms.filter((platform): platform is SocialPlatform =>
          ALL_PLATFORMS.includes(platform as SocialPlatform),
        ),
      );
      setPickedMedia(snapshot.pickedMedia);
      setScheduledAt(snapshot.scheduledAt);
      setDraftPlatformOptions(snapshot.platformOptions);
      setVideoCover(readVideoCover(snapshot, snapshot.pickedMedia));
      setAlsoStory(alsoPublishStory(snapshot));
      restoredDrive.current = key;
      sessionStorage.removeItem(key);
      setDriveReturnNotice(
        "Your post was restored after leaving Google Drive. No files were added by that return.",
      );
    } catch {
      setDriveReturnNotice(
        "Your post was restored after leaving Google Drive. No files were added by that return.",
      );
    }
  }, [workspaceId, editingId, existing.data?.item?.id, search.studio]);
  useEffect(() => {
    if (!editingId || !existing.data?.item || (!search.driveMedia && !search.driveError)) return;
    const key = `${editingId}:${search.driveMedia ?? ""}:${search.driveError ?? ""}`;
    if (restoredMobileDrive.current === key) return;
    restoredMobileDrive.current = key;
    if (search.driveMedia) {
      const ids = search.driveMedia
        .split(",")
        .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
        .slice(0, 20);
      setPickedMedia((current) => [...new Set([...current, ...ids])]);
      setDriveReturnNotice(
        ids.length
          ? `${ids.length} Google Drive item${ids.length === 1 ? " was" : "s were"} added to this saved draft. Review and save when ready.`
          : "Google Drive returned without a supported file.",
      );
    } else {
      setDriveReturnNotice(
        search.driveError === "google_account_mismatch"
          ? "Google Drive used a different account than the one connected to this workspace. No files were added."
          : "Google Drive closed without adding files. Your saved draft is unchanged.",
      );
    }
  }, [editingId, existing.data?.item, search.driveError, search.driveMedia]);
  useEffect(() => {
    if (!search.studio || !workspaceId || restoredStudio.current === search.studio) return;

    try {
      const raw = sessionStorage.getItem(studioPostKey(workspaceId, search.studio));
      if (!raw) return;

      const snapshot = JSON.parse(raw) as StudioPostSnapshot;
      if (snapshot.workspaceId !== workspaceId || snapshot.id !== search.id) return;

      const restoredPlatforms = snapshot.platforms.filter((platform): platform is SocialPlatform =>
        ALL_PLATFORMS.includes(platform as SocialPlatform),
      );

      setTitle(snapshot.title);
      setCaption(snapshot.caption);
      setPlatforms(restoredPlatforms);
      if (restoredPlatforms[0]) setActivePlatform(restoredPlatforms[0]);
      setPickedMedia(studioReturnedMedia(snapshot, search.media));
      setScheduledAt(snapshot.scheduledAt);
      setDraftPlatformOptions(snapshot.platformOptions);
      setVideoCover(readVideoCover(snapshot, snapshot.pickedMedia));
      setAlsoStory(alsoPublishStory(snapshot));
      setSavedId(snapshot.id ?? null);
      restoredStudio.current = search.studio;
    } catch {
      toast.error("The originating post could not be restored. Your saved posts are unchanged.");
    }
  }, [search.studio, search.media, workspaceId, search.id]);

  const publishFn = useServerFn(publishContentItem);
  const assist = useServerFn(waveAssist);

  const [publishing, setPublishing] = useState<null | "now" | "schedule">(null);
  const [duplicateGuard, setDuplicateGuard] = useState<{
    contentId: string;
    matches: DuplicateGuardMatch[];
    expectedPlatforms: SocialPlatform[];
    expectedAlsoStory: boolean;
  } | null>(null);
  const [assisting, setAssisting] = useState(false);

  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    if (saveStatus === "saved") {
      setSaveStatus("idle");
    }
  }, [title, caption, platforms, pickedMedia, scheduledAt, videoCover, alsoStory]);
  const accountSelections = Object.fromEntries(
    (existing.data?.variants ?? []).map((variant) => [
      variant.platform,
      ((variant.platform_options ?? {}) as { accountIds?: string[] }).accountIds ?? [],
    ]),
  );
  const destinations = destinationLines(platforms, socialConnections.data ?? [], accountSelections);
  const destinationTitle = destinationHeadline(destinations);
  const storyDestinations = platforms.filter((platform) => {
    if (!STORY_PLATFORMS.includes(platform)) return false;
    const variant = existing.data?.variants.find((row) => row.platform === platform);
    const options = (variant?.platform_options ?? draftPlatformOptions[platform]) as { contentType?: string } | undefined;
    return options?.contentType !== "story" && (socialConnections.data ?? []).some(
      (connection) => connection.platform === platform && connection.provider === "zernio" &&
        connection.connected && connection.connection_state === "connected",
    );
  });
  const storyReady = storyDestinations.length > 0 && pickedMedia.length === 1;
  const status = existing.data?.item?.status ?? "draft";
  const mediaFailure = scheduledMediaFailureMessage(status, existing.data?.item?.metadata);
  const isReview = status === "in_review";
  const canManageReview =
    reviewAccess.data?.canManage === true &&
    canManageContentReview(reviewUser?.roles ?? [], activeWorkspace?.role ?? null);
  const locked =
    status === "published" ||
    status === "publishing" ||
    (isReview && (!canManageReview || !reviewEditing)) ||
    reviewBusy;
  const displayVariants = (existing.data?.variants ?? []).map((variant) => ({
    ...variant,
    ...reviewVariantEdits[variant.id],
  }));

  if (!activeWorkspace) {
    return (
      <EmptyState
        icon={PenSquare}
        title="No workspace selected"
        body="Ask Dream Wave Media to add you to a workspace to start creating posts."
      />
    );
  }

  async function ensureSaved(
    primaryCaption = caption,
    mediaIds = pickedMedia,
  ): Promise<string | null> {
    if (!workspaceId) return null;
    const cover = readVideoCover({ videoCover }, mediaIds);
    if (isReview) {
      const item = existing.data?.item;
      if (!item || !canManageReview || !reviewEditing)
        throw new Error("Enter Edit review before saving changes.");
      await saveReviewFn({
        data: {
          contentId: item.id,
          expectedUpdatedAt: item.updated_at,
          title,
          caption: primaryCaption,
          mediaIds,
          scheduledAt: scheduledAt ? zonedDateTimeToIso(scheduledAt, workspaceTimeZone) : null,
          platforms,
          variants: Object.entries(reviewVariantEdits).map(([id, patch]) => ({
            id,
            caption: patch.caption,
            platform_options: patch.platform_options as Record<string, unknown> | undefined,
          })),
        },
      });
      setReviewVariantEdits({});
      await qc.invalidateQueries({ queryKey: ["content-item", item.id] });
      await qc.invalidateQueries({ queryKey: ["content-items"] });
      return item.id;
    }
    if (savedId) {
      const existingMetadata = existing.data?.item?.metadata;
      const metadata = existingMetadata && typeof existingMetadata === "object" && !Array.isArray(existingMetadata)
        ? { ...existingMetadata } : {};
      const hadVideoCover = "videoCover" in metadata;
      const hadStory = "alsoPublishToStory" in metadata;
      await update.mutateAsync({
        id: savedId,
        patch: {
          title: title || null,
          primary_caption: primaryCaption || null,
          media_asset_ids: mediaIds,
          scheduled_at: scheduledAt ? zonedDateTimeToIso(scheduledAt, workspaceTimeZone) : null,
          ...(cover || hadVideoCover || alsoStory || hadStory ? {
            metadata: { ...metadata, videoCover: cover, alsoPublishToStory: alsoStory },
          } : {}),
        },
      });
      await syncVariants.mutateAsync({
        contentId: savedId,
        workspaceId,
        platforms,
        primaryCaption,
        platformOptions: draftPlatformOptions,
      });
      return savedId;
    }
    const item = await create.mutateAsync({
      title,
      primary_caption: primaryCaption,
      media_asset_ids: mediaIds,
      platforms,
      ...(cover || alsoStory ? { metadata: { videoCover: cover, alsoPublishToStory: alsoStory } } : {}),
      platform_options: draftPlatformOptions,
      scheduled_at: scheduledAt ? zonedDateTimeToIso(scheduledAt, workspaceTimeZone) : null,
    });
    setSavedId(item.id);
    // The saved post now owns this content; a leftover local draft must not
    // pre-fill the next new post with these platforms or captions.
    if (draftStorageKey) window.localStorage.removeItem(draftStorageKey);
    return item.id;
  }

  async function handleSaveDraft() {
    if (!workspaceId) return;

    // A draft belongs to the workspace and may be saved before choosing any destination.
    // Publishing and scheduling still require an explicit platform selection.
    setSaveStatus("saving");

    try {
      const wasNewDraft = !savedId;
      const id = await ensureSaved();

      if (!id) {
        setSaveStatus("error");
        return;
      }

      if (wasNewDraft) {
        navigate({
          to: "/create",
          search: { id },
          replace: true,
        });
      }

      await Promise.all([
        qc.invalidateQueries({ queryKey: ["content-item", id] }),
        qc.invalidateQueries({ queryKey: ["content-items", workspaceId] }),
      ]);

      if (draftStorageKey) {
        window.localStorage.removeItem(draftStorageKey);
      }

      setSaveStatus("saved");
      if (isReview) {
        setReviewEditing(false);
        toast.success("Changes saved. This same post is still in review.");
      } else
        toast.success(
          "Saved to this workspace. Open Social Media → Posts → Drafts on any device or authorized staff account.",
        );
    } catch (e) {
      setSaveStatus("error");
      toast.error((e as Error).message);
    }
  }

  async function handleReviewDecision(
    action: "approve" | "schedule" | "publish_now" | "changes_requested",
  ) {
    const item = existing.data?.item;
    if (!item || !canManageReview || reviewEditing || reviewBusy) return;
    if (
      action === "publish_now" &&
      !confirm(`${destinationTitle}\n\nApprove and publish this saved post now?`)
    )
      return;
    setReviewBusy(true);
    try {
      await decideReviewFn({
        data: {
          contentId: item.id,
          expectedUpdatedAt: item.updated_at,
          action,
          note: reviewNote || undefined,
        },
      });
      if (action === "publish_now") await runPublish(item.id, false, platforms, alsoPublishStory(item.metadata));
      else
        toast.success(
          action === "changes_requested"
            ? "Changes requested."
            : action === "schedule"
              ? "Approved and scheduled for the saved time."
              : "Approved. Nothing published.",
        );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["content-item", item.id] }),
        qc.invalidateQueries({ queryKey: ["content-items"] }),
        qc.invalidateQueries({ queryKey: ["approvals"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Review action failed.");
    } finally {
      setReviewBusy(false);
    }
  }

  async function handleCaptionAssist() {
    if (!workspaceId) return;
    if (!canUseAiAssist)
      return toast.info(
        "AI Assist is included with Current and Tidal. Your Ripple draft is still ready to edit manually.",
      );
    const brief = caption.trim() || campaignBrief.trim() || title.trim();
    if (!brief) return toast.error("Add a short post idea or post title first.");
    setAssisting(true);
    try {
      const result = await assist({
        data: { mode: "caption_suite", input: brief, workspaceId, platforms },
      });
      setCaption(result.primaryCaption ?? result.suggestion);
      const id = await ensureSaved(result.primaryCaption ?? result.suggestion);
      if (!id) throw new Error("Save the draft before adapting its captions.");
      // A newly-created draft changes the hook's id during this event. Query
      // the saved id directly so every platform gets its generated caption on
      // the first click, instead of only the primary caption being updated.
      const { data: variants, error: variantsError } = await supabase
        .from("post_variants")
        .select("id,platform")
        .eq("content_item_id", id);
      if (variantsError) throw variantsError;
      for (const generated of result.variants) {
        const variant = (variants ?? []).find((row) => row.platform === generated.platform);
        if (variant)
          await updateVariant.mutateAsync({
            id: variant.id,
            patch: { caption: generated.caption },
          });
      }
      await qc.invalidateQueries({ queryKey: ["content-item", id] });
      toast.success(
        "Wave Assist prepared a Brand Voice draft and platform adaptations for review.",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Caption assistant failed.");
    } finally {
      setAssisting(false);
    }
  }

  async function handleScheduleLater() {
    if (!workspaceId) return;
    if (!canSchedule)
      return toast.info(
        "Scheduling is included with Current and Tidal. You can still publish this post now on Ripple.",
      );
    if (!caption.trim()) return toast.error("Add a caption before scheduling");
    if (!platforms.length) return toast.error("Pick at least one platform");
    if (alsoStory && !storyReady) return toast.error("For a Story, choose one photo or video and a connected Instagram or Facebook profile.");
    const missingDestination = platforms.find((selectedPlatform) => {
      const connected = (socialConnections.data ?? []).filter(
        (connection) =>
          connection.platform === selectedPlatform &&
          connection.connected &&
          connection.connection_state === "connected",
      );
      if (connected.length < 2) return false;
      const variant = existing.data?.variants.find((row) => row.platform === selectedPlatform);
      const options = (variant?.platform_options ?? {}) as { accountIds?: string[] };
      return !options.accountIds?.length;
    });
    if (missingDestination) {
      return toast.error(
        `Save the draft, then choose which ${PLATFORM_LABEL[missingDestination]} account should receive it.`,
      );
    }
    if (!scheduledAt) return toast.error("Choose a publish date and time");
    const when = new Date(zonedDateTimeToIso(scheduledAt, workspaceTimeZone));
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() + 60_000) {
      return toast.error("Schedule time must be in the future");
    }
    setPublishing("schedule");
    try {
      const id = await ensureSaved();
      if (!id) return;
      const nextStatus = await submitForApproval.mutateAsync({
        contentId: id,
        requestedAction: "schedule",
        scheduledAt: when.toISOString(),
      });
      qc.invalidateQueries({ queryKey: ["content-items"] });
      if (nextStatus === "in_review") {
        toast.success(`Submitted for approval to schedule ${when.toLocaleString()}`);
        navigate({ to: "/approvals" });
      } else {
        toast.success(`Scheduled for ${when.toLocaleString()}`);
        navigate({ to: "/calendar" });
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPublishing(null);
    }
  }

  async function handlePublishNow() {
    if (!workspaceId) return;
    if (!caption.trim()) return toast.error("Add a caption before publishing");
    if (!platforms.length) return toast.error("Pick at least one platform");
    if (alsoStory && !storyReady) return toast.error("For a Story, choose one photo or video and a connected Instagram or Facebook profile.");
    const missingDestination = platforms.find((selectedPlatform) => {
      const connected = (socialConnections.data ?? []).filter(
        (connection) =>
          connection.platform === selectedPlatform &&
          connection.connected &&
          connection.connection_state === "connected",
      );
      if (connected.length < 2) return false;
      const variant = existing.data?.variants.find((row) => row.platform === selectedPlatform);
      const options = (variant?.platform_options ?? {}) as { accountIds?: string[] };
      return !options.accountIds?.length;
    });
    if (missingDestination) {
      return toast.error(
        `Save the draft, then choose which ${PLATFORM_LABEL[missingDestination]} account should receive it.`,
      );
    }
    setPublishing("now");
    try {
      const shownPlatforms = [...platforms];
      const id = await ensureSaved();
      if (!id) return;
      // Publish exactly what is saved, and only if it matches what is shown.
      const { data: savedVariants, error: savedVariantsError } = await supabase
        .from("post_variants")
        .select("platform")
        .eq("content_item_id", id)
        .eq("enabled", true);
      if (savedVariantsError) throw savedVariantsError;
      if (
        !sameDestinations(
          (savedVariants ?? []).map((row) => row.platform),
          shownPlatforms,
        )
      ) {
        await qc.invalidateQueries({ queryKey: ["content-item", id] });
        return toast.error(
          "The saved platforms don't match what's selected here. Nothing was sent. Review the destinations and press Publish again.",
        );
      }
      const lines = destinationLines(
        shownPlatforms,
        socialConnections.data ?? [],
        accountSelections,
      );
      if (
        !confirm(
          `${destinationHeadline(lines)}\n\n${lines.map((line) => `• ${line.text}`).join("\n")}${alsoStory ? `\n• ${storyDestinations.map((platform) => `${PLATFORM_LABEL[platform]} Story`).join("\n• ")}` : ""}\n\nPublish right now?`,
        )
      )
        return;
      const nextStatus = await submitForApproval.mutateAsync({
        contentId: id,
        requestedAction: "publish_now",
        scheduledAt: null,
      });
      if (nextStatus === "in_review") {
        toast.success("Submitted for approval. It will publish after an approver releases it.");
        navigate({ to: "/approvals" });
        return;
      }
      await runPublish(id, false, shownPlatforms, alsoStory);
    } catch (e) {
      showPublishError(e);
    } finally {
      setPublishing(null);
    }
  }

  async function runPublish(
    id: string,
    allowDuplicate: boolean,
    expectedPlatforms: SocialPlatform[],
    expectedAlsoStory: boolean,
  ) {
    const res = await publishFn({ data: { contentId: id, allowDuplicate, expectedPlatforms, expectedAlsoStory } });
    qc.invalidateQueries({ queryKey: ["content-items"] });
    qc.invalidateQueries({ queryKey: ["content-item", id] });
    if (res.duplicateGuard?.length) {
      // Nothing was sent. The user must explicitly confirm a second copy.
      setDuplicateGuard({ contentId: id, matches: res.duplicateGuard, expectedPlatforms, expectedAlsoStory });
      return;
    }
    if (res.failed === 0 && res.pending === 0)
      toast.success(`Published to ${res.success} destination${res.success === 1 ? "" : "s"}`);
    else if (res.failed === 0)
      toast.success(
        `Published to ${res.success}; ${res.pending} channel${res.pending === 1 ? " is" : "s are"} still processing`,
      );
    else
      toast.warning(
        `Published to ${res.success}, ${res.failed} failed — open Posts & insights to retry`,
      );
    navigate({ to: "/social", search: { view: "posts" } });
  }

  async function handlePublishAnotherCopy() {
    if (!duplicateGuard || publishing !== null) return;
    const { contentId, expectedPlatforms, expectedAlsoStory } = duplicateGuard;
    setDuplicateGuard(null);
    setPublishing("now");
    try {
      await runPublish(contentId, true, expectedPlatforms, expectedAlsoStory);
    } catch (e) {
      showPublishError(e);
    } finally {
      setPublishing(null);
    }
  }

  function showPublishError(e: unknown) {
    const message = (e as Error).message;
    if (message === "frameio_share_not_ready") {
      toast.error(
        "Frame.io media is not ready. Re-sync the assigned Frame.io Share and try again.",
      );
    } else if (message === "frameio_file_removed_from_share") {
      toast.error(
        "This file is no longer in the assigned Frame.io Share. Pick it again or choose another file.",
      );
    } else {
      toast.error(message);
    }
  }

  async function handleDelete() {
    if (!savedId) {
      navigate({ to: "/social", search: { view: "posts" } });
      return;
    }
    const published = status === "published";
    const message = published
      ? "Delete this post record from WaveOS? This will not remove the already-published post from the social platform."
      : status === "scheduled"
        ? "Delete this scheduled post? It will no longer publish at the scheduled time."
        : "Delete this post from WaveOS? This cannot be undone.";
    if (!confirm(message)) return;
    try {
      await del.mutateAsync(savedId);
      toast.success(published ? "WaveOS post record deleted." : "Post deleted.");
      navigate({ to: "/social", search: { view: "posts" } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Post could not be deleted.");
    }
  }

  function handleStartNew() {
    const hasWork = Boolean(
      savedId || title.trim() || caption.trim() || pickedMedia.length || scheduledAt,
    );
    if (
      hasWork &&
      !confirm(
        "Start a new post? Your saved draft will remain in Posts, but any changes you have not saved will be cleared.",
      )
    ) {
      return;
    }

    if (draftStorageKey) window.localStorage.removeItem(draftStorageKey);
    setSavedId(null);
    setTitle("");
    setCaption("");
    setPlatforms([]);
    setPickedMedia([]);
    setScheduledAt("");
    setActivePlatform("instagram");
    setDraftPlatformOptions({});
    setShowLibrary(false);
    setSaveStatus("idle");
    navigate({ to: "/create", search: {}, replace: true });
    toast.success("New post ready. Your previous saved draft is still available under Posts.");
  }

  function openStudio(assetId: string, photo = false) {
    if (!workspaceId) return;
    if (!can("can_use_creative_studio")) {
      toast.error("Creative Studio is not included in this plan.");
      return;
    }
    const asset = composerAssets.data?.find((item) => item.id === assetId);
    if (!asset?.mime_type.startsWith("image/")) {
      toast.error("Creative Studio currently supports photos. Video editing is unavailable.");
      return;
    }
    const token = crypto.randomUUID();
    sessionStorage.setItem(
      studioPostKey(workspaceId, token),
      JSON.stringify({
        workspaceId,
        id: savedId ?? undefined,
        title,
        caption,
        platforms,
        pickedMedia,
        scheduledAt,
        platformOptions: draftPlatformOptions,
        videoCover,
        alsoPublishToStory: alsoStory,
      }),
    );
    void navigate({
      to: "/creative-studio",
      search: { post: token, workspace: workspaceId, media: assetId, photo },
    });
  }

  return (
    <div
      className={cn(
        "space-y-4 lg:space-y-6 lg:pb-0",
        // Room for the phone action bar, which also shows the destinations.
        "pb-36 lg:pb-24",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => navigate({ to: "/content" })}
            className="size-11 shrink-0 rounded-xl text-muted-foreground"
            aria-label="Back to Media Library"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl font-semibold text-foreground">
              {savedId ? "Edit post" : "Create post"}
            </h1>
            {pendingBrief && search.briefWorkspace === workspaceId && (
              <div className="mt-3 border-l-2 border-intelligence pl-3 text-sm">
                <p>A research idea is ready. Your existing draft is unchanged.</p>
                <Button
                  variant="outline"
                  className="mt-2"
                  onClick={() => {
                    setCaption((current) => [current, pendingBrief].filter(Boolean).join("\n\n"));
                    setPendingBrief(null);
                  }}
                >
                  Add idea to draft
                </Button>
                <Button variant="ghost" onClick={() => setPendingBrief(null)}>
                  Dismiss
                </Button>
              </div>
            )}
            <p className="text-sm text-muted-foreground">
              {activeWorkspace.name} ·{" "}
              <span className="capitalize">{status.replaceAll("_", " ")}</span>
            </p>
            {mediaFailure && <p role="status" className="mt-2 text-sm text-rose-300">{mediaFailure}</p>}
            {restoringAgentPlatforms && platforms.length > 0 && (
              <p role="status" className="mt-2 text-sm text-amber-200">Review the recovered platforms and save this draft to restore their details.</p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={create.isPending || update.isPending || publishing !== null}
            onClick={handleStartNew}
            className="h-11 rounded-xl px-3"
          >
            <Plus className="h-4 w-4" /> New post
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={locked || create.isPending || update.isPending || publishing !== null}
            onClick={handleSaveDraft}
            className="hidden h-11 rounded-xl lg:inline-flex"
          >
            {(create.isPending || update.isPending) && publishing === null ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            {isReview ? "Save changes" : "Save draft"}
          </Button>
          {savedId && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 rounded-xl"
                  aria-label="More post actions"
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={() => void handleDelete()}
                  className="min-h-11 text-destructive focus:text-destructive"
                >
                  <Trash2 /> Delete post
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <span className="text-xs text-muted-foreground" aria-live="polite">
            {saveStatus === "saving" && "Saving…"}
            {saveStatus === "saved" && <span className="text-primary">Saved</span>}
            {saveStatus === "error" && <span className="text-destructive">Save failed</span>}
          </span>
        </div>
      </div>

      {isReview && canManageReview && (
        <section className="space-y-3 border-y border-border py-4" aria-label="Admin review">
          <div className="flex flex-wrap items-center gap-2">
            {!reviewEditing ? (
              <Button
                variant="outline"
                disabled={reviewBusy}
                onClick={() => setReviewEditing(true)}
              >
                <PenSquare className="size-4" />
                Edit review
              </Button>
            ) : (
              <Button disabled={saveStatus === "saving" || reviewBusy} onClick={handleSaveDraft}>
                <Check className="size-4" />
                {saveStatus === "saving" ? "Saving…" : "Save changes"}
              </Button>
            )}
            <Button
              disabled={reviewEditing || reviewBusy}
              onClick={() => void handleReviewDecision("approve")}
            >
              Approve
            </Button>
            <Button
              variant="outline"
              disabled={reviewEditing || reviewBusy}
              onClick={() => void handleReviewDecision("changes_requested")}
            >
              Request changes
            </Button>
            {canSchedule && scheduledAt && (
              <Button
                disabled={reviewEditing || reviewBusy}
                onClick={() => void handleReviewDecision("schedule")}
              >
                <CalendarClock className="size-4" />
                Approve & schedule
              </Button>
            )}
            <Button
              disabled={reviewEditing || reviewBusy || !caption.trim() || !platforms.length}
              onClick={() => void handleReviewDecision("publish_now")}
            >
              <Send className="size-4" />
              Approve & publish now
            </Button>
          </div>
          <input
            aria-label="Review note"
            value={reviewNote}
            onChange={(event) => setReviewNote(event.target.value)}
            placeholder="Review note (optional)"
            className="w-full rounded-md border border-border bg-elevated px-3 py-2 text-sm"
          />
          <p className="text-sm text-muted-foreground">
            {reviewEditing
              ? "Save changes before approving. This post stays in review."
              : "Review the saved post, or edit it before approving."}
          </p>
        </section>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-4 lg:gap-6">
          {locked && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
              {status === "published"
                ? "This is a published record. You can review or delete it here, but changing it would not update the live social-platform post."
                : status === "publishing"
                  ? "This post is publishing now. Editing and deletion will unlock when the publishing attempt finishes."
                  : canManageReview
                    ? "Select Edit review to update this post before approving."
                    : "This post is in review. Editing is paused until changes are requested."}
            </div>
          )}
          <div className="order-2 space-y-3 border-b border-border pb-5">
            <label htmlFor="post-title" className="block text-sm font-medium">
              Post title
            </label>
            <input
              id="post-title"
              value={title}
              disabled={locked}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Launch day carousel"
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-sm text-foreground outline-none focus:border-primary/60"
            />

            <label htmlFor="post-caption" className="block text-sm font-medium">
              Caption
            </label>
            <textarea
              id="post-caption"
              value={caption}
              disabled={locked}
              onChange={(e) => setCaption(e.target.value)}
              autoCapitalize="sentences"
              autoCorrect="on"
              spellCheck
              enterKeyHint="done"
              rows={3}
              placeholder="Write a caption…"
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-sm text-foreground outline-none focus:border-primary/60"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{caption.length} characters</span>
              <Button
                type="button"
                variant="ghost"
                disabled={locked || assisting || !platforms.length || !canUseAiAssist}
                onClick={() => void handleCaptionAssist()}
                className="h-11 rounded-xl px-3 text-primary"
              >
                {assisting ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                Draft with Wave Assist
              </Button>
            </div>
          </div>

          <div className="order-1 min-w-0 border-b border-border pb-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-foreground">Media</div>
                <div className="text-xs text-muted-foreground">
                  Choose from your library. Same media applies to all platforms.
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                className="h-11 rounded-xl"
                disabled={locked}
                onClick={() => setShowLibrary(true)}
              >
                <ImagePlus className="h-4 w-4" /> Add media
              </Button>
            </div>
            {driveReturnNotice && (
              <div role="status" className="border border-border bg-elevated p-3 text-sm text-foreground">
                {driveReturnNotice}{" "}
                <Button
                  variant="outline"
                  onClick={() => {
                    setDriveReturnNotice(null);
                    setShowLibrary(true);
                  }}
                >
                  Choose media again
                </Button>
              </div>
            )}
            <MediaPreviewRow
              workspaceId={workspaceId}
              picked={pickedMedia}
              locked={locked}
              videoCover={videoCover}
              onVideoCoverChange={isReview ? undefined : setVideoCover}
              onRemove={(id) => {
                if (videoCover?.videoId === id) setVideoCover(null);
                if (!locked) setPickedMedia((cur) => cur.filter((x) => x !== id));
              }}
              onReorder={(from, to) =>
                setPickedMedia((current) => {
                  if (
                    locked ||
                    from === to ||
                    from < 0 ||
                    to < 0 ||
                    from >= current.length ||
                    to >= current.length
                  )
                    return current;
                  const reordered = [...current];
                  const [moved] = reordered.splice(from, 1);
                  reordered.splice(to, 0, moved);
                  return reordered;
                })
              }
            />
            <label className="mt-4 flex min-h-14 items-center justify-between gap-3 rounded-lg border border-border bg-surface/60 p-3">
              <span className="min-w-0">
                <span className="block text-sm font-medium">Also publish to Story</span>
                <span className="block text-xs text-muted-foreground">
                  {storyReady
                    ? `Post the same media to ${storyDestinations.map((platform) => PLATFORM_LABEL[platform]).join(" and ")} Story at the same time.`
                    : "Available with one photo or video and a connected Instagram or Facebook profile."}
                </span>
              </span>
              <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={alsoStory}
                disabled={locked || isReview || (!alsoStory && !storyReady)}
                onChange={(event) => setAlsoStory(event.target.checked)}
              />
            </label>
            {pickedMedia.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={locked}
                  onClick={() => openStudio(pickedMedia[0], true)}
                >
                  <PenSquare />
                  Edit
                </Button>
                <Button
                  variant="outline"
                  disabled={locked}
                  onClick={() => openStudio(pickedMedia[0])}
                >
                  <Sparkles />
                  Design
                </Button>
                <Button variant="ghost" disabled={locked} onClick={() => setShowLibrary(true)}>
                  <ImagePlus />
                  Replace
                </Button>
              </div>
            )}
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-muted-foreground">
                Media format & export guidance
              </summary>
              <PlatformMediaGuide platforms={platforms} />
            </details>
          </div>

          <details className="order-3 border-b border-border pb-5" open={undefined}>
            <summary className="cursor-pointer py-2 text-sm font-semibold">
              Accounts and captions{platforms.length ? ` · ${platforms.length} selected` : ""}
            </summary>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-foreground">Per-platform captions</div>
                <div className="text-xs text-muted-foreground">
                  Edit each caption independently. Confirmation appears before an overwrite.
                </div>
              </div>
            </div>
            <PlatformTabs
              platforms={platforms}
              active={activePlatform}
              onActive={setActivePlatform}
              onTogglePlatform={(p) => {
                setPlatforms((current) => {
                  const isEnabled = current.includes(p);

                  const nextPlatforms = isEnabled
                    ? current.filter((platform) => platform !== p)
                    : [...current, p];

                  if (activePlatform === p && isEnabled) {
                    setActivePlatform(nextPlatforms[0] ?? p);
                  }

                  if (!isEnabled) {
                    setActivePlatform(p);
                  }

                  return nextPlatforms;
                });
              }}
              locked={locked}
            />
            {platforms.length > 0 ? (
              <div className="mt-4">
                <VariantEditor
                  contentId={restoringAgentPlatforms ? null : savedId}
                  variants={displayVariants}
                  platform={activePlatform}
                  connections={(socialConnections.data ?? []).filter(
                    (connection) =>
                      connection.connected && connection.connection_state === "connected",
                  )}
                  primaryCaption={caption}
                  locked={locked}
                  draftOptions={draftPlatformOptions[activePlatform] ?? {}}
                  onDraftOptionsChange={(options) =>
                    setDraftPlatformOptions((current) => ({
                      ...current,
                      [activePlatform]: options,
                    }))
                  }
                  onUpdate={async (id, patch) => {
                    if (locked) return;
                    if (isReview)
                      setReviewVariantEdits((current) => ({
                        ...current,
                        [id]: { ...current[id], ...patch },
                      }));
                    else await updateVariant.mutateAsync({ id, patch });
                  }}
                />
                {!savedId && (
                  <p className="mt-3 rounded-lg border border-dashed border-border bg-elevated/40 p-3 text-xs text-muted-foreground">
                    Per-platform captions become editable after you save the draft.
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-4 rounded-lg border border-dashed border-border bg-elevated/40 p-3 text-sm text-muted-foreground">
                {
                  "Select the exact connected platform you want this post to use. WaveOS will not add a linked Meta account automatically."
                }
              </p>
            )}
          </details>
        </div>

        <aside className="space-y-6">
          <div id="post-schedule" className="surface-card space-y-3 p-5">
            <div className="text-sm font-semibold text-foreground">Schedule</div>
            <label htmlFor="post-publish-time" className="block text-xs text-muted-foreground">
              Publish at ({activeWorkspace.timezone})
            </label>
            <div className="flex items-center gap-2">
              <CalendarIcon className="h-4 w-4 text-muted-foreground" />
              <input
                id="post-publish-time"
                type="datetime-local"
                value={scheduledAt}
                disabled={locked || !canSchedule}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-sm text-foreground outline-none focus:border-primary/60"
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              {canSchedule
                ? "Leave empty when you want to publish immediately."
                : "Scheduling is included with Current and Tidal. Ripple can still publish immediately."}
            </p>
            {!canSchedule && (
              <Link
                to="/settings"
                className="inline-flex min-h-10 items-center text-xs font-semibold text-primary hover:underline"
              >
                Compare WaveOS plans
              </Link>
            )}
          </div>

          <div className="surface-card hidden space-y-4 p-5 lg:block">
            <div>
              <div className="text-sm font-semibold text-foreground">Publish</div>
              <p className="mt-1 text-xs text-muted-foreground">
                {canSchedule
                  ? "Post immediately or choose a future date and time."
                  : "Post now works on Ripple. Current and Tidal also include scheduling."}
              </p>
            </div>

            <PublishDestinations title={destinationTitle} lines={destinations} />

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
              <Button
                type="button"
                variant="outline"
                disabled={
                  isReview ||
                  locked ||
                  publishing !== null ||
                  !caption.trim() ||
                  !scheduledAt ||
                  !canSchedule
                }
                onClick={handleScheduleLater}
                title={
                  canSchedule
                    ? "Schedule this post"
                    : "Scheduling is included with Current and Tidal"
                }
                className="h-11 rounded-xl"
              >
                {publishing === "schedule" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CalendarClock className="h-4 w-4" />
                )}
                Post later
              </Button>
              <Button
                type="button"
                disabled={
                  isReview || locked || publishing !== null || !caption.trim() || !platforms.length
                }
                onClick={handlePublishNow}
                className="h-11 rounded-xl"
              >
                {publishing === "now" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Post now
              </Button>
            </div>
          </div>

          <details className="group surface-card px-5">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
              Publishing checklist
              <ChevronDown
                className="size-4 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </summary>
            <div className="space-y-3 pb-5 pt-1">
              <CheckRow line={caption.trim().length > 0} label="Caption written" />
              <CheckRow line={pickedMedia.length > 0} label="Media attached" />
              <CheckRow line={platforms.length > 0} label="Platform selected" />
              <CheckRow line={!!savedId} label="Draft saved" />
            </div>
          </details>
        </aside>
      </div>
      <div
        className="fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 border-y border-border bg-background px-3 pb-3 pt-2 lg:hidden"
        aria-label="Post actions"
      >
        <PublishDestinations compact title={destinationTitle} lines={destinations} />
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 min-w-0 whitespace-normal rounded-xl px-2 text-xs sm:text-sm"
            disabled={
              locked ||
              saveStatus === "saving" ||
              create.isPending ||
              update.isPending ||
              publishing !== null
            }
            onClick={handleSaveDraft}
          >
            {saveStatus === "saving" ? "Saving…" : isReview ? "Save changes" : "Save draft"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-11 min-w-0 rounded-xl px-2 text-xs sm:text-sm"
            disabled={isReview || locked || publishing !== null || !canSchedule}
            onClick={() => {
              if (scheduledAt) void handleScheduleLater();
              else
                window.document
                  .getElementById("post-schedule")
                  ?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
          >
            Schedule
          </Button>
          <Button
            type="button"
            className="h-11 min-w-0 rounded-xl px-2 text-xs sm:text-sm"
            disabled={
              isReview || locked || publishing !== null || !caption.trim() || !platforms.length
            }
            onClick={handlePublishNow}
          >
            {publishing === "now" ? "Posting…" : "Post now"}
          </Button>
        </div>
      </div>

      {duplicateGuard && (
        <DuplicatePublishDialog
          matches={duplicateGuard.matches}
          timeZone={activeWorkspace.timezone ?? "UTC"}
          busy={publishing !== null}
          onCancel={() => setDuplicateGuard(null)}
          onConfirm={() => void handlePublishAnotherCopy()}
        />
      )}

      {showLibrary && (
        <MediaPicker
          workspaceId={workspaceId!}
          picked={pickedMedia}
          driveReturn={{
            checkpoint: () => {
              if (!workspaceId) throw new Error("Choose a workspace first.");
              sessionStorage.setItem(
                driveCheckpointKey(workspaceId, editingId),
                JSON.stringify({
                  workspaceId,
                  id: editingId,
                  title,
                  caption,
                  platforms,
                  pickedMedia,
                  scheduledAt,
                  platformOptions: draftPlatformOptions,
                  videoCover,
                  alsoPublishToStory: alsoStory,
                }),
              );
            },
            clear: () => {
              if (workspaceId)
                sessionStorage.removeItem(driveCheckpointKey(workspaceId, editingId));
            },
            prepareBrowser: async (ids) => {
              if (locked) throw new Error("This post cannot be edited right now.");
              const url = await prepareDriveBrowserReturn(window.location.origin, async () => {
                const id = await ensureSaved(caption, ids);
                if (id) await qc.invalidateQueries({ queryKey: ["content-item", id] });
                return id;
              });
              setPickedMedia(ids);
              return url;
            },
          }}
          onClose={() => setShowLibrary(false)}
          onConfirm={(ids) => {
            setPickedMedia(ids);
            setShowLibrary(false);
          }}
        />
      )}
    </div>
  );
}

/** The exact destinations Publish will use, shown directly above the button. */
function PublishDestinations({
  title,
  lines,
  compact = false,
}: {
  title: string;
  lines: Array<{ platform: string; text: string; connected: boolean }>;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-primary/30 bg-primary/5",
        compact ? "px-3 py-2" : "p-3",
      )}
      data-testid="publish-destinations"
      aria-live="polite"
    >
      <p className={cn("font-semibold text-foreground", compact ? "text-xs" : "text-sm")}>
        {title}
      </p>
      {lines.length > 1 && (
        <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
          {lines.map((line) => (
            <li key={line.platform}>• {line.text}</li>
          ))}
        </ul>
      )}
      {lines.some((line) => !line.connected) && (
        <p className="mt-1 text-xs text-destructive">
          Connect every selected platform before publishing.
        </p>
      )}
    </div>
  );
}

function DuplicatePublishDialog({
  matches,
  timeZone,
  busy,
  onCancel,
  onConfirm,
}: {
  matches: DuplicateGuardMatch[];
  timeZone: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur"
      role="dialog"
      aria-modal="true"
      aria-labelledby="duplicate-publish-title"
    >
      <div className="surface-card max-h-[90vh] w-full max-w-lg overflow-y-auto p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-warning">
          Possible duplicate
        </p>
        <h2 id="duplicate-publish-title" className="mt-1 text-xl font-semibold text-foreground">
          This was already published
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Nothing has been sent yet. The same caption and media went out from another post in the
          last 24 hours:
        </p>
        <ul className="mt-3 space-y-2">
          {matches.map((match) => {
            const label = `${PLATFORM_LABEL[match.platform as SocialPlatform] ?? match.platform}${match.requestKey?.endsWith(":story") ? " Story" : ""}`;
            return (
              <li
                key={match.existingAttemptId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-elevated/60 p-3"
              >
                <span className="text-sm text-foreground">
                  <span className="font-semibold">{label}</span>
                  <span className="block text-xs text-muted-foreground">
                    Published{" "}
                    {formatInTimeZone(match.attemptedAt, timeZone, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}{" "}
                    {timeZone}
                  </span>
                </span>
                {match.postUrl && (
                  <a
                    href={match.postUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-elevated"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Open existing post
                  </a>
                )}
              </li>
            );
          })}
        </ul>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onCancel}>
            Don&apos;t publish
          </Button>
          <Button variant="destructive" disabled={busy} onClick={onConfirm}>
            Publish another copy
          </Button>
        </div>
      </div>
    </div>
  );
}

function PlatformMediaGuide({ platforms }: { platforms: SocialPlatform[] }) {
  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Export guide for this post
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Current provider limits and supported post types for every selected destination.
          </p>
        </div>
        {platforms.includes("instagram") && (
          <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-[11px] font-medium text-amber-200">
            4K is not the Instagram export target
          </span>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {platforms.map((platform) => {
          const guide = SOCIAL_PLATFORM_GUIDANCE[platform];
          return (
            <div key={platform} className={cn("rounded-xl border p-3", guide.accent)}>
              <p className="text-xs font-semibold text-foreground">{PLATFORM_LABEL[platform]}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground/80">Post types:</span>{" "}
                {guide.postTypes}
                <br />
                <span className="font-medium text-foreground/80">Caption:</span> {guide.caption}
                <br />
                <span className="font-medium text-foreground/80">Image:</span> {guide.image}
                <br />
                <span className="font-medium text-foreground/80">Video:</span> {guide.video}
                {guide.note && (
                  <>
                    <br />
                    <span className="font-medium text-foreground/80">Note:</span> {guide.note}
                  </>
                )}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CheckRow({ line, label }: { line: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span
        className={cn(
          "flex h-5 w-5 items-center justify-center rounded-full border",
          line
            ? "border-primary bg-primary/20 text-primary"
            : "border-border text-muted-foreground",
        )}
      >
        {line ? (
          <Check className="h-3 w-3" />
        ) : (
          <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />
        )}
      </span>
      <span className={cn(line ? "text-foreground" : "text-muted-foreground")}>{label}</span>
    </div>
  );
}

function PlatformTabs({
  platforms,
  active,
  onActive,
  onTogglePlatform,
  locked,
}: {
  platforms: SocialPlatform[];
  active: SocialPlatform;
  onActive: (p: SocialPlatform) => void;
  onTogglePlatform: (p: SocialPlatform) => void;
  locked: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {ALL_PLATFORMS.map((p) => {
          const enabled = platforms.includes(p);
          const available = SOCIAL_PLATFORM_GUIDANCE[p].available;
          return (
            <button
              key={p}
              disabled={locked || !available}
              title={available ? undefined : SOCIAL_PLATFORM_GUIDANCE[p].note}
              onClick={() => onTogglePlatform(p)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                enabled
                  ? "border-primary/40 bg-primary/15 text-foreground"
                  : "border-border bg-elevated text-muted-foreground hover:text-foreground",
              )}
            >
              {PLATFORM_LABEL[p]}
              {!available && " · Closed beta"}
            </button>
          );
        })}
      </div>
      {platforms.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
          {platforms.map((p) => (
            <button
              key={p}
              onClick={() => onActive(p)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition-colors",
                active === p
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {PLATFORM_LABEL[p]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function VariantEditor({
  contentId,
  variants,
  platform,
  connections,
  primaryCaption,
  locked,
  draftOptions,
  onDraftOptionsChange,
  onUpdate,
}: {
  contentId: string | null;
  variants: PostVariant[];
  platform: SocialPlatform;
  connections: Array<{
    id: string;
    platform: SocialPlatform;
    provider_account_id: string | null;
    display_name: string | null;
    username: string | null;
  }>;
  primaryCaption: string;
  locked: boolean;
  draftOptions: { contentType?: "story" };
  onDraftOptionsChange: (options: { contentType?: "story" }) => void;
  onUpdate: (id: string, patch: Partial<PostVariant>) => Promise<void>;
}) {
  const variant = variants.find((v) => v.platform === platform);
  const variantId = variant?.id;
  const savedCaption = variant?.caption ?? "";
  const previousCaption = useRef({ variantId, text: savedCaption });
  const [text, setText] = useState(savedCaption);
  const options = (variant?.platform_options ?? {}) as {
    contentType?: string;
    accountIds?: string[];
  };
  const storySupported = SOCIAL_PLATFORM_GUIDANCE[platform].storySupported;
  const platformAccounts = connections.filter(
    (connection) => connection.platform === platform && connection.provider_account_id,
  );

  useEffect(() => {
    const previous = previousCaption.current;
    previousCaption.current = { variantId, text: savedCaption };
    // Follow saved changes on the same platform without replacing a local edit.
    setText((current) =>
      previous.variantId !== variantId || current === previous.text ? savedCaption : current,
    );
  }, [variantId, savedCaption]);

  if (!contentId) {
    return (
      <div className="space-y-2">
        {storySupported && (
          <PublishFormatPicker
            value={draftOptions.contentType === "story" ? "story" : "feed"}
            disabled={locked}
            onChange={(value) =>
              onDraftOptionsChange(value === "story" ? { contentType: "story" } : {})
            }
          />
        )}
        <textarea
          disabled
          placeholder={`${PLATFORM_LABEL[platform]} caption — save draft to edit`}
          className="w-full rounded-lg border border-border bg-elevated/30 px-3 py-2 text-sm text-muted-foreground"
          rows={5}
        />
      </div>
    );
  }

  if (!variant) {
    return <p className="text-xs text-muted-foreground">This platform is not enabled.</p>;
  }

  return (
    <div className="space-y-2">
      {platformAccounts.length > 1 && (
        <fieldset className="rounded-lg border border-sky-400/30 bg-sky-400/[0.07] p-3">
          <legend className="px-1 text-xs font-semibold text-foreground">
            Choose {PLATFORM_LABEL[platform]} destination
          </legend>
          <p className="mb-2 text-[11px] text-muted-foreground">
            Tidal supports multiple accounts on one network. Select exactly where this post should
            go.
          </p>
          <div className="space-y-2">
            {platformAccounts.map((connection) => {
              const accountId = connection.provider_account_id!;
              const selected = options.accountIds?.includes(accountId) ?? false;
              return (
                <label
                  key={connection.id}
                  className="flex items-center gap-2 text-xs text-foreground"
                >
                  <input
                    type="checkbox"
                    checked={selected}
                    disabled={locked}
                    onChange={(event) => {
                      const next = event.target.checked
                        ? [...(options.accountIds ?? []), accountId]
                        : (options.accountIds ?? []).filter((id) => id !== accountId);
                      void onUpdate(variant.id, {
                        platform_options: { ...options, accountIds: next },
                      });
                    }}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span>
                    {connection.username
                      ? `@${connection.username}`
                      : connection.display_name || `${PLATFORM_LABEL[platform]} account`}
                  </span>
                </label>
              );
            })}
          </div>
          {!options.accountIds?.length && (
            <p className="mt-2 text-[11px] font-medium text-amber-200">
              Select at least one account before publishing.
            </p>
          )}
        </fieldset>
      )}
      {storySupported && (
        <PublishFormatPicker
          value={options.contentType === "story" ? "story" : "feed"}
          disabled={locked}
          onChange={(value) =>
            void onUpdate(variant.id, {
              platform_options:
                value === "story"
                  ? { ...options, contentType: "story" }
                  : { ...options, contentType: undefined },
            })
          }
        />
      )}
      <textarea
        aria-label={`${PLATFORM_LABEL[platform]} caption`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoCapitalize="sentences"
        autoCorrect="on"
        spellCheck
        enterKeyHint="done"
        disabled={locked}
        rows={6}
        className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-sm text-foreground outline-none focus:border-primary/60"
      />

      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{text.length} chars</span>
        <div className="flex items-center gap-2">
          <button
            disabled={locked}
            onClick={() => {
              if (variant.caption.trim() && variant.caption !== primaryCaption) {
                if (!confirm("Overwrite this platform's caption with the primary caption?")) return;
              }
              setText(primaryCaption);
              void onUpdate(variant.id, { caption: primaryCaption });
            }}
            className="rounded-md border border-border bg-elevated px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            Use primary
          </button>
          <button
            disabled={locked || text === variant.caption}
            onClick={() => onUpdate(variant.id, { caption: text })}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-40"
          >
            Save caption
          </button>
        </div>
      </div>
    </div>
  );
}

function PublishFormatPicker({
  value,
  disabled,
  onChange,
}: {
  value: "feed" | "story";
  disabled: boolean;
  onChange: (value: "feed" | "story") => void;
}) {
  return (
    <fieldset className="rounded-xl border border-border bg-elevated/50 p-3">
      <legend className="px-1 text-xs font-semibold text-foreground">Publish format</legend>
      <p className="mb-3 text-[11px] leading-5 text-muted-foreground">
        Choose Feed or Story before saving or publishing. Stories require exactly one supported
        media item and disappear after 24 hours.
      </p>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Publish format">
        {(["feed", "story"] as const).map((format) => (
          <button
            key={format}
            type="button"
            role="radio"
            aria-checked={value === format}
            disabled={disabled}
            onClick={() => onChange(format)}
            className={cn(
              "min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold capitalize transition-all disabled:cursor-not-allowed disabled:opacity-50",
              value === format
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
            )}
          >
            {format}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function MediaPreviewRow({
  workspaceId,
  picked,
  locked,
  videoCover,
  onVideoCoverChange,
  onRemove,
  onReorder,
}: {
  workspaceId: string | null;
  picked: string[];
  locked: boolean;
  videoCover: VideoCover | null;
  onVideoCoverChange?: (cover: VideoCover | null) => void;
  onRemove: (id: string) => void;
  onReorder: (from: number, to: number) => void;
}) {
  const dragIndex = useRef<number | null>(null);
  const assets = useMediaAssets(workspaceId, {});
  const map = useMemo(() => {
    const m = new Map<string, MediaAsset>();
    (assets.data ?? []).forEach((a) => m.set(a.id, a));
    return m;
  }, [assets.data]);
  const video = picked.length === 1 ? map.get(picked[0]) : undefined;

  if (!picked.length) {
    return (
      <div className="flex min-h-52 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-elevated/30 p-6 text-center text-sm text-muted-foreground">
        <ImagePlus className="size-8" />
        Add a photo or video
      </div>
    );
  }

  return (
    <div>
      <p className="mb-2 text-xs text-muted-foreground">
        {picked.length > 1
          ? `One post · ${picked.length} slides. Hold and drag a photo to change the carousel order.`
          : "One post · 1 photo or video."}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {picked.map((id, index) => {
          const a = map.get(id);
          return (
            <div
              key={id}
              data-carousel-index={index}
              className="relative min-w-0"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (!locked && dragIndex.current !== null) onReorder(dragIndex.current, index);
                dragIndex.current = null;
              }}
            >
              <MediaThumb asset={a} onRemove={() => onRemove(id)} />
              <div className="absolute bottom-2 left-2 z-10 rounded-md bg-black/75 px-2 py-1 text-xs font-semibold text-white">
                {index + 1} / {picked.length}
              </div>
              {!locked && picked.length > 1 && (
                <div
                  role="button"
                  tabIndex={0}
                  aria-label={`Move carousel slide ${index + 1}. Drag or use arrow keys.`}
                  draggable
                  onDragStart={(event) => {
                    dragIndex.current = index;
                    event.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => {
                    dragIndex.current = null;
                  }}
                  onTouchStart={() => {
                    dragIndex.current = index;
                  }}
                  onTouchEnd={(event) => {
                    const touch = event.changedTouches[0];
                    const target =
                      touch &&
                      document
                        .elementFromPoint(touch.clientX, touch.clientY)
                        ?.closest("[data-carousel-index]");
                    const destination = target?.getAttribute("data-carousel-index");
                    if (
                      dragIndex.current !== null &&
                      destination !== null &&
                      destination !== undefined
                    ) {
                      onReorder(dragIndex.current, Number(destination));
                    }
                    dragIndex.current = null;
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                      event.preventDefault();
                      onReorder(index, Math.max(0, index - 1));
                    } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                      event.preventDefault();
                      onReorder(index, Math.min(picked.length - 1, index + 1));
                    }
                  }}
                  className="absolute left-1/2 top-2 z-10 -translate-x-1/2 cursor-grab select-none rounded-lg bg-black/80 px-3 py-2 text-xs font-semibold text-white active:cursor-grabbing"
                  style={{ touchAction: "none" }}
                >
                  Hold & drag
                </div>
              )}
            </div>
          );
        })}
      </div>
      {video?.mime_type.startsWith("video/") && onVideoCoverChange && (
        <VideoCoverChooser
          key={video.id}
          asset={video}
          locked={locked}
          cover={videoCover?.videoId === video.id ? videoCover : null}
          onChange={onVideoCoverChange}
        />
      )}
    </div>
  );
}

type MediaPreview = { url: string | null; kind: "image" | "video" | null };

function MediaThumb({ asset, onRemove }: { asset?: MediaAsset; onRemove: () => void }) {
  const [preview, setPreview] = useState<MediaPreview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!asset) return;
    let active = true;
    setPreview(null);
    setFailed(false);
    getMediaPreview(asset, 600, "thumbnail")
      .then((value) => {
        if (active) setPreview(value);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [asset?.id]);
  if (!asset) return <div className="aspect-square rounded-lg border border-border bg-elevated" />;
  const kind = mediaThumbRenderKind({
    url: preview?.url,
    failed,
    sourceProvider: asset.source_provider,
    mimeType: asset.mime_type,
    previewKind: preview?.kind,
  });
  return (
    <div className="group relative aspect-[4/3] max-h-96 overflow-hidden rounded-lg border border-border bg-elevated">
      {kind === "image" ? (
        <img
          src={preview!.url!}
          alt={asset.name}
          className="h-full w-full object-contain"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : kind === "video" ? (
        <>
          <video
            src={preview!.url!}
            poster={asset.thumbnail_url ?? undefined}
            className="h-full w-full object-cover"
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(event) => {
              if (
                Number.isFinite(event.currentTarget.duration) &&
                event.currentTarget.duration > 0.01
              )
                event.currentTarget.currentTime = 0.01;
            }}
            onError={() => setFailed(true)}
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/80 to-transparent px-3 pb-3 pt-8 text-left text-xs text-white">
            <FileVideo className="h-4 w-4 shrink-0" />
            <span className="truncate">{asset.name}</span>
          </div>
        </>
      ) : (
        <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-muted-foreground">
          {asset.name}
        </div>
      )}
      <button
        onClick={onRemove}
        className="absolute right-2 top-2 rounded-full bg-background/80 p-2 text-foreground backdrop-blur"
        aria-label="Remove"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

type DriveReturnControls = {
  checkpoint: () => void;
  clear: () => void;
  prepareBrowser: (ids: string[]) => Promise<string>;
};

export function MediaPicker({
  workspaceId,
  picked,
  onClose,
  onConfirm,
  driveReturn,
}: {
  workspaceId: string;
  picked: string[];
  onClose: () => void;
  onConfirm: (ids: string[]) => void;
  driveReturn?: DriveReturnControls;
}) {
  const [selected, setSelected] = useState<string[]>(picked);
  const [search, setSearch] = useState("");
  const assets = useMediaAssets(workspaceId, { search: search || undefined });
  const [urls, setUrls] = useState<Record<string, MediaPreview>>({});
  const [brokenPreviews, setBrokenPreviews] = useState<string[]>([]);
  const [source, setSource] = useState<"waveos" | ExternalMediaProvider | "frameio">("waveos");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraRollInputRef = useRef<HTMLInputElement>(null);
  const upload = useUploadAsset(workspaceId);
  const storageUsage = useMediaStorageUsage(workspaceId);
  const [deviceUploading, setDeviceUploading] = useState(false);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  async function handleDeviceFiles(files: FileList | null) {
    if (!files?.length) return;
    setDeviceUploading(true);
    const uploadedIds: string[] = [];
    try {
      for (const file of Array.from(files)) {
        const asset = await upload.mutateAsync({
          file,
          folderId: null,
          tags: [],
          temporary: true,
        });
        uploadedIds.push(asset.id);
      }
      setSelected((current) => Array.from(new Set([...current, ...uploadedIds])));
      setSource("waveos");
      await assets.refetch();
      toast.success(
        `${uploadedIds.length} item${uploadedIds.length === 1 ? "" : "s"} added from your device.`,
      );
    } catch (error) {
      if (uploadedIds.length) {
        setSelected((current) => Array.from(new Set([...current, ...uploadedIds])));
        await assets.refetch();
      }
      toast.error(error instanceof Error ? error.message : "Media could not be added.");
    } finally {
      setDeviceUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (cameraRollInputRef.current) cameraRollInputRef.current.value = "";
    }
  }

  useEffect(() => {
    (async () => {
      const items = assets.data ?? [];
      const entries = await Promise.all(
        items.map(
          async (a) =>
            [
              a.id,
              await getMediaPreview(a, 600, "thumbnail").catch(() => ({ url: null, kind: null })),
            ] as const,
        ),
      );
      setUrls(Object.fromEntries(entries));
    })();
  }, [assets.data]);

  return (
    <div
      className="waveos-media-overlay fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur"
      role="dialog"
      aria-modal="true"
      aria-label="Pick from library"
    >
      <div className="waveos-media-panel surface-card w-full max-w-4xl overflow-hidden">
        <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border p-4 sm:flex sm:justify-between">
          <div>
            <div className="text-base font-semibold text-foreground">Pick from library</div>
            <div className="text-xs text-muted-foreground">{selected.length} selected</div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close media library"
            onClick={onClose}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="waveos-media-scroll sm:contents">
          <div className="border-b border-border p-4">
            <div className="mb-3 flex flex-wrap gap-2">
              {(
                [
                  ["waveos", "WaveOS"],
                  ["google_drive", "Google Drive"],
                  ["dropbox", "Dropbox"],
                  ["frameio", "Frame.io"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setSource(value)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-medium",
                    source === value
                      ? "border-primary/40 bg-primary/15 text-foreground"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
              <input
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.mp4,.mov,image/jpeg,image/png,video/mp4,video/quicktime"
                multiple
                className="sr-only"
                onChange={(event) => void handleDeviceFiles(event.target.files)}
              />
              <input
                ref={cameraRollInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="sr-only"
                onChange={(event) => void handleDeviceFiles(event.target.files)}
              />
              <button
                type="button"
                disabled={deviceUploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1.5 text-xs font-semibold text-foreground hover:border-primary/40 hover:text-primary disabled:opacity-50"
              >
                {deviceUploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
                {deviceUploading ? "Adding…" : "Files"}
              </button>
              <button
                type="button"
                disabled={deviceUploading}
                onClick={() => cameraRollInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
              >
                {deviceUploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
                {deviceUploading ? "Adding…" : "Camera roll / Photos"}
              </button>
            </div>
            {source === "waveos" && (
              <div className="mb-3 rounded-lg border border-border bg-elevated/50 px-3 py-2 text-[11px] text-muted-foreground">
                <span className="sm:hidden">
                  Temporary storage:{" "}
                  {formatFileSize(storageUsage.data?.remainingBytes ?? 500 * 1024 * 1024)}{" "}
                  available.
                </span>
                <span className="hidden sm:inline">
                  Temporary media: {formatFileSize(storageUsage.data?.usedBytes ?? 0)} of 500 MB
                  used · {formatFileSize(storageUsage.data?.remainingBytes ?? 500 * 1024 * 1024)}{" "}
                  available. Published camera-roll media is removed after every destination confirms
                  the post.
                </span>
              </div>
            )}
            {source === "waveos" && (
              <p className="mb-3 hidden text-xs leading-relaxed text-muted-foreground sm:block">
                Choose Google Drive or Dropbox to use existing files without saving them to your
                device. Camera roll and device uploads use WaveOS temporary storage.
              </p>
            )}
            {(assets.data ?? []).filter(
              (asset) =>
                selected.includes(asset.id) &&
                preflightMediaAsset({
                  name: asset.name,
                  mimeType: asset.mime_type,
                  sizeBytes: asset.size_bytes,
                  sourceProvider: asset.source_provider,
                }).status === "warning",
            ).length > 0 && (
              <div
                role="status"
                className="mb-3 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-3 text-xs leading-relaxed text-foreground"
              >
                <strong>Large video selected.</strong> Some social platforms and posting connections
                have file-size or encoding limits. WaveOS has not compressed this file. Check each
                destination's requirements before publishing; if needed, export a smaller H.264 MP4
                from your editor. Your original stays unchanged. An automatic quality-comparison and
                compression preview is planned, but is not available yet.
              </div>
            )}
            {source !== "google_drive" && (
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name or tag"
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-sm outline-none focus:border-primary/60"
              />
            )}
          </div>
          <div className="p-4 sm:max-h-[60vh] sm:overflow-y-auto">
            {source === "frameio" ? (
              <FrameioProviderPicker
                workspaceId={workspaceId}
                query={search}
                selected={selected}
                onImported={(ids) => {
                  setSelected((current) => Array.from(new Set([...current, ...ids])));
                  void assets.refetch();
                }}
              />
            ) : source !== "waveos" ? (
              <ExternalProviderPicker
                provider={source}
                driveReturn={driveReturn}
                workspaceId={workspaceId}
                query={search}
                selected={selected}
                onImported={(ids) => {
                  setSelected((current) => Array.from(new Set([...current, ...ids])));
                  void assets.refetch();
                }}
              />
            ) : assets.isLoading ? (
              <div className="flex items-center justify-center py-16 text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
              </div>
            ) : (assets.data ?? []).length === 0 ? (
              <div className="py-16 text-center text-sm text-muted-foreground">
                No media yet. Choose Files or Camera roll / Photos to add media from this device.
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
                {(assets.data ?? []).map((a) => {
                  const isSel = selected.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      onClick={() =>
                        setSelected((s) => (isSel ? s.filter((x) => x !== a.id) : [...s, a.id]))
                      }
                      className={cn(
                        "group relative aspect-square overflow-hidden rounded-lg border bg-elevated",
                        isSel
                          ? "border-primary ring-2 ring-primary/40"
                          : "border-border hover:border-primary/40",
                      )}
                    >
                      {(() => {
                        const preview = urls[a.id];
                        const kind = mediaThumbRenderKind({
                          url: preview?.url,
                          failed: brokenPreviews.includes(a.id),
                          sourceProvider: a.source_provider,
                          mimeType: a.mime_type,
                          previewKind: preview?.kind,
                        });
                        const markBroken = () => setBrokenPreviews((current) => [...current, a.id]);
                        return kind === "image" ? (
                          <img
                            src={preview!.url!}
                            alt={a.name}
                            className="h-full w-full object-cover"
                            loading="lazy"
                            onError={markBroken}
                          />
                        ) : kind === "video" ? (
                          <video
                            src={preview!.url!}
                            className="h-full w-full object-cover"
                            muted
                            onError={markBroken}
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center p-2 text-center text-[10px] text-muted-foreground">
                            {a.name}
                          </div>
                        );
                      })()}
                      {isSel && (
                        <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border p-4">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onConfirm(selected)}>
            Use {selected.length} item{selected.length === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function FrameioProviderPicker({
  workspaceId,
  query,
  selected,
  onImported,
}: {
  workspaceId: string;
  query: string;
  selected: string[];
  onImported: (ids: string[]) => void;
}) {
  const [files, setFiles] = useState<FrameioProviderFile[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [label, setLabel] = useState("Frame.io media");
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [brokenThumbs, setBrokenThumbs] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const timeout = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const status = await getFrameioWorkspaceStatus(workspaceId);
        if (!active) return;
        setReady(status.connected);
        setLabel(status.label ?? "Frame.io media");
        if (!status.connected) return setFiles([]);
        const result = await listFrameioWorkspaceMedia(workspaceId, query);
        if (active) {
          setFiles(result.files);
          setLabel(result.label);
        }
      } catch (reason) {
        if (active)
          setError(reason instanceof Error ? reason.message : "Could not load Frame.io media.");
      } finally {
        if (active) setLoading(false);
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [workspaceId, query]);

  async function addChosen() {
    setImporting(true);
    try {
      const result = await importFrameioWorkspaceMedia(workspaceId, chosen);
      onImported(result.imported.map((item) => item.id).filter((id) => !selected.includes(id)));
      setChosen([]);
      toast.success(
        `Added ${result.imported.length} item${result.imported.length === 1 ? "" : "s"} from Frame.io.`,
      );
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Could not add Frame.io media.");
    } finally {
      setImporting(false);
    }
  }

  if (loading)
    return (
      <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading Frame.io…
      </div>
    );
  if (!ready)
    return (
      <div className="py-16 text-center text-sm text-muted-foreground">
        Your Dream Wave team has not assigned a ready Frame.io gallery yet.
      </div>
    );
  if (error) return <div className="py-16 text-center text-sm text-destructive">{error}</div>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-elevated/60 px-3 py-2">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {label}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            Assigned Frame.io gallery · client-isolated
          </div>
        </div>
        <span className="text-[11px] text-muted-foreground">JPG · PNG · MP4 · MOV only</span>
      </div>
      {files.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {files.map((file) => {
            const isChosen = chosen.includes(file.id);
            return (
              <button
                key={file.id}
                type="button"
                onClick={() =>
                  setChosen((current) =>
                    isChosen ? current.filter((id) => id !== file.id) : [...current, file.id],
                  )
                }
                className={cn(
                  "group relative flex min-w-0 gap-3 overflow-hidden rounded-xl border bg-elevated p-3 text-left",
                  isChosen
                    ? "border-primary ring-2 ring-primary/40"
                    : "border-border hover:border-primary/40",
                )}
              >
                {file.thumbnailUrl && !brokenThumbs.includes(file.id) ? (
                  <img
                    src={file.thumbnailUrl}
                    alt={file.name}
                    className="h-16 w-16 shrink-0 rounded-lg object-cover"
                    loading="lazy"
                    onError={() => setBrokenThumbs((current) => [...current, file.id])}
                  />
                ) : (
                  <span
                    className={cn(
                      "flex h-16 w-16 shrink-0 items-center justify-center rounded-lg",
                      file.mediaType.startsWith("video/")
                        ? "bg-violet-400/10 text-violet-300"
                        : "bg-emerald-400/10 text-emerald-300",
                    )}
                  >
                    {file.mediaType.startsWith("video/") ? (
                      <FileVideo className="h-6 w-6" />
                    ) : (
                      <FileImage className="h-6 w-6" />
                    )}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span
                    title={file.name}
                    className="block truncate text-sm font-semibold text-foreground"
                  >
                    {file.name}
                  </span>
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    {file.mediaType.startsWith("video/") ? "Video" : "Image"}
                  </span>
                  <span className="mt-2 block text-[11px] text-muted-foreground">
                    {[
                      file.width && file.height ? `${file.width}×${file.height}` : null,
                      file.durationSeconds ? formatDuration(file.durationSeconds) : null,
                      file.sizeBytes ? formatFileSize(file.sizeBytes) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Details unavailable"}
                  </span>
                </span>
                {isChosen && (
                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="py-16 text-center text-sm text-muted-foreground">
          No matching photos or videos in this Frame.io Share.
        </div>
      )}
      {chosen.length > 0 && (
        <div className="sticky bottom-0 flex justify-end border-t border-border bg-surface/95 pt-3 backdrop-blur">
          <button
            type="button"
            onClick={addChosen}
            disabled={importing}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {importing && <Loader2 className="h-4 w-4 animate-spin" />} Add {chosen.length} to this
            post
          </button>
        </div>
      )}
    </div>
  );
}

function ExternalProviderPicker({
  provider,
  workspaceId,
  query,
  selected,
  onImported,
  driveReturn,
}: {
  provider: ExternalMediaProvider;
  workspaceId: string;
  query: string;
  selected: string[];
  onImported: (ids: string[]) => void;
  driveReturn?: DriveReturnControls;
}) {
  const [files, setFiles] = useState<ExternalProviderFile[]>([]);
  const [folders, setFolders] = useState<ExternalProviderFolder[]>([]);
  const [folderStack, setFolderStack] = useState<ExternalProviderFolder[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [driveAccessMode, setDriveAccessMode] = useState<"none" | "selected_files" | "full_drive">(
    "none",
  );
  const [driveSearch, setDriveSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const providerLabel = provider === "google_drive" ? "Google Drive" : "Dropbox";
  const currentFolderId = folderStack.at(-1)?.id ?? null;
  const currentDriveId = folderStack.at(-1)?.driveId ?? null;
  const effectiveQuery = provider === "google_drive" ? driveSearch : query;

  useEffect(() => {
    setFolderStack([]);
    setChosen([]);
    setDriveSearch("");
  }, [provider, workspaceId]);

  useEffect(() => {
    let active = true;
    const timeout = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const status = await getExternalMediaStatus(provider, workspaceId);
        if (!active) return;
        setConnected(status.connected);
        setConfigured(status.configured);
        setDriveAccessMode(provider === "google_drive" ? (status.accessMode ?? "none") : "none");
        if (!status.connected) {
          setFiles([]);
          setFolders([]);
          return;
        }
        if (provider === "google_drive" && status.accessMode !== "full_drive") {
          setFiles([]);
          setFolders([]);
          return;
        }
        const result = await listExternalMedia(
          provider,
          workspaceId,
          effectiveQuery,
          currentFolderId,
          currentDriveId,
        );
        if (active) {
          setFiles(result.files);
          setFolders(result.folders);
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load files.");
      } finally {
        if (active) setLoading(false);
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [provider, workspaceId, effectiveQuery, currentFolderId, currentDriveId]);

  async function connect() {
    try {
      const result =
        provider === "google_drive"
          ? await startGoogleDriveFullConnection(workspaceId)
          : await startExternalMediaConnection(provider, workspaceId);
      window.location.assign(result.url);
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Connection failed.");
    }
  }

  async function addChosen() {
    const picked = files.filter((file) => chosen.includes(file.id));
    if (!picked.length) return;
    setImporting(true);
    try {
      const result = await importExternalMedia(provider, workspaceId, picked);
      onImported(result.imported.map((item) => item.id).filter((id) => !selected.includes(id)));
      setChosen([]);
      toast.success(
        `Added ${result.imported.length} item${result.imported.length === 1 ? "" : "s"} from ${providerLabel}.`,
      );
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Could not add external media.");
    } finally {
      setImporting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading {providerLabel}…
      </div>
    );
  }
  if (!configured || !connected) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Cloud className="h-6 w-6" />
        </div>
        <div>
          <p className="font-semibold text-foreground">
            {!configured ? `${providerLabel} needs developer setup` : `Connect ${providerLabel}`}
          </p>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            {!configured
              ? "Add the provider credentials to the protected deployment settings first."
              : "Your originals stay in your account. WaveOS only saves the files you choose as references."}
          </p>
        </div>
        {configured && (
          <button
            type="button"
            onClick={connect}
            className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            Connect {providerLabel}
          </button>
        )}
      </div>
    );
  }
  if (error) {
    return <div className="py-16 text-center text-sm text-destructive">{error}</div>;
  }
  if (provider === "google_drive" && driveAccessMode !== "full_drive") {
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-xs text-muted-foreground">
          <p className="font-semibold text-foreground">Want Drive to stay inside WaveOS?</p>
          <p className="mt-1">
            A workspace manager can enable Full Drive browsing once in Settings. Until then, Google
            may open Safari for new files on iPhone.
          </p>
          <Link
            to="/settings"
            className="mt-2 inline-flex min-h-9 items-center rounded-full border border-primary/40 px-3 font-semibold text-primary"
          >
            Open Drive settings
          </Link>
        </div>
        <GoogleDrivePicker
          workspaceId={workspaceId}
          selected={selected}
          onImported={onImported}
          driveReturn={driveReturn}
        />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {provider === "google_drive" && (
        <div className="rounded-xl border border-primary/30 bg-primary/10 p-3">
          <p className="text-sm font-semibold text-foreground">Drive stays inside WaveOS</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Browse My Drive, Shared with me, and Shared drives without leaving this app.
          </p>
          <input
            value={driveSearch}
            onChange={(event) => setDriveSearch(event.target.value)}
            placeholder="Search Google Drive"
            className="mt-3 w-full rounded-lg border border-border bg-elevated px-3 py-2 text-sm outline-none focus:border-primary/60"
          />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-elevated/60 px-3 py-2">
        <div className="flex min-w-0 items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => {
              setDriveSearch("");
              setFolderStack([]);
            }}
            className="rounded-md px-2 py-1 font-medium text-foreground hover:bg-surface-2"
          >
            {providerLabel}
          </button>
          {folderStack.map((folder, index) => (
            <span key={folder.id} className="flex min-w-0 items-center gap-1">
              <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
              <button
                type="button"
                onClick={() => {
                  setDriveSearch("");
                  setFolderStack((current) => current.slice(0, index + 1));
                }}
                className="max-w-40 truncate rounded-md px-2 py-1 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
              >
                {folder.name}
              </button>
            </span>
          ))}
        </div>
        <span className="text-[11px] text-muted-foreground">JPG · PNG · MP4 · MOV only</span>
      </div>

      {!effectiveQuery && folders.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Folders
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {folders.map((folder) => (
              <button
                key={folder.id}
                type="button"
                onClick={() => {
                  setDriveSearch("");
                  setFolderStack((current) => [...current, folder]);
                }}
                className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-elevated p-3 text-left hover:border-primary/40 hover:bg-surface-2"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-400/10 text-sky-300">
                  <FolderOpen className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {folder.name}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {folder.path ?? `${providerLabel} folder`}
                  </span>
                </span>
                <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </div>
      )}

      {files.length === 0 && folders.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          {effectiveQuery
            ? "No matching media found."
            : "No compatible photos, videos or folders found here."}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {files.map((file) => {
            const isChosen = chosen.includes(file.id);
            return (
              <button
                key={file.id}
                type="button"
                onClick={() =>
                  setChosen((current) =>
                    isChosen ? current.filter((id) => id !== file.id) : [...current, file.id],
                  )
                }
                className={cn(
                  "group relative flex min-w-0 gap-3 overflow-hidden rounded-xl border bg-elevated p-3 text-left",
                  isChosen
                    ? "border-primary ring-2 ring-primary/40"
                    : "border-border hover:border-primary/40",
                )}
              >
                {file.thumbnailUrl ? (
                  <img
                    src={file.thumbnailUrl}
                    alt={file.name}
                    className="h-16 w-16 shrink-0 rounded-lg object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span
                    className={cn(
                      "flex h-16 w-16 shrink-0 items-center justify-center rounded-lg",
                      file.mimeType.startsWith("video/")
                        ? "bg-violet-400/10 text-violet-300"
                        : "bg-emerald-400/10 text-emerald-300",
                    )}
                  >
                    {file.mimeType.startsWith("video/") ? (
                      <FileVideo className="h-6 w-6" />
                    ) : (
                      <FileImage className="h-6 w-6" />
                    )}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span
                    className="block truncate text-sm font-semibold text-foreground"
                    title={file.name}
                  >
                    {file.name}
                  </span>
                  <span className="mt-1 block truncate text-[11px] text-muted-foreground">
                    {file.path ?? providerLabel}
                  </span>
                  <span className="mt-2 block text-[11px] text-muted-foreground">
                    {externalFileDetails(file).join(" · ")}
                  </span>
                </span>
                {isChosen && (
                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {chosen.length > 0 && (
        <div className="sticky bottom-0 flex justify-end border-t border-border bg-surface/95 pt-3 backdrop-blur">
          <button
            type="button"
            onClick={addChosen}
            disabled={importing}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {importing && <Loader2 className="h-4 w-4 animate-spin" />}
            Add {chosen.length} to this post
          </button>
        </div>
      )}
    </div>
  );
}

function externalFileDetails(file: ExternalProviderFile) {
  const details = [file.mimeType.startsWith("video/") ? "Video" : "Image"];
  if (file.width && file.height) details.push(`${file.width}×${file.height}`);
  if (file.durationSeconds) details.push(formatDuration(file.durationSeconds));
  if (file.sizeBytes) details.push(formatFileSize(file.sizeBytes));
  return details;
}

function formatFileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function formatDuration(seconds: number) {
  const rounded = Math.round(seconds);
  const minutes = Math.floor(rounded / 60);
  return `${minutes}:${String(rounded % 60).padStart(2, "0")}`;
}

function GoogleDrivePicker({
  workspaceId,
  selected,
  onImported,
  driveReturn,
}: {
  workspaceId: string;
  selected: string[];
  onImported: (ids: string[]) => void;
  driveReturn?: DriveReturnControls;
}) {
  const [opening, setOpening] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const pickerRef = useRef<GooglePickerInstance | null>(null);
  const [isStandaloneIos, setStandaloneIos] = useState(false);
  const [useSafariHandoff, setUseSafariHandoff] = useState(false);
  const [showSafariHelp, setShowSafariHelp] = useState(false);
  const [browserUrl, setBrowserUrl] = useState<string | null>(null);
  const [safariError, setSafariError] = useState<string | null>(null);
  const [savingBrowser, setSavingBrowser] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [authorizedBrowser, setAuthorizedBrowser] = useState(false);
  const [mobileStarting, setMobileStarting] = useState(false);
  const attempt = useRef(0);
  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches;
    setStandaloneIos(isIosHomeScreen(window.navigator, standalone));
    setUseSafariHandoff(
      requiresExternalSafariForDrive(window.navigator, standalone, window.self !== window.top),
    );
  }, []);

  function closePicker() {
    attempt.current += 1;
    pickerRef.current?.setVisible(false);
    pickerRef.current = null;
    setPickerOpen(false);
    driveReturn?.clear();
  }

  function cancelPicker() {
    closePicker();
    setNotice("Google Drive closed. No files were added.");
  }

  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancelPicker();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pickerOpen]);

  useEffect(() => {
    if (pickerOpen) document.body.setAttribute("data-waveos-drive-picker", "true");
    return () => {
      document.body.removeAttribute("data-waveos-drive-picker");
    };
  }, [pickerOpen]);

  useEffect(
    () => () => {
      attempt.current += 1;
      pickerRef.current?.setVisible(false);
    },
    [],
  );
  // Google owns its cross-origin dialog and storage-access prompts. Private DOM
  // classes and foreground timing cannot tell us whether authentication failed.
  // Close only on an explicit callback, Exit, or component unmount.

  async function openPicker() {
    setOpening(true);
    setOpenError(null);
    setNotice(null);
    const currentAttempt = ++attempt.current;
    try {
      try {
        driveReturn?.checkpoint();
      } catch {
        // Optional local draft recovery must never gate a valid Google token.
        setNotice(
          "Automatic draft recovery is unavailable in this browser. Keep this page open; save your draft before leaving it.",
        );
      }
      const config = await getGooglePickerToken(workspaceId);
      await loadGooglePickerScript();
      if (currentAttempt !== attempt.current) return;
      const googleApi = (window as unknown as { google?: GooglePickerGlobal }).google;
      if (!googleApi?.picker) throw new Error("Google Picker did not load.");
      const mediaTypes = "image/jpeg,image/png,video/mp4,video/quicktime";
      const myDriveView = new googleApi.picker.DocsView(googleApi.picker.ViewId.DOCS)
        .setIncludeFolders(true)
        .setSelectFolderEnabled(false)
        .setEnableDrives(false)
        .setMode(googleApi.picker.DocsViewMode.GRID)
        .setMimeTypes(mediaTypes);
      const sharedWithMeView = new googleApi.picker.DocsView(googleApi.picker.ViewId.DOCS)
        .setIncludeFolders(true)
        .setSelectFolderEnabled(false)
        .setEnableDrives(false)
        .setOwnedByMe(false)
        .setMode(googleApi.picker.DocsViewMode.GRID)
        .setMimeTypes(mediaTypes);
      const sharedDrivesView = new googleApi.picker.DocsView(googleApi.picker.ViewId.DOCS)
        .setIncludeFolders(true)
        .setSelectFolderEnabled(false)
        .setEnableDrives(true)
        .setMode(googleApi.picker.DocsViewMode.GRID)
        .setMimeTypes(mediaTypes);
      const picker = new googleApi.picker.PickerBuilder()
        .enableFeature(googleApi.picker.Feature.MULTISELECT_ENABLED)
        .enableFeature(googleApi.picker.Feature.SUPPORT_DRIVES)
        .setDeveloperKey(config.apiKey)
        .setAppId(config.appId)
        .setOAuthToken(config.accessToken)
        .setOrigin(window.location.origin)
        .addView(myDriveView)
        .addView(sharedWithMeView)
        .addView(sharedDrivesView)
        .setCallback(async (data: GooglePickerResult) => {
          if (currentAttempt !== attempt.current) return;
          const outcome = drivePickerOutcome(data.action, data.docs?.length ?? 0);
          if (outcome === "cancelled") {
            cancelPicker();
            return;
          }
          if (outcome === "failed" || outcome === "empty") {
            closePicker();
            setOpenError(
              outcome === "empty"
                ? "Google Drive returned no files. Choose files and try again."
                : "Google Drive reported a problem. No files were added. Try again or continue in Safari.",
            );
            return;
          }
          if (outcome !== "picked" || !data.docs?.length) return;
          closePicker();
          try {
            const supportedDocs = data.docs.filter(isGoogleDriveMedia);
            if (!supportedDocs.length) {
              setOpenError("Choose an image or video file to add to this post.");
              toast.error("Choose an image or video file to add to this post.");
              return;
            }
            const files: ExternalProviderFile[] = supportedDocs.map((doc) => ({
              id: doc.id,
              name: doc.name,
              mimeType: googleDriveMediaMimeType(doc),
              sizeBytes: Number(doc.sizeBytes ?? 0),
              thumbnailUrl: doc.thumbnails?.find((thumbnail) => thumbnail.url)?.url ?? null,
              webUrl: doc.url ?? null,
              parentId: doc.parentId ?? null,
              path: null,
              modifiedAt: null,
              width: null,
              height: null,
              durationSeconds: null,
            }));
            const imported = await importExternalMedia("google_drive", workspaceId, files);
            if (!imported.imported.length) {
              setOpenError("Google Drive returned no imported files. Try choosing files again.");
              return;
            }
            onImported(
              imported.imported.map((item) => item.id).filter((id) => !selected.includes(id)),
            );
            toast.success(
              `Added ${imported.imported.length} item${imported.imported.length === 1 ? "" : "s"} from Google Drive.`,
            );
            setNotice(
              "Files added to your media selection. Confirm your selection to attach them to the post.",
            );
          } catch (reason) {
            setOpenError(
              reason instanceof Error ? reason.message : "Could not add Google Drive media.",
            );
            toast.error(
              reason instanceof Error ? reason.message : "Could not add Google Drive media.",
            );
          }
        })
        .build();
      pickerRef.current = picker;
      picker.setVisible(true);
      setPickerOpen(true);
    } catch (reason) {
      driveReturn?.clear();
      const message = reason instanceof Error ? reason.message : "Google Picker could not open.";
      setOpenError(message);
      toast.error(message);
    } finally {
      setOpening(false);
    }
  }

  async function openMobilePicker() {
    if (!driveReturn || mobileStarting) return;
    const browserTab = useSafariHandoff ? null : window.open("about:blank", "_blank");
    setMobileStarting(true);
    setOpenError(null);
    try {
      const savedUrl = new URL(await driveReturn.prepareBrowser(selected));
      const result = await startGoogleDriveMobilePicker(
        workspaceId,
        `${savedUrl.pathname}${savedUrl.search}`,
      );
      if (useSafariHandoff) window.location.assign(safariOpenUrl(result.url));
      else if (browserTab) browserTab.location.replace(result.url);
      else window.location.assign(result.url);
    } catch (reason) {
      browserTab?.close();
      setOpenError(
        reason instanceof Error ? reason.message : "Google Drive could not open in Safari.",
      );
      setMobileStarting(false);
    }
  }

  if (authorizedBrowser)
    return (
      <DriveAuthorizedBrowser
        workspaceId={workspaceId}
        selected={selected}
        onImported={onImported}
        onBack={() => setAuthorizedBrowser(false)}
      />
    );

  return (
    <div className="flex min-w-0 flex-col items-center justify-center gap-3 py-4 text-center sm:py-14 [&_button]:h-auto [&_button]:min-h-10 [&_button]:max-w-full [&_button]:whitespace-normal">
      {pickerOpen &&
        createPortal(
          <Button
            type="button"
            onClick={cancelPicker}
            aria-label="Exit Google Drive"
            className="waveos-drive-exit fixed right-3 z-[2147483647] min-h-12 touch-manipulation border-2 border-border bg-background text-foreground"
            style={{ top: "max(0.75rem, env(safe-area-inset-top))", pointerEvents: "auto" }}
          >
            <X className="h-5 w-5" />
            Exit Google Drive
          </Button>,
          document.body,
        )}
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary sm:h-12 sm:w-12 sm:rounded-2xl">
        <Cloud className="h-5 w-5 sm:h-6 sm:w-6" />
      </div>
      <div>
        <p className="font-semibold text-foreground">
          {opening
            ? "Opening Google Drive…"
            : pickerOpen
              ? "Google Drive is open"
              : openError
                ? "Google Drive could not open"
                : "Google Drive"}
        </p>
        <p className="mt-1 max-w-md text-xs text-muted-foreground sm:hidden">
          {useSafariHandoff
            ? "Google sign-in needs Safari. Your draft stays saved."
            : "Choose photos or videos from Drive."}
        </p>
        <p className="mt-1 hidden max-w-md text-xs text-muted-foreground sm:block">
          Browse My Drive, shared folders and Shared drives. WaveOS only receives the photos or
          videos you select.
        </p>
        {openError && (
          <p role="alert" className="mt-2 max-w-md text-xs text-destructive">
            {openError}
          </p>
        )}
        {notice && (
          <p role="status" className="mt-2 max-w-md text-xs text-muted-foreground">
            {notice}
          </p>
        )}
      </div>
      {useSafariHandoff && !pickerOpen && !opening && (
        <Button disabled={!driveReturn || mobileStarting} onClick={() => void openMobilePicker()}>
          {mobileStarting ? (
            <Loader2 className="animate-spin" />
          ) : (
            <ExternalLink className="size-4" />
          )}
          {mobileStarting ? "Opening Safari…" : "Continue in Safari"}
        </Button>
      )}
      {showSafariHelp && !useSafariHandoff && !pickerOpen && !opening && (
        <div className="max-w-sm space-y-2 border-t border-border pt-3 text-left text-xs text-muted-foreground">
          <p className="font-semibold text-foreground">
            {isStandaloneIos ? "Continue from the Home Screen app in Safari" : "Continue in Safari"}
          </p>
          <p className="sm:hidden">Save this post, then continue in Safari.</p>
          <p className="hidden sm:block">
            If this browser blocks Google, save the post and open the same draft in Safari. After
            choosing files, save the draft in Safari and reopen it in WaveOS.
          </p>
          {driveReturn && !browserUrl && (
            <Button
              variant="outline"
              disabled={savingBrowser || opening || pickerOpen}
              onClick={async () => {
                setSavingBrowser(true);
                setSafariError(null);
                try {
                  setBrowserUrl(await driveReturn.prepareBrowser(selected));
                } catch {
                  setSafariError("The draft could not be saved. Stay here and try again.");
                } finally {
                  setSavingBrowser(false);
                }
              }}
            >
              {savingBrowser ? "Saving draft…" : "Save draft for Safari"}
            </Button>
          )}
          {safariError && (
            <p role="alert" className="text-destructive">
              {safariError}
            </p>
          )}
          {browserUrl && !savingBrowser && (
            <>
              <Button variant="outline" asChild>
                <a href={safariOpenUrl(browserUrl)} rel="noopener noreferrer">
                  Open saved draft in Safari <ExternalLink className="size-4" />
                </a>
              </Button>
              <p>
                Your draft is saved. If this app blocks opening Safari, open Safari yourself and
                paste the link below into its address bar. This opens the same saved post, not a new
                post.
              </p>
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(browserUrl);
                    setNotice(
                      "Saved-draft link copied. Open Safari and paste it into the address bar.",
                    );
                  } catch {
                    setNotice("Copy the saved-draft link below and paste it into Safari.");
                  }
                }}
              >
                Copy saved-draft link
              </Button>
              <input
                aria-label="Saved-draft Safari link"
                value={browserUrl}
                readOnly
                onFocus={(event) => event.target.select()}
                className="w-full rounded border border-border bg-background p-2 text-foreground"
              />
            </>
          )}
          {!driveReturn && (
            <p>Close the media window and save your post before continuing in Safari.</p>
          )}
        </div>
      )}
      {opening ? (
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      ) : !pickerOpen && !useSafariHandoff ? (
        <Button
          type="button"
          onClick={openPicker}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          {openError ? "Try Google Drive again" : "Browse Google Drive"}
        </Button>
      ) : null}
      {!pickerOpen && !opening && !useSafariHandoff && !showSafariHelp && (
        <Button
          variant="ghost"
          className="text-xs text-muted-foreground"
          onClick={() => setShowSafariHelp(true)}
        >
          Open in Safari <ExternalLink className="size-3.5" />
        </Button>
      )}
      {!opening && !pickerOpen && (
        <>
          <Button variant="outline" onClick={() => setAuthorizedBrowser(true)}>
            <span className="sm:hidden">Previously authorized</span>
            <span className="hidden sm:inline">Browse previously authorized files</span>
          </Button>
          <p className="hidden max-w-md text-xs text-muted-foreground sm:block">
            Use this only when Google cannot open. It cannot grant access to new files.
          </p>
        </>
      )}
    </div>
  );
}

function isGoogleDriveMedia(doc: { name: string; mimeType: string }) {
  return ["image/jpeg", "image/png", "video/mp4", "video/quicktime"].includes(
    googleDriveMediaMimeType(doc).toLowerCase(),
  );
}

function googleDriveMediaMimeType(doc: { name: string; mimeType: string }) {
  if (
    ["image/jpeg", "image/png", "video/mp4", "video/quicktime"].includes(doc.mimeType.toLowerCase())
  ) {
    return doc.mimeType.toLowerCase();
  }
  const extension = doc.name.split(".").pop()?.toLowerCase() ?? "";
  const types: Record<string, string> = {
    jpeg: "image/jpeg",
    jpg: "image/jpeg",
    png: "image/png",
    mov: "video/quicktime",
    mp4: "video/mp4",
  };
  return types[extension] ?? doc.mimeType;
}

type GooglePickerResult = {
  action: string;
  docs?: Array<{
    id: string;
    name: string;
    mimeType: string;
    sizeBytes?: number | string;
    url?: string;
    parentId?: string;
    thumbnails?: Array<{ url?: string }>;
  }>;
};

type GooglePickerInstance = { setVisible: (visible: boolean) => void };

type GooglePickerBuilder = {
  enableFeature: (feature: string) => GooglePickerBuilder;
  setDeveloperKey: (value: string) => GooglePickerBuilder;
  setAppId: (value: string) => GooglePickerBuilder;
  setOAuthToken: (value: string) => GooglePickerBuilder;
  setOrigin: (value: string) => GooglePickerBuilder;
  addView: (value: unknown) => GooglePickerBuilder;
  setCallback: (value: (data: GooglePickerResult) => void) => GooglePickerBuilder;
  build: () => GooglePickerInstance;
};

type GooglePickerGlobal = {
  picker: {
    DocsView: new (viewId: string) => {
      setIncludeFolders: (included: boolean) => GoogleDocsView;
      setSelectFolderEnabled: (enabled: boolean) => GoogleDocsView;
      setEnableDrives: (enabled: boolean) => GoogleDocsView;
      setOwnedByMe: (owned: boolean) => GoogleDocsView;
      setMode: (mode: string) => GoogleDocsView;
      setMimeTypes: (value: string) => GoogleDocsView;
    };
    PickerBuilder: new () => GooglePickerBuilder;
    ViewId: { DOCS: string };
    DocsViewMode: { GRID: string; LIST: string };
    Feature: { MULTISELECT_ENABLED: string; SUPPORT_DRIVES: string };
    Action: { PICKED: string; CANCEL: string };
  };
};

type GoogleDocsView = {
  setIncludeFolders: (included: boolean) => GoogleDocsView;
  setSelectFolderEnabled: (enabled: boolean) => GoogleDocsView;
  setEnableDrives: (enabled: boolean) => GoogleDocsView;
  setOwnedByMe: (owned: boolean) => GoogleDocsView;
  setMode: (mode: string) => GoogleDocsView;
  setMimeTypes: (value: string) => GoogleDocsView;
};

let googlePickerLoader: Promise<void> | null = null;
function loadGooglePickerScript() {
  if ((window as unknown as { google?: GooglePickerGlobal }).google?.picker)
    return Promise.resolve();
  if (googlePickerLoader) return googlePickerLoader;
  googlePickerLoader = new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(
      () =>
        reject(new Error("Google Drive took too long to load. Try again or continue in Safari.")),
      15000,
    );
    const finish = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    const fail = (message: string) => {
      window.clearTimeout(timeout);
      reject(new Error(message));
    };
    const script = document.createElement("script");
    script.src = "https://apis.google.com/js/api.js";
    script.async = true;
    script.onload = () => {
      const gapi = (
        window as unknown as { gapi?: { load: (name: string, callback: () => void) => void } }
      ).gapi;
      if (!gapi) return fail("Google API did not load.");
      gapi.load("picker", finish);
    };
    script.onerror = () => fail("Google Picker could not be downloaded.");
    document.head.appendChild(script);
  }).catch((reason) => {
    googlePickerLoader = null;
    throw reason;
  });
  return googlePickerLoader;
}
