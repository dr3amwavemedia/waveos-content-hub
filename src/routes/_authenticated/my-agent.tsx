import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  ArrowUp,
  BarChart3,
  BriefcaseBusiness,
  CheckCircle2,
  CalendarClock,
  Cloud,
  CloudOff,
  FileText,
  FolderOpen,
  Globe2,
  ImageIcon,
  Loader2,
  ListChecks,
  Megaphone,
  MessageSquareText,
  Mic,
  MicOff,
  Plus,
  Search,
  Sparkles,
  Volume2,
  TrendingUp,
  Video,
  VolumeX,
  WandSparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { RequireFeature } from "@/components/app/require-feature";
import { AiProcessingIndicator } from "@/components/app/ai-processing-indicator";
import { MediaPicker } from "@/routes/_authenticated/create";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { waveAssist } from "@/lib/wave-assist.functions";
import {
  createAgentCampaign,
  createAgentPostDraft,
  getAgentCampaignReview,
  getAgentPerformanceSnapshot,
} from "@/lib/my-agent-actions.functions";
import {
  getAgentConversation,
  syncAgentConversation,
} from "@/lib/my-agent-conversations.functions";
import { campaignIntent } from "@/lib/my-agent-intent";
import { discoverTrends } from "@/lib/trending-now.functions";
import { researchCompetitor } from "@/lib/competitive-research.functions";
import { analyzeSeoGrowth } from "@/lib/seo-growth.functions";
import { useMediaAssets, useMediaFolders, useUploadAsset } from "@/hooks/use-media";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/use-permissions";
import { useActualCurrentUser, useCurrentUser } from "@/hooks/use-waveos";
import { isWorkspaceNavigationAllowed } from "@/lib/staff-route-access";
import { useImpersonateClient } from "@/hooks/use-impersonation";
import { useWorkflowDraft } from "@/hooks/use-workflow-draft";
import { AGENT_PROFILE_WORKFLOW, agentConversationKey, agentProfileMemory, type AgentProfileMemory } from "@/lib/my-agent-profile";
import { agentCampaignHandoffPayload } from "@/components/campaign/use-campaign-manager";
import { zonedDateTimeToIso } from "@/lib/date-time";

type AgentMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  inputMode: "text" | "voice";
};

const MAX_VISIBLE_MESSAGES = 24;

function newAgentMessage(
  role: AgentMessage["role"],
  content: string,
  inputMode: AgentMessage["inputMode"] = "text",
): AgentMessage {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    role,
    content,
    createdAt: Date.now(),
    inputMode,
  };
}

function restoreAgentMessages(value: unknown): AgentMessage[] {
  if (!Array.isArray(value)) return [];
  const baseTime = Date.now() - value.length;
  return value
    .filter(
      (message) =>
        (message?.role === "user" || message?.role === "assistant") &&
        typeof message.content === "string",
    )
    .map((message, index) => ({
      id:
        typeof message.id === "string" && message.id
          ? message.id
          : `restored-${baseTime + index}-${index}`,
      role: message.role as AgentMessage["role"],
      content: message.content as string,
      createdAt:
        typeof message.createdAt === "number" && Number.isFinite(message.createdAt)
          ? message.createdAt
          : baseTime + index,
      inputMode: (message.inputMode === "voice" ? "voice" : "text") as AgentMessage["inputMode"],
    }))
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(-MAX_VISIBLE_MESSAGES);
}

type AgentPerformanceSnapshot = {
  asOf: string;
  rangeStart: string | null;
  rangeEnd: string | null;
  capturedAt: string | null;
  metrics: Array<{
    key: string;
    label: string;
    value: number;
    unit: string;
    previousValue: number | null;
    changePercent: number | null;
    coverage: string;
    sourceReference: string;
  }>;
  message: string | null;
};

type AgentCampaignDraft = {
  name: string;
  goal: "awareness" | "engagement" | "leads" | "launch" | "retention";
  durationDays: number;
  maxPosts: number;
  platforms: string[];
};

type AgentCampaignReview = {
  campaign: null | {
    id: string;
    name: string;
    goal: string;
    startDate: string;
    endDate: string;
    platforms: string[];
    status: string;
    maxPosts: number;
    plannedItems: number;
    linkedPosts: number;
    captionReady: number;
    items: Array<{
      position: number;
      plannedDate: string | null;
      platform: string | null;
      workingTitle: string | null;
      copyBrief: string;
      status: string;
    }>;
  };
  findings: string[];
};

type AgentPostPlatform = "instagram" | "facebook" | "linkedin" | "tiktok" | "youtube" | "x";

type AgentPostDraft = {
  idea: string;
  platforms: AgentPostPlatform[];
  placement: "feed" | "story" | "reel";
  caption: string;
  variants: Array<{ platform: AgentPostPlatform; caption: string }>;
  mediaAssetIds: string[];
  timing: "now" | "schedule" | "later";
  scheduledAt: string;
};

type AgentTrend = {
  id: string;
  title: string;
  url: string;
  source: string;
  excerpt: string;
  platform?: "TikTok" | "Instagram" | "YouTube" | "Facebook";
  thumbnail?: string;
  creator?: string;
  engagementEvidence?: string;
};

type AgentCompetitiveReport = {
  company: string | null;
  website: string | null;
  sections: Array<{ title: string; findings: Array<{ text: string; sources: string[] }> }>;
  ideas: Array<{ text: string; sources: string[] }>;
  limitations: string[];
};

type AgentSeoReport = {
  business: string | null;
  website: string | null;
  summary: string;
  quickWins: string[];
  actions: Array<{ title: string; why: string; priority: "high" | "medium" | "low" }>;
  limitations: string[];
};

function localDateKey() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

type SpeechResultEvent = {
  results: ArrayLike<{ 0?: { transcript?: string } }>;
};

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export const Route = createFileRoute("/_authenticated/my-agent")({
  component: () => (
    <RequireFeature
      feature="can_use_ai_tools"
      title="My Agent is not included in this plan"
      description="Upgrade your WaveOS plan to use workspace-aware text and voice guidance."
    >
      <ActiveAgentProfile />
    </RequireFeature>
  ),
  head: () => ({ meta: [{ title: "My Agent — WaveOS" }] }),
});

function AgentMessageContent({ content }: { content: string }) {
  const inline = (text: string) =>
    text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={index} className="font-semibold text-slate-100">
          {part.slice(2, -2)}
        </strong>
      ) : (
        <span key={index}>{part}</span>
      ),
    );

  return (
    <div className="space-y-2 whitespace-normal">
      {content.split("\n").map((raw, index) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <div key={index} className="h-1" aria-hidden="true" />;
        if (/^---+$/.test(line.trim())) {
          return <div key={index} className="my-2 border-t border-cyan-200/10" />;
        }
        const heading = line.match(/^#{1,4}\s+(.+)$/);
        if (heading) {
          return (
            <p key={index} className="pt-1 font-semibold text-slate-100">
              {inline(heading[1])}
            </p>
          );
        }
        const bullet = line.match(/^[-*]\s+(.+)$/);
        if (bullet) {
          return (
            <div key={index} className="flex gap-2">
              <span className="mt-[.55rem] h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300/70" />
              <p className="min-w-0">{inline(bullet[1])}</p>
            </div>
          );
        }
        const numbered = line.match(/^(\d+)\.\s+(.+)$/);
        if (numbered) {
          return (
            <div key={index} className="flex gap-2">
              <span className="shrink-0 font-semibold text-cyan-200/80">{numbered[1]}.</span>
              <p className="min-w-0">{inline(numbered[2])}</p>
            </div>
          );
        }
        return <p key={index}>{inline(line)}</p>;
      })}
    </div>
  );
}

function ActiveAgentProfile() {
  const { activeWorkspace } = useWorkspace();
  const { data: user } = useActualCurrentUser();
  const preview = useImpersonateClient();
  if (preview.on || user?.actingAsStaff) {
    return <p className="surface-card p-4">My Agent history is private to the signed-in profile. Exit profile preview to continue.</p>;
  }
  if (!activeWorkspace || !user) return <p role="status">Loading your agent profile…</p>;
  return (
    <MyAgentPage
      key={agentConversationKey(user.actualUserId, activeWorkspace.id)}
      userId={user.actualUserId}
      profileName={[user.firstName, user.lastName].filter(Boolean).join(" ") || "Your profile"}
    />
  );
}

function AgentProfileSettings({ userId, workspaceId }: { userId: string; workspaceId: string }) {
  const memory = useWorkflowDraft<AgentProfileMemory>({
    workspaceId,
    workflowKey: AGENT_PROFILE_WORKFLOW,
    userId,
  });
  const [edited, setEdited] = useState<AgentProfileMemory>();
  const [saved, setSaved] = useState(false);
  const persisted = agentProfileMemory.safeParse(memory.data?.payload);
  const values = edited ?? (persisted.success ? persisted.data : { goals: "", preferences: "" });
  return (
    <details className="border-b border-cyan-200/10 px-4 py-2">
      <summary className="flex min-h-11 items-center text-sm font-medium text-cyan-100">
        Agent profile
      </summary>
      {memory.isError ? (
        <p role="alert" className="text-sm text-amber-200">Your profile preferences could not be loaded.</p>
      ) : (
        <form className="grid gap-2 pb-2 sm:grid-cols-2" onSubmit={(event) => {
          event.preventDefault();
          setSaved(false);
          const input = agentProfileMemory.safeParse(values);
          if (input.success) memory.save.mutate(input.data, { onSuccess: () => setSaved(true) });
        }}>
          <label className="grid gap-1 text-sm">Goals
            <textarea aria-label="Goals" className="rounded-lg border border-cyan-200/20 bg-slate-950/30 p-2" maxLength={600} disabled={memory.isPending} value={values.goals} onChange={(event) => { setSaved(false); setEdited({ ...values, goals: event.target.value }); }} />
          </label>
          <label className="grid gap-1 text-sm">Working preferences
            <textarea aria-label="Working preferences" className="rounded-lg border border-cyan-200/20 bg-slate-950/30 p-2" maxLength={600} disabled={memory.isPending} value={values.preferences} onChange={(event) => { setSaved(false); setEdited({ ...values, preferences: event.target.value }); }} />
          </label>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button type="submit" disabled={!edited || memory.isPending || memory.save.isPending}>Save agent profile</Button>
            {saved && <span role="status">Agent profile saved.</span>}
            {memory.save.isError && <span role="alert">Could not save your agent profile. Try again.</span>}
          </div>
        </form>
      )}
    </details>
  );
}

function MyAgentPage({ userId, profileName }: { userId: string; profileName: string }) {
  const { activeWorkspace } = useWorkspace();
  const permissions = usePermissions();
  const { data: currentUser } = useCurrentUser();
  const allowsRoute = (path: string) => isWorkspaceNavigationAllowed(currentUser, path);
  const canOpenPostEditor = permissions.can("can_connect_socials") && allowsRoute("/create");
  const canOpenCampaigns = permissions.can("can_use_campaign_manager") && allowsRoute("/campaigns");
  const canOpenStudio = permissions.can("can_use_creative_studio") && allowsRoute("/creative-studio");
  const canOpenVideo = permissions.can("can_use_creative_studio") && allowsRoute("/video-maker");
  const canOpenAnalytics = permissions.can("can_view_analytics_checkup") && allowsRoute("/analytics");
  const canOpenLibrary = permissions.can("can_view_media_library") && allowsRoute("/content");
  const navigate = useNavigate();
  const assist = useServerFn(waveAssist);
  const loadConversation = useServerFn(getAgentConversation);
  const saveConversation = useServerFn(syncAgentConversation);
  const getPerformance = useServerFn(getAgentPerformanceSnapshot);
  const reviewCampaign = useServerFn(getAgentCampaignReview);
  const saveAgentCampaign = useServerFn(createAgentCampaign);
  const saveAgentPost = useServerFn(createAgentPostDraft);
  const findTrends = useServerFn(discoverTrends);
  const researchBusiness = useServerFn(researchCompetitor);
  const runSeoAudit = useServerFn(analyzeSeoGrowth);
  const workspaceId = activeWorkspace?.id ?? null;
  const workspaceTimeZone = activeWorkspace?.timezone ?? "UTC";
  const [campaignMediaFolderId, setCampaignMediaFolderId] = useState<string | null>(null);
  const [campaignMediaIds, setCampaignMediaIds] = useState<string[]>([]);
  const campaignFolders = useMediaFolders(workspaceId);
  const campaignFolderAssets = useMediaAssets(
    workspaceId,
    campaignMediaFolderId ? { folderId: campaignMediaFolderId } : {},
  );
  const storageKey = workspaceId ? agentConversationKey(userId, workspaceId) : null;
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [historyState, setHistoryState] = useState<"loading" | "synced" | "local">("loading");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceReplies, setVoiceReplies] = useState(false);
  const [activeTool, setActiveTool] = useState<
    | "campaign"
    | "campaign_review"
    | "performance"
    | "post"
    | "studio"
    | "trends"
    | "competitive"
    | "seo"
    | "media"
    | "publish"
    | "operations"
    | null
  >(null);
  const [toolBusy, setToolBusy] = useState(false);
  const [toolError, setToolError] = useState<string | null>(null);
  const [performance, setPerformance] = useState<AgentPerformanceSnapshot | null>(null);
  const [performanceAnchorMessageId, setPerformanceAnchorMessageId] = useState<string | null>(null);
  const [performanceExpanded, setPerformanceExpanded] = useState(true);
  const [campaignReview, setCampaignReview] = useState<AgentCampaignReview | null>(null);
  const [performanceFocus, setPerformanceFocus] = useState<string | null>(null);
  const [campaignStep, setCampaignStep] = useState(0);
  const [campaignSaved, setCampaignSaved] = useState<null | {
    id: string;
    name: string;
    plannedItems: number;
    startDate: string;
    endDate: string;
  }>(null);
  const [campaignDraft, setCampaignDraft] = useState<AgentCampaignDraft>({
    name: "",
    goal: "awareness",
    durationDays: 30,
    maxPosts: 8,
    platforms: ["instagram"],
  });
  const [campaignHandoffId, setCampaignHandoffId] = useState<string>();
  const campaignHandoff = useWorkflowDraft<ReturnType<typeof agentCampaignHandoffPayload>>({
    workspaceId: campaignHandoffId ? workspaceId : null,
    workflowKey: "campaign-manager",
    entityId: campaignHandoffId,
    userId,
  });
  const [postStep, setPostStep] = useState(0);
  const [postDraft, setPostDraft] = useState<AgentPostDraft>({
    idea: "",
    platforms: ["instagram"],
    placement: "feed",
    caption: "",
    variants: [],
    mediaAssetIds: [],
    timing: "later",
    scheduledAt: "",
  });
  const [postSaved, setPostSaved] = useState<null | { id: string; title: string; variantsSaved: boolean }>(null);
  const [trendQuery, setTrendQuery] = useState("");
  const [trendType, setTrendType] = useState<"topic" | "hook" | "format" | "audio">("topic");
  const [trendResults, setTrendResults] = useState<AgentTrend[]>([]);
  const [competitiveUrl, setCompetitiveUrl] = useState("");
  const [competitiveReport, setCompetitiveReport] = useState<AgentCompetitiveReport | null>(null);
  const [seoWebsite, setSeoWebsite] = useState("");
  const [seoReport, setSeoReport] = useState<AgentSeoReport | null>(null);
  const [showAgentMediaPicker, setShowAgentMediaPicker] = useState(false);
  const [agentPickedMedia, setAgentPickedMedia] = useState<string[]>([]);
  const uploadAgentMedia = useUploadAsset(workspaceId);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const lastSavedHistory = useRef("");
  const [loadedStorageKey, setLoadedStorageKey] = useState<string | null>(null);

  useEffect(() => {
    if (!storageKey) {
      setMessages([]);
      setThreadId(null);
      setHistoryState("local");
      setLoadedStorageKey(null);
      return;
    }
    let cancelled = false;
    setHistoryState("loading");
    void loadConversation({ data: { workspaceId: workspaceId!, profileId: userId } })
      .then((result) => {
        if (cancelled) return;
        const cloudMessages = restoreAgentMessages(result.messages);
        let localMessages: AgentMessage[] = [];
        try {
          const stored = sessionStorage.getItem(storageKey);
          localMessages = restoreAgentMessages(stored ? JSON.parse(stored) : []);
        } catch {
          localMessages = [];
        }
        const restored = cloudMessages.length ? cloudMessages : localMessages;
        lastSavedHistory.current = JSON.stringify(restored);
        setMessages(restored);
        setThreadId(result.threadId ?? crypto.randomUUID());
        setHistoryState(result.cloudAvailable ? "synced" : "local");
        setLoadedStorageKey(storageKey);
      })
      .catch(() => {
        if (cancelled) return;
        try {
          const stored = sessionStorage.getItem(storageKey);
          setMessages(restoreAgentMessages(stored ? JSON.parse(stored) : []));
        } catch {
          setMessages([]);
        }
        setThreadId(crypto.randomUUID());
        setHistoryState("local");
        setLoadedStorageKey(storageKey);
      });
    return () => {
      cancelled = true;
    };
  }, [loadConversation, storageKey, userId, workspaceId]);

  useEffect(() => {
    const serialized = JSON.stringify(messages.slice(-MAX_VISIBLE_MESSAGES));
    if (storageKey && loadedStorageKey === storageKey) {
      try {
        sessionStorage.setItem(storageKey, serialized);
      } catch {
        // Storage can be blocked in private browsers. Cloud sync is independent.
      }
    }
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    if (
      !workspaceId ||
      !threadId ||
      !messages.length ||
      serialized === lastSavedHistory.current ||
      loadedStorageKey !== storageKey ||
      historyState !== "synced"
    )
      return;
    const timer = window.setTimeout(() => {
      const firstUserMessage = messages.find((message) => message.role === "user")?.content.trim();
      void saveConversation({
        data: {
          workspaceId,
          profileId: userId,
          threadId,
          title: (firstUserMessage || "New conversation").slice(0, 120),
          messages: messages.slice(-MAX_VISIBLE_MESSAGES),
        },
      })
        .then((result) => {
          if (!result.cloudAvailable) setHistoryState("local");
          else lastSavedHistory.current = serialized;
        })
        .catch(() => setHistoryState("local"));
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    historyState,
    loadedStorageKey,
    messages,
    saveConversation,
    storageKey,
    threadId,
    userId,
    workspaceId,
  ]);

  useEffect(
    () => () => {
      const recognition = recognitionRef.current;
      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        recognition.stop();
      }
      window.speechSynthesis?.cancel();
    },
    [],
  );

  function addUserMessage(content: string, inputMode: AgentMessage["inputMode"] = "text") {
    const message = newAgentMessage("user", content, inputMode);
    setMessages((current) => [...current, message].slice(-MAX_VISIBLE_MESSAGES));
    return message;
  }

  function startCampaignBuilder(prompt?: string, inputMode: AgentMessage["inputMode"] = "text") {
    if (prompt) addUserMessage(prompt, inputMode);
    setDraft("");
    setToolError(null);
    setCampaignSaved(null);
    setCampaignHandoffId(crypto.randomUUID());
    setCampaignStep(0);
    setCampaignDraft({
      name: "",
      goal: "awareness",
      durationDays: 30,
      maxPosts: 8,
      platforms: ["instagram"],
    });
    setCampaignMediaFolderId(null);
    setCampaignMediaIds([]);
    setActiveTool("campaign");
  }

  async function continueCampaignManually() {
    if (!campaignHandoffId || !campaignHandoff.isSuccess || campaignHandoff.save.isPending) return;
    setToolError(null);
    try {
      await campaignHandoff.save.mutateAsync(agentCampaignHandoffPayload(campaignDraft, campaignMediaIds));
      await navigate({ to: "/campaigns", search: { draft: campaignHandoffId } });
    } catch {
      setToolError("Your campaign draft could not be saved. Try again to continue in Campaign Manager.");
    }
  }

  function startPostBuilder(prompt?: string, mediaAssetIds = agentPickedMedia, idea = "", inputMode: AgentMessage["inputMode"] = "text") {
    if (prompt) addUserMessage(prompt, inputMode);
    setDraft("");
    setToolError(null);
    setPostSaved(null);
    setPostStep(0);
    setPostDraft({
      idea,
      platforms: ["instagram"],
      placement: "feed",
      caption: "",
      variants: [],
      mediaAssetIds,
      timing: "later",
      scheduledAt: "",
    });
    setActiveTool("post");
  }

  function openStudioLauncher(prompt?: string, inputMode: AgentMessage["inputMode"] = "text") {
    if (prompt) addUserMessage(prompt, inputMode);
    setDraft("");
    setToolError(null);
    setActiveTool("studio");
  }

  async function generatePostCaption(placement = postDraft.placement) {
    if (!workspaceId || !postDraft.idea.trim() || toolBusy) return;
    setToolBusy(true);
    setToolError(null);
    try {
      const result = await assist({
        data: {
          mode: "caption_suite",
          input: `Format: ${placement}\nPost brief: ${postDraft.idea}`,
          workspaceId,
          platforms: postDraft.platforms,
          mediaAssetIds: postDraft.mediaAssetIds,
          conversation: messages
            .slice(-6)
            .map((message) => ({ ...message, content: message.content.slice(0, 2000) })),
          context: JSON.stringify({
            workspace: activeWorkspace?.name ?? "WaveOS",
            surface: "My Agent Post Builder",
            localDate: localDateKey(),
          }),
        },
      });
      setPostDraft((current) => ({
        ...current,
        caption: result.primaryCaption ?? result.suggestion,
        variants: result.variants
          .filter((variant) => postDraft.platforms.includes(variant.platform as AgentPostPlatform))
          .map((variant) => ({
            platform: variant.platform as AgentPostPlatform,
            caption: variant.caption,
          })),
      }));
      setPostStep(3);
    } catch (caught) {
      setToolError(caught instanceof Error ? caught.message : "Caption could not be generated.");
    } finally {
      setToolBusy(false);
    }
  }

  async function finishPostDraft() {
    if (!workspaceId || !postDraft.idea.trim() || !postDraft.caption.trim() || toolBusy) return;
    setToolBusy(true);
    setToolError(null);
    try {
      const result = await saveAgentPost({
        data: {
          workspaceId,
          localDate: localDateKey(),
          idea: postDraft.idea,
          caption: postDraft.caption,
          platforms: postDraft.platforms,
          placement: postDraft.placement,
          mediaAssetIds: postDraft.mediaAssetIds,
          timing: postDraft.timing,
          scheduledAt:
            postDraft.timing === "schedule" && postDraft.scheduledAt
              ? zonedDateTimeToIso(postDraft.scheduledAt, workspaceTimeZone)
              : null,
          variants: postDraft.variants,
        },
      });
      setPostSaved({ id: result.id, title: result.title, variantsSaved: result.variantsSaved });
      setPostStep(5);
    } catch (caught) {
      setToolError(caught instanceof Error ? caught.message : "Post draft could not be saved.");
    } finally {
      setToolBusy(false);
    }
  }

  async function addDroppedPostMedia(files: FileList | File[]) {
    if (!workspaceId || uploadAgentMedia.isPending) return;
    setToolError(null);
    try {
      const ids: string[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) continue;
        const asset = await uploadAgentMedia.mutateAsync({
          file,
          folderId: null,
          tags: ["my-agent"],
          temporary: true,
        });
        ids.push(asset.id);
      }
      if (!ids.length) throw new Error("Drop a photo or video file to continue.");
      const combined = Array.from(new Set([...agentPickedMedia, ...ids]));
      setAgentPickedMedia(combined);
      if (activeTool !== "post") {
        startPostBuilder("Create a post from this media", combined);
      } else {
        setPostDraft((current) => ({
          ...current,
          mediaAssetIds: Array.from(new Set([...current.mediaAssetIds, ...ids])),
        }));
      }
    } catch (caught) {
      setToolError(caught instanceof Error ? caught.message : "Media could not be added.");
    }
  }

  function openAgentTool(
    tool: "trends" | "competitive" | "seo" | "media" | "publish" | "operations",
    prompt?: string,
    inputMode: AgentMessage["inputMode"] = "text",
  ) {
    if (prompt) addUserMessage(prompt, inputMode);
    setDraft("");
    setToolError(null);
    setActiveTool(tool);
  }

  async function runTrendDiscovery() {
    if (!workspaceId || toolBusy) return;
    setToolBusy(true);
    setToolError(null);
    setTrendResults([]);
    try {
      const result = await findTrends({
        data: {
          workspaceId,
          type: trendType,
          query: trendQuery,
          filters: {
            platform: "All videos",
            style: "",
            language: "English",
            market: "",
            niche: "",
            businessType: "",
            audience: "",
            days: 7,
            kind: "",
          },
        },
      });
      setTrendResults((result.trends ?? []).slice(0, 6) as AgentTrend[]);
      if (!(result.trends ?? []).length) {
        setToolError(result.message ?? "No strong trend matches were found.");
      }
    } catch (caught) {
      setToolError(
        caught instanceof Error ? caught.message : "Trend research could not be completed.",
      );
    } finally {
      setToolBusy(false);
    }
  }

  function startPostFromIdea(idea: string) {
    setPostSaved(null);
    setPostDraft({
      idea: idea.slice(0, 500),
      platforms: ["instagram"],
      placement: "feed",
      caption: "",
      variants: [],
      mediaAssetIds: agentPickedMedia,
      timing: "later",
      scheduledAt: "",
    });
    setPostStep(1);
    setToolError(null);
    setActiveTool("post");
  }

  async function runCompetitiveResearch() {
    if (!workspaceId || !competitiveUrl.trim() || toolBusy) return;
    setToolBusy(true);
    setToolError(null);
    setCompetitiveReport(null);
    try {
      const result = await researchBusiness({
        data: { workspaceId, url: competitiveUrl.trim() },
      });
      setCompetitiveReport(result.report as AgentCompetitiveReport);
    } catch (caught) {
      setToolError(
        caught instanceof Error ? caught.message : "Competitive research could not be completed.",
      );
    } finally {
      setToolBusy(false);
    }
  }

  async function runSeoResearch() {
    if (!workspaceId || !seoWebsite.trim() || toolBusy) return;
    setToolBusy(true);
    setToolError(null);
    setSeoReport(null);
    try {
      const result = await runSeoAudit({
        data: { workspaceId, website: seoWebsite.trim() },
      });
      setSeoReport(result as AgentSeoReport);
    } catch (caught) {
      setToolError(caught instanceof Error ? caught.message : "SEO review could not be completed.");
    } finally {
      setToolBusy(false);
    }
  }

  async function openPerformanceSnapshot(prompt?: string) {
    if (!workspaceId || toolBusy) return;
    const requestMessage = prompt ? addUserMessage(prompt) : messages.at(-1);
    setPerformanceAnchorMessageId(requestMessage?.id ?? null);
    setDraft("");
    setToolError(null);
    setActiveTool("performance");
    setPerformanceFocus(null);
    setPerformanceExpanded(true);
    setToolBusy(true);
    try {
      const result = await getPerformance({
        data: { workspaceId, localDate: localDateKey() },
      });
      setPerformance(result as AgentPerformanceSnapshot);
    } catch (caught) {
      setToolError(caught instanceof Error ? caught.message : "Performance could not be loaded.");
    } finally {
      setToolBusy(false);
    }
  }

  async function openCampaignReview(prompt: string, speakReply = false) {
    if (!workspaceId || busy || toolBusy) return;
    const prior = messages.slice(-8).map(({ role, content }) => ({ role, content }));
    addUserMessage(prompt);
    setDraft("");
    setError(null);
    setToolError(null);
    setCampaignReview(null);
    setActiveTool("campaign_review");
    setBusy(true);
    try {
      const review = (await reviewCampaign({
        data: { workspaceId, localDate: localDateKey(), request: prompt },
      })) as AgentCampaignReview;
      setCampaignReview(review);
      if (!review.campaign) {
        setMessages((current) =>
          [
            ...current,
            newAgentMessage(
              "assistant",
              "I checked this workspace and there is no saved campaign to review yet. I did not create a new one.",
            ),
          ].slice(-MAX_VISIBLE_MESSAGES),
        );
        return;
      }
      const { id: _campaignId, ...reviewedCampaign } = review.campaign;
      const result = await assist({
        data: {
          mode: "advisor",
          input: prompt,
          workspaceId,
          conversation: prior,
          context: JSON.stringify({
            workspace: activeWorkspace?.name ?? "WaveOS",
            surface: "My Agent",
            intent: "review_existing_campaign",
            localDate: localDateKey(),
            reviewedCampaign,
            verifiedFindings: review.findings,
          }),
        },
      });
      setMessages((current) =>
        [...current, newAgentMessage("assistant", result.suggestion)].slice(-MAX_VISIBLE_MESSAGES),
      );
      if (speakReply && voiceReplies && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(result.suggestion));
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Campaign review could not be completed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function finishCampaign() {
    if (!workspaceId || toolBusy || !campaignDraft.name.trim() || !campaignDraft.platforms.length)
      return;
    setToolBusy(true);
    setToolError(null);
    try {
      const result = await saveAgentCampaign({
        data: {
          workspaceId,
          localDate: localDateKey(),
          name: campaignDraft.name,
          goal: campaignDraft.goal,
          durationDays: campaignDraft.durationDays,
          maxPosts: campaignDraft.maxPosts,
          platforms: campaignDraft.platforms as Array<
            "instagram" | "facebook" | "linkedin" | "tiktok" | "youtube" | "x"
          >,
          mediaAssetIds: campaignMediaIds,
          mediaFolderId: campaignMediaFolderId,
        },
      });
      setCampaignSaved({
        id: result.id,
        name: result.name,
        plannedItems: result.plannedItems,
        startDate: result.startDate,
        endDate: result.endDate,
      });
      setCampaignStep(6);
    } catch (caught) {
      setToolError(caught instanceof Error ? caught.message : "Campaign could not be saved.");
    } finally {
      setToolBusy(false);
    }
  }

  function applyCampaignConversationInput(input: string, inputMode: AgentMessage["inputMode"]) {
    const normalized = input.toLowerCase();
    let handled = false;
    let nextStep = campaignStep;
    const nextDraft = { ...campaignDraft };

    const nameMatch = input.match(
      /(?:call|name)(?:\s+the campaign)?\s+(?:it\s+)?["“]?(.+?)["”]?$/i,
    );
    if (nameMatch?.[1]?.trim()) {
      nextDraft.name = nameMatch[1].trim().slice(0, 120);
      handled = true;
      if (campaignStep <= 0) nextStep = 1;
    } else if (campaignStep === 0 && !campaignDraft.name.trim()) {
      nextDraft.name = input.slice(0, 120);
      handled = true;
      nextStep = 1;
    }

    const goalMap: Array<[RegExp, AgentCampaignDraft["goal"]]> = [
      [/\bawareness\b/i, "awareness"],
      [/\bengagement\b/i, "engagement"],
      [/\bleads?\b/i, "leads"],
      [/\blaunch\b/i, "launch"],
      [/\bretention\b/i, "retention"],
    ];
    const goalMatch = goalMap.find(([pattern]) => pattern.test(input));
    if (goalMatch) {
      nextDraft.goal = goalMatch[1];
      handled = true;
      if (campaignStep <= 1) nextStep = 2;
    }

    const postMatch = normalized.match(/\b(\d{1,2})\s*(?:post|posts)\b/);
    if (postMatch) {
      const count = Math.max(1, Math.min(60, Number(postMatch[1])));
      nextDraft.maxPosts = count;
      handled = true;
      if (campaignStep <= 2) nextStep = 3;
    } else if (campaignStep === 2) {
      const countOnly = normalized.match(/^\D*(\d{1,2})\D*$/);
      if (countOnly) {
        nextDraft.maxPosts = Math.max(1, Math.min(60, Number(countOnly[1])));
        handled = true;
        nextStep = 3;
      }
    }

    const durationMatch = normalized.match(/\b(\d{1,3})\s*(day|days|week|weeks|month|months)\b/);
    if (durationMatch) {
      const amount = Number(durationMatch[1]);
      const unit = durationMatch[2];
      const days = unit.startsWith("week")
        ? amount * 7
        : unit.startsWith("month")
          ? amount * 30
          : amount;
      nextDraft.durationDays = Math.max(1, Math.min(180, days));
      handled = true;
      if (campaignStep <= 3) nextStep = 4;
    } else if (campaignStep === 3) {
      const daysOnly = normalized.match(/^\D*(\d{1,3})\D*$/);
      if (daysOnly) {
        nextDraft.durationDays = Math.max(1, Math.min(180, Number(daysOnly[1])));
        handled = true;
        nextStep = 4;
      }
    }

    const platformAliases: Array<[string, string[]]> = [
      ["instagram", ["instagram", "ig"]],
      ["facebook", ["facebook", "fb"]],
      ["tiktok", ["tiktok", "tik tok"]],
      ["linkedin", ["linkedin", "linked in"]],
      ["youtube", ["youtube", "you tube"]],
      ["x", [" x ", "twitter"]],
    ];
    const padded = ` ${normalized} `;
    const mentionedPlatforms = platformAliases
      .filter(([, aliases]) => aliases.some((alias) => padded.includes(` ${alias} `)))
      .map(([platform]) => platform);
    if (mentionedPlatforms.length) {
      const replacePlatforms = /\b(?:only|just|instead|switch|change)\b/.test(normalized);
      nextDraft.platforms = replacePlatforms
        ? mentionedPlatforms
        : [...new Set([...nextDraft.platforms, ...mentionedPlatforms])];
      handled = true;
      if (campaignStep <= 4) nextStep = 4;
    }

    if (!handled) return false;

    // Confirm the actual updated fields so the user can verify the plan without
    // having to understand the campaign builder's internal steps.
    const updates: string[] = [];
    if (nextDraft.name !== campaignDraft.name) updates.push(`name: ${nextDraft.name}`);
    if (nextDraft.goal !== campaignDraft.goal) updates.push(`goal: ${nextDraft.goal}`);
    if (nextDraft.maxPosts !== campaignDraft.maxPosts) updates.push(`${nextDraft.maxPosts} posts`);
    if (nextDraft.durationDays !== campaignDraft.durationDays)
      updates.push(`${nextDraft.durationDays} days`);
    if (nextDraft.platforms.join(",") !== campaignDraft.platforms.join(","))
      updates.push(`platforms: ${nextDraft.platforms.join(", ")}`);
    setMessages((current) =>
      [
        ...current,
        newAgentMessage("user", input, inputMode),
        newAgentMessage(
          "assistant",
          updates.length
            ? `Updated your campaign: ${updates.join(" · ")}. Your existing media selections are unchanged. Review the plan before saving.`
            : "Got it. I've kept the current campaign settings. You can adjust the details before saving.",
          inputMode,
        ),
      ].slice(-MAX_VISIBLE_MESSAGES),
    );
    setCampaignDraft(nextDraft);
    setCampaignStep(nextStep);
    setDraft("");
    setToolError(null);
    return true;
  }

  async function sendMessage(raw: string, speakReply = false) {
    const input = raw.trim();
    if (!input || !workspaceId || loadedStorageKey !== storageKey || busy || toolBusy) return;
    const inputMode = speakReply ? "voice" : "text";

    if (activeTool === "campaign" && applyCampaignConversationInput(input, inputMode)) {
      return;
    }
    if (activeTool === "post" && postStep === 0 && !postDraft.idea.trim()) {
      addUserMessage(input, speakReply ? "voice" : "text");
      setPostDraft((current) => ({ ...current, idea: input.slice(0, 500) }));
      setPostStep(1);
      setDraft("");
      return;
    }

    const normalized = input.toLowerCase();
    // A follow-up narrows the current report without reopening or losing it.
    const metricFocus = normalized.match(
      /\b(?:just|only|specifically|focus on|show(?: me)?)\s+(?:my\s+)?(views?|impressions?|reach|clicks?|leads?|followers?|messages?|saves?|shares?)\b/,
    );
    if (activeTool === "performance" && metricFocus && performance) {
      const metric = metricFocus[1].replace(/s$/, "");
      setPerformanceFocus(
        metric === "view"
          ? "views"
          : metric === "click"
            ? "clicks"
            : metric === "lead"
              ? "leads"
              : metric === "impression"
                ? "impressions"
                : metric === "follower"
                  ? "followers"
                  : metric === "message"
                    ? "messages"
                    : metric === "save"
                      ? "saves"
                      : metric === "share"
                        ? "shares"
                        : metric,
      );
      setPerformanceExpanded(true);
      const focusLabel = metricFocus[1].replace(/s$/, "");
      setMessages((current) =>
        [
          ...current,
          newAgentMessage("user", input, speakReply ? "voice" : "text"),
          newAgentMessage(
            "assistant",
            `Absolutely—I narrowed the snapshot to ${focusLabel}. Ask me what changed, why it matters, or what to try next.`,
          ),
        ].slice(-MAX_VISIBLE_MESSAGES),
      );
      setDraft("");
      return;
    }
    if (activeTool === "performance" && performance) {
      setPerformanceExpanded(false);
    }
    const requestedCampaignIntent = campaignIntent(input);
    if (requestedCampaignIntent === "review_existing") {
      void openCampaignReview(input, speakReply);
      return;
    }
    if (requestedCampaignIntent === "create_new") {
      startCampaignBuilder(input, inputMode);
      return;
    }
    if (
      !/\b(how|why|improve|increase|fix|better|strategy|recommend|should)\b/.test(normalized) &&
      /(performance|analytics|growth|results|how (am|are) .*doing|how .*performing)/.test(
        normalized,
      )
    ) {
      void openPerformanceSnapshot(input);
      return;
    }
    // Only an explicit request to begin a *new* post opens the builder.
    // Refinements such as "make the captions shorter", "rewrite that reel",
    // or "let's draft shorter captions" belong in the ongoing conversation.
    const explicitNewPostRequest =
      /\b(?:create|make|start|build|draft|write)\s+(?:(?:me|us)\s+)?(?:(?:a|an|another|new|some|one|two|three)\s+)?(?:social\s+media\s+)?(?:post|video|reel|story|caption)(?:s)?\b/.test(
        normalized,
      ) || /\b(?:new|another)\s+(?:post|video|reel|story|caption)\b/.test(normalized);
    const isRevision =
      /\b(?:shorter|longer|short|brief|concise|rewrite|revise|adjust|change|edit|improve|tweak|less|more|instead|those|these|them|that|existing|already)\b/.test(
        normalized,
      ) || /\b(?:let'?s|we should|can you)\s+(?:make|keep|have)\b/.test(normalized);
    if (explicitNewPostRequest && !isRevision) {
      startPostBuilder(input, agentPickedMedia, input.slice(0, 500), inputMode);
      return;
    }
    if (
      /(creative studio|graphic|design|photo editor|edit photo|video maker|edit video)/.test(
        normalized,
      )
    ) {
      openStudioLauncher(input, inputMode);
      return;
    }
    if (/(trend|trending|viral|what.*hot|hot right now)/.test(normalized)) {
      openAgentTool("trends", input, inputMode);
      return;
    }
    if (/(competitor|competitive|compare.*business|research.*business)/.test(normalized)) {
      openAgentTool("competitive", input, inputMode);
      return;
    }
    if (/(seo|google growth|search growth|website audit)/.test(normalized)) {
      openAgentTool("seo", input, inputMode);
      return;
    }
    if (
      /(media|library|files|footage|photos|videos)/.test(normalized) &&
      /(find|pick|choose|open|select|browse)/.test(normalized)
    ) {
      openAgentTool("media", input, inputMode);
      return;
    }
    if (/(schedule|publish|posting calendar|review.*post|scheduled posts)/.test(normalized)) {
      openAgentTool("publish", input, inputMode);
      return;
    }
    if (
      /(client|invoice|contract|delivery|signwell|project)/.test(normalized) &&
      /(create|make|add|manage|open|send|review|new)/.test(normalized)
    ) {
      openAgentTool("operations", input, inputMode);
      return;
    }

    const prior = messages
      .slice(-8)
      .map(({ role, content }) => ({ role, content: content.slice(0, 2000) }));
    setMessages((current) =>
      [...current, newAgentMessage("user", input, speakReply ? "voice" : "text")].slice(
        -MAX_VISIBLE_MESSAGES,
      ),
    );
    setDraft("");
    setBusy(true);
    setError(null);
    try {
      const result = await assist({
        data: {
          mode: "advisor",
          input,
          workspaceId,
          profileId: userId,
          conversation: prior,
          context: JSON.stringify({
            workspace: activeWorkspace?.name ?? "WaveOS",
            surface: "My Agent",
            inputMode: speakReply ? "voice" : "text",
            localDate: localDateKey(),
          }),
        },
      });
      setMessages((current) =>
        [
          ...current,
          newAgentMessage("assistant", result.suggestion, speakReply ? "voice" : "text"),
        ].slice(-MAX_VISIBLE_MESSAGES),
      );
      if (speakReply && voiceReplies && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(result.suggestion));
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "My Agent is unavailable right now.");
    } finally {
      setBusy(false);
    }
  }

  function startVoice() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const speechWindow = window as typeof window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setError(
        "Voice input is not supported in this browser. You can keep using this same conversation by typing.",
      );
      return;
    }
    const recognition = new Recognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = navigator.language || "en-US";
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (transcript) void sendMessage(transcript, true);
    };
    recognition.onerror = () => {
      setError(
        "I couldn't hear that clearly. Try the microphone again or type your message below.",
      );
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setError(null);
    setListening(true);
    recognition.start();
  }

  function PerformanceSnapshotPanel() {
    return (
      <section className="mr-auto w-full max-w-xl rounded-2xl border border-cyan-300/20 bg-cyan-300/[.05] p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-cyan-100">
            <BarChart3 className="h-4 w-4" /> Performance Snapshot
          </div>
          <button
            type="button"
            className="text-[11px] font-semibold text-cyan-200/75 hover:text-cyan-100"
            onClick={() => setPerformanceExpanded(false)}
          >
            Collapse
          </button>
        </div>
        {toolBusy ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading connected analytics…
          </div>
        ) : performance?.metrics.length ? (
          <>
            <p className="mt-1 text-[11px] text-slate-400">
              {performance.rangeStart} to {performance.rangeEnd} · as of {performance.asOf}
            </p>
            <p className="mt-1 flex items-center gap-1 text-[10px] text-cyan-200/70">
              <Cloud className="h-3 w-3" /> Combined connected sources
              {performance.capturedAt
                ? ` · synced ${new Date(performance.capturedAt).toLocaleString()}`
                : ""}
            </p>
            {performanceFocus && (
              <button
                type="button"
                className="mt-2 text-xs text-cyan-200 underline"
                onClick={() => setPerformanceFocus(null)}
              >
                Show all available metrics
              </button>
            )}
            {performanceFocus &&
              !performance.metrics.some((metric) => metric.key === performanceFocus) && (
                <p className="mt-2 text-sm text-slate-400">
                  This metric is not available in the current connected snapshot. No estimate is
                  being substituted.
                </p>
              )}
            <div className="mt-3 grid grid-cols-2 gap-2">
              {performance.metrics
                .filter((metric) => !performanceFocus || metric.key === performanceFocus)
                .map((metric) => (
                  <div
                    key={metric.key}
                    className="rounded-xl border border-cyan-200/10 bg-black/10 p-3"
                  >
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">
                      {metric.label}
                    </p>
                    <p className="mt-1 text-xl font-semibold">
                      {Intl.NumberFormat().format(metric.value)}
                    </p>
                    <p className="mt-1 truncate text-[9px] capitalize text-cyan-200/60">
                      {metric.coverage} coverage · {metric.sourceReference}
                    </p>
                    <p
                      className={cn(
                        "mt-1 text-[11px]",
                        metric.changePercent === null
                          ? "text-slate-500"
                          : metric.changePercent >= 0
                            ? "text-slate-300"
                            : "text-rose-300",
                      )}
                    >
                      {metric.changePercent === null
                        ? "No equal prior period"
                        : `${metric.changePercent >= 0 ? "+" : ""}${metric.changePercent.toFixed(1)}% vs prior period (${Intl.NumberFormat().format(metric.previousValue ?? 0)} → ${Intl.NumberFormat().format(metric.value)})`}
                    </p>
                  </div>
                ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {canOpenAnalytics && (
                <Button variant="outline" onClick={() => void navigate({ to: "/analytics" })}>
                  Open Analytics
                </Button>
              )}
              <Button onClick={() => startCampaignBuilder()}>Build a campaign</Button>
            </div>
          </>
        ) : (
          <p className="mt-4 text-sm text-slate-400">
            {performance?.message ?? toolError ?? "No performance data is available yet."}
          </p>
        )}
      </section>
    );
  }

  const latestAnswer = [...messages]
    .reverse()
    .find((message) => message.role === "assistant")?.content;

  return (
    <div className="ocean-page mx-auto mb-24 flex h-[calc(100dvh-13rem)] min-h-[34rem] max-w-5xl flex-col overflow-hidden rounded-3xl border border-cyan-300/15 bg-[linear-gradient(145deg,rgba(4,24,45,.98),rgba(15,20,52,.96))] text-slate-50 shadow-2xl lg:mb-0 lg:h-auto lg:min-h-[calc(100vh-10rem)]">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-300/15 px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-cyan-200/20 bg-gradient-to-br from-cyan-300/25 to-violet-400/25 text-cyan-100">
            <WandSparkles className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold">My Agent</h1>
              <span className="rounded-full border border-violet-300/20 bg-violet-300/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[.16em] text-violet-200">
                Premium
              </span>
            </div>
            <p className="truncate text-xs text-slate-400">
              {profileName} · {activeWorkspace?.name ?? "WaveOS"} · Text and voice
            </p>
            <p
              className={cn(
                "mt-1 flex items-center gap-1 text-[10px]",
                historyState === "synced" ? "text-emerald-300/80" : "text-slate-500",
              )}
            >
              {historyState === "synced" ? (
                <Cloud className="h-3 w-3" />
              ) : historyState === "local" ? (
                <CloudOff className="h-3 w-3" />
              ) : (
                <Loader2 className="h-3 w-3 animate-spin" />
              )}
              {historyState === "synced"
                ? "Synced across devices"
                : historyState === "local"
                  ? "Saved on this device"
                  : "Loading conversation"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (voiceReplies) window.speechSynthesis?.cancel();
              setVoiceReplies(!voiceReplies);
            }}
            aria-pressed={voiceReplies}
            title="Speak answers after voice questions"
          >
            {voiceReplies ? <Volume2 /> : <VolumeX />}
            <span className="hidden sm:inline">Voice replies</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy || listening || historyState === "loading"}
            onClick={() => {
              setMessages([]);
              setThreadId(crypto.randomUUID());
              setError(null);
              setActiveTool(null);
              setPerformance(null);
              setPerformanceAnchorMessageId(null);
              setPerformanceExpanded(true);
              setCampaignReview(null);
              setToolError(null);
              setCampaignSaved(null);
              setCampaignMediaFolderId(null);
              setCampaignMediaIds([]);
              setPostSaved(null);
              setPostStep(0);
              setTrendResults([]);
              setCompetitiveReport(null);
              setSeoReport(null);
              setAgentPickedMedia([]);
              setShowAgentMediaPicker(false);
              if (storageKey) sessionStorage.removeItem(storageKey);
            }}
          >
            <Plus /> New
          </Button>
        </div>
      </header>

      {workspaceId && <AgentProfileSettings userId={userId} workspaceId={workspaceId} />}
      <main className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite">
        {messages.length === 0 ? (
          <div className="mx-auto flex min-h-[22rem] max-w-2xl flex-col items-center justify-center text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-cyan-300/10 text-cyan-200">
              <MessageSquareText className="h-7 w-7" />
            </span>
            <h2 className="mt-5 text-2xl font-semibold">What are we working on?</h2>
            <p className="mt-2 max-w-lg text-sm leading-6 text-slate-400">
              Ask for a decision, content idea, performance recommendation, campaign plan, or next
              step. Speak or type—both continue this same conversation.
            </p>
            <div className="mt-5 grid w-full max-w-lg grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => startCampaignBuilder("Let's create a new campaign")}
                className="flex min-h-20 items-center gap-3 rounded-2xl border border-cyan-200/15 bg-cyan-200/[.06] p-3 text-left hover:bg-cyan-200/10"
              >
                <Megaphone className="h-5 w-5 shrink-0 text-cyan-200" />
                <span>
                  <span className="block text-sm font-semibold">Create campaign</span>
                  <span className="text-[11px] text-slate-400">Build it step by step</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => void openPerformanceSnapshot("Show me my performance")}
                className="flex min-h-20 items-center gap-3 rounded-2xl border border-cyan-200/15 bg-cyan-200/[.06] p-3 text-left hover:bg-cyan-200/10"
              >
                <BarChart3 className="h-5 w-5 shrink-0 text-cyan-200" />
                <span>
                  <span className="block text-sm font-semibold">Performance</span>
                  <span className="text-[11px] text-slate-400">See a live snapshot</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => startPostBuilder("Let's create a new post")}
                className="rounded-2xl border border-cyan-200/15 bg-cyan-200/[.04] px-3 py-3 text-xs font-semibold text-cyan-50 hover:bg-cyan-200/10"
              >
                Create a post
              </button>
              <button
                type="button"
                onClick={() => openStudioLauncher("Open Creative Studio")}
                className="rounded-2xl border border-cyan-200/15 bg-cyan-200/[.04] px-3 py-3 text-xs font-semibold text-cyan-50 hover:bg-cyan-200/10"
              >
                Open Creative Studio
              </button>
              <button
                type="button"
                onClick={() => openAgentTool("operations", "Help me manage workspace operations")}
                className="col-span-2 rounded-2xl border border-cyan-200/15 bg-cyan-200/[.04] px-3 py-3 text-xs font-semibold text-cyan-50 hover:bg-cyan-200/10"
              >
                Manage clients, deliveries & approvals
              </button>
            </div>
          </div>
        ) : (
          <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-end gap-4">
            {messages.map((message) => (
              <div key={message.id} className="contents">
                <article
                  className={cn(
                    "max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-6",
                    message.role === "assistant"
                      ? "mr-auto border border-cyan-200/10 bg-cyan-200/[.06] text-slate-200"
                      : "ml-auto bg-violet-400/15 text-violet-50",
                  )}
                >
                  {message.role === "assistant" && (
                    <span className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[.15em] text-cyan-200/70">
                      <Sparkles className="h-3 w-3" /> My Agent
                    </span>
                  )}
                  <AgentMessageContent content={message.content} />
                  {message.inputMode === "voice" && (
                    <span className="mt-1 block text-[9px] uppercase tracking-wide text-slate-500">
                      Voice turn
                    </span>
                  )}
                </article>
                {activeTool === "performance" &&
                  performanceAnchorMessageId === message.id &&
                  (performanceExpanded ? (
                    <PerformanceSnapshotPanel />
                  ) : (
                    <button
                      type="button"
                      className="mr-auto flex w-full max-w-xl items-center justify-between rounded-2xl border border-cyan-300/15 bg-cyan-300/[.04] px-4 py-3 text-left text-sm text-cyan-100 hover:bg-cyan-300/[.08]"
                      onClick={() => setPerformanceExpanded(true)}
                    >
                      <span className="flex items-center gap-2 font-semibold">
                        <BarChart3 className="h-4 w-4" /> Performance snapshot
                      </span>
                      <span className="text-xs text-cyan-200/70">Show</span>
                    </button>
                  ))}
              </div>
            ))}
            {activeTool === "campaign_review" && campaignReview?.campaign && (
              <section className="mr-auto w-full max-w-xl rounded-2xl border border-cyan-300/20 bg-cyan-300/[.05] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-cyan-100">
                  <ListChecks className="h-4 w-4" /> Reviewed saved campaign
                </div>
                <p className="mt-3 font-semibold text-slate-100">{campaignReview.campaign.name}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {campaignReview.campaign.status} · {campaignReview.campaign.startDate} to{" "}
                  {campaignReview.campaign.endDate}
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-xl bg-black/15 p-2">
                    <strong className="block text-base text-cyan-100">
                      {campaignReview.campaign.plannedItems}
                    </strong>
                    Planned
                  </div>
                  <div className="rounded-xl bg-black/15 p-2">
                    <strong className="block text-base text-cyan-100">
                      {campaignReview.campaign.linkedPosts}
                    </strong>
                    Linked
                  </div>
                  <div className="rounded-xl bg-black/15 p-2">
                    <strong className="block text-base text-cyan-100">
                      {campaignReview.campaign.captionReady}
                    </strong>
                    Captions
                  </div>
                </div>
                <ul className="mt-3 space-y-1.5 text-xs leading-5 text-slate-300">
                  {campaignReview.findings.slice(0, 4).map((finding) => (
                    <li key={finding} className="flex gap-2">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300" />
                      <span>{finding}</span>
                    </li>
                  ))}
                </ul>
                <Button
                  className="mt-4 w-full"
                  disabled={!canOpenCampaigns}
                  onClick={() => {
                    sessionStorage.setItem(
                      `waveos.campaign.open.${workspaceId}`,
                      campaignReview.campaign!.id,
                    );
                    void navigate({ to: "/campaigns" });
                  }}
                >
                  Review fixes in this campaign <ArrowRight />
                </Button>
              </section>
            )}
            {activeTool === "campaign" && (
              <section className="mr-auto w-full max-w-xl rounded-2xl border border-violet-300/20 bg-violet-300/[.06] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-violet-100">
                  <Megaphone className="h-4 w-4" /> Campaign Builder
                </div>
                {campaignStep === 0 && (
                  <div className="mt-4 space-y-3">
                    <p className="text-sm text-slate-300">What should we call this campaign?</p>
                    <div className="flex gap-2">
                      <input
                        value={campaignDraft.name}
                        onChange={(event) =>
                          setCampaignDraft((current) => ({ ...current, name: event.target.value }))
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && campaignDraft.name.trim())
                            setCampaignStep(1);
                        }}
                        placeholder="Campaign name"
                        maxLength={120}
                        className="min-h-11 min-w-0 flex-1 rounded-xl border border-violet-200/20 bg-[#06182d] px-3 text-sm outline-none focus:border-violet-300/60"
                      />
                      <Button
                        size="sm"
                        disabled={!campaignDraft.name.trim()}
                        onClick={() => setCampaignStep(1)}
                      >
                        Continue <ArrowRight />
                      </Button>
                    </div>
                  </div>
                )}
                {campaignStep === 1 && (
                  <div className="mt-4">
                    <p className="text-sm text-slate-300">What is the main goal?</p>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {(["awareness", "engagement", "leads", "launch", "retention"] as const).map(
                        (goal) => (
                          <Button
                            key={goal}
                            variant={campaignDraft.goal === goal ? "secondary" : "outline"}
                            className="justify-start capitalize"
                            onClick={() => {
                              setCampaignDraft((current) => ({ ...current, goal }));
                              setCampaignStep(2);
                            }}
                          >
                            {goal}
                          </Button>
                        ),
                      )}
                    </div>
                  </div>
                )}
                {campaignStep === 2 && (
                  <div className="mt-4">
                    <p className="text-sm text-slate-300">How many posts should WaveOS plan?</p>
                    <div className="mt-3 grid grid-cols-4 gap-2">
                      {[4, 8, 12, 16].map((count) => (
                        <Button
                          key={count}
                          variant={campaignDraft.maxPosts === count ? "secondary" : "outline"}
                          onClick={() => {
                            setCampaignDraft((current) => ({ ...current, maxPosts: count }));
                            setCampaignStep(3);
                          }}
                        >
                          {count}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                {campaignStep === 3 && (
                  <div className="mt-4">
                    <p className="text-sm text-slate-300">How long should the campaign run?</p>
                    <div className="mt-3 grid grid-cols-4 gap-2">
                      {[14, 30, 45, 60].map((days) => (
                        <Button
                          key={days}
                          variant={campaignDraft.durationDays === days ? "secondary" : "outline"}
                          onClick={() => {
                            setCampaignDraft((current) => ({ ...current, durationDays: days }));
                            setCampaignStep(4);
                          }}
                        >
                          {days}d
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                {campaignStep === 4 && (
                  <div className="mt-4">
                    <p className="text-sm text-slate-300">Where should it run?</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {["instagram", "facebook", "tiktok", "linkedin", "youtube", "x"].map(
                        (platform) => {
                          const selected = campaignDraft.platforms.includes(platform);
                          return (
                            <Button
                              key={platform}
                              size="sm"
                              variant={selected ? "secondary" : "outline"}
                              className="capitalize"
                              onClick={() =>
                                setCampaignDraft((current) => ({
                                  ...current,
                                  platforms: selected
                                    ? current.platforms.filter((item) => item !== platform)
                                    : [...current.platforms, platform],
                                }))
                              }
                            >
                              {platform}
                            </Button>
                          );
                        },
                      )}
                    </div>
                    <Button
                      className="mt-4 w-full"
                      disabled={!campaignDraft.platforms.length}
                      onClick={() => setCampaignStep(5)}
                    >
                      Choose campaign content <ArrowRight />
                    </Button>
                  </div>
                )}
                {campaignStep === 5 && (
                  <div className="mt-4 space-y-3">
                    <div>
                      <p className="text-sm font-medium text-slate-200">
                        Choose the content for this campaign
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        Use an entire WaveOS folder or pick individual media from WaveOS, Google
                        Drive, Dropbox, Files, Camera Roll / Photos, or Frame.io.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(campaignFolders.data ?? []).map((folder) => (
                        <Button
                          key={folder.id}
                          size="sm"
                          variant={campaignMediaFolderId === folder.id ? "secondary" : "outline"}
                          onClick={() => {
                            setCampaignMediaFolderId(folder.id);
                            const ids = (campaignFolderAssets.data ?? []).map((asset) => asset.id);
                            if (campaignMediaFolderId === folder.id && ids.length) {
                              setCampaignMediaIds(ids.slice(0, campaignDraft.maxPosts));
                            }
                          }}
                        >
                          <FolderOpen className="h-4 w-4" /> {folder.name}
                        </Button>
                      ))}
                    </div>
                    {campaignMediaFolderId && (
                      <Button
                        variant="outline"
                        className="w-full"
                        disabled={
                          campaignFolderAssets.isLoading ||
                          !(campaignFolderAssets.data ?? []).length
                        }
                        onClick={() =>
                          setCampaignMediaIds(
                            (campaignFolderAssets.data ?? [])
                              .map((asset) => asset.id)
                              .slice(0, campaignDraft.maxPosts),
                          )
                        }
                      >
                        Use this entire folder
                      </Button>
                    )}
                    <Button
                      className="w-full"
                      variant="outline"
                      onClick={() => setShowAgentMediaPicker(true)}
                    >
                      <FolderOpen /> Pick individual media
                    </Button>
                    <div className="rounded-xl border border-violet-200/10 bg-black/10 p-3 text-xs text-slate-300">
                      <strong>{campaignDraft.name}</strong> · {campaignDraft.maxPosts} posts ·{" "}
                      {campaignDraft.durationDays} days · {campaignDraft.goal}
                      <div className="mt-1 text-violet-200">
                        {campaignMediaIds.length} content item
                        {campaignMediaIds.length === 1 ? "" : "s"} selected
                      </div>
                    </div>
                    <Button
                      className="w-full"
                      disabled={!canOpenCampaigns || !campaignMediaIds.length || toolBusy}
                      onClick={() => void finishCampaign()}
                    >
                      {toolBusy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Create
                      campaign with content
                    </Button>
                  </div>
                )}
                {campaignStep === 6 && campaignSaved && (
                  <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-emerald-300/20 bg-emerald-300/10 p-3">
                      <div className="flex items-center gap-2 font-semibold text-emerald-100">
                        <CheckCircle2 className="h-4 w-4" /> Campaign created
                      </div>
                      <p className="mt-1 text-xs text-slate-300">
                        {campaignSaved.name} · {campaignSaved.plannedItems} planned slots ·{" "}
                        {campaignMediaIds.length} linked content item
                        {campaignMediaIds.length === 1 ? "" : "s"} · {campaignSaved.startDate} to{" "}
                        {campaignSaved.endDate}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button variant="outline" onClick={() => void navigate({ to: "/campaigns" })}>
                        Open Campaign Manager
                      </Button>
                      <Button variant="outline" onClick={() => startCampaignBuilder()}>
                        Build another
                      </Button>
                    </div>
                  </div>
                )}
                {campaignStep < 6 && campaignDraft.name.trim() && canOpenCampaigns && (
                  <Button
                    variant="outline"
                    className="mt-4 min-h-11"
                    disabled={campaignHandoff.isPending || campaignHandoff.save.isPending || toolBusy}
                    onClick={() => {
                      if (campaignHandoff.isError) {
                        setToolError("Draft storage could not be reached. Retry once it is available.");
                        void campaignHandoff.refetch();
                        return;
                      }
                      void continueCampaignManually();
                    }}
                  >
                    {campaignHandoff.save.isPending ? "Saving campaign draft…" : "Continue in Campaign Manager"}
                  </Button>
                )}
                {toolError && <p className="mt-3 text-xs text-amber-200">{toolError}</p>}
              </section>
            )}
            {activeTool === "post" && (
              <section className="mr-auto w-full max-w-xl rounded-2xl border border-fuchsia-300/20 bg-fuchsia-300/[.05] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-fuchsia-100">
                  <FileText className="h-4 w-4" /> Create Post
                </div>
                {postStep === 0 && (
                  <div
                    className="mt-4 space-y-3"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      void addDroppedPostMedia(event.dataTransfer.files);
                    }}
                  >
                    <p className="text-sm text-slate-300">
                      Drop a photo or video, then tell me what you want to create.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowAgentMediaPicker(true)}
                      className="flex min-h-20 w-full items-center justify-center gap-3 rounded-2xl border border-dashed border-fuchsia-200/30 bg-fuchsia-200/[.04] px-4 text-sm text-fuchsia-100 hover:bg-fuchsia-200/[.08]"
                    >
                      {uploadAgentMedia.isPending ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : postDraft.mediaAssetIds.length ? (
                        <CheckCircle2 className="h-5 w-5" />
                      ) : (
                        <ImageIcon className="h-5 w-5" />
                      )}
                      {postDraft.mediaAssetIds.length
                        ? `${postDraft.mediaAssetIds.length} media item${postDraft.mediaAssetIds.length === 1 ? "" : "s"} selected`
                        : "Drop media here or choose from your library"}
                    </button>
                    <div className="flex gap-2">
                      <input
                        value={postDraft.idea}
                        onChange={(event) =>
                          setPostDraft((current) => ({ ...current, idea: event.target.value }))
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && postDraft.idea.trim()) setPostStep(1);
                        }}
                        placeholder="Example: Announce our new service with a friendly caption"
                        maxLength={500}
                        className="min-h-11 min-w-0 flex-1 rounded-xl border border-fuchsia-200/20 bg-[#06182d] px-3 text-sm outline-none focus:border-fuchsia-300/60"
                      />
                      <Button
                        size="sm"
                        disabled={!postDraft.idea.trim()}
                        onClick={() => setPostStep(1)}
                      >
                        Continue <ArrowRight />
                      </Button>
                    </div>
                  </div>
                )}
                {postStep === 1 && (
                  <div className="mt-4">
                    <p className="text-sm text-slate-300">Which platforms should this use?</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(
                        ["instagram", "facebook", "tiktok", "linkedin", "youtube", "x"] as const
                      ).map((platform) => (
                        <Button
                          key={platform}
                          size="sm"
                          aria-pressed={postDraft.platforms.includes(platform)}
                          variant={postDraft.platforms.includes(platform) ? "secondary" : "outline"}
                          className="capitalize"
                          onClick={() => {
                            setPostDraft((current) => ({
                              ...current,
                              platforms: current.platforms.includes(platform)
                                ? current.platforms.filter((item) => item !== platform)
                                : [...current.platforms, platform],
                            }));
                          }}
                        >
                          {platform}
                        </Button>
                      ))}
                    </div>
                    <Button
                      className="mt-3 w-full"
                      disabled={!postDraft.platforms.length}
                      onClick={() => setPostStep(2)}
                    >
                      Continue with {postDraft.platforms.length} platform
                      {postDraft.platforms.length === 1 ? "" : "s"} <ArrowRight />
                    </Button>
                  </div>
                )}
                {postStep === 2 && (
                  <div className="mt-4">
                    <p className="text-sm text-slate-300">What format are we creating?</p>
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      {(["feed", "story", "reel"] as const).map((placement) => (
                        <Button
                          key={placement}
                          disabled={toolBusy}
                          aria-pressed={postDraft.placement === placement}
                          variant={postDraft.placement === placement ? "secondary" : "outline"}
                          className="capitalize"
                          onClick={() => {
                            setPostDraft((current) => ({ ...current, placement }));
                            void generatePostCaption(placement);
                          }}
                        >
                          {placement}
                        </Button>
                      ))}
                    </div>
                    {toolBusy && (
                      <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">
                        <Loader2 className="h-4 w-4 animate-spin" /> Writing in your Brand Voice…
                      </div>
                    )}
                  </div>
                )}
                {postStep === 3 && (
                  <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-fuchsia-200/10 bg-black/10 p-3">
                      <p className="text-[10px] uppercase tracking-wide text-slate-400">
                        Caption preview
                      </p>
                      <textarea aria-label="Caption preview"
                        value={postDraft.caption}
                        onChange={(event) => {
                          const caption = event.currentTarget.value;
                          setPostDraft((current) => ({
                            ...current,
                            caption,
                            // Edited text takes precedence over every generated adaptation.
                            variants: [],
                          }));
                        }}
                        rows={6}
                        className="mt-2 w-full resize-y bg-transparent text-sm leading-6 text-slate-200 outline-none"
                      />
                      {postDraft.caption.trim() && postDraft.variants.length === 0 && (
                        <p className="mt-2 text-xs text-slate-400">
                          This caption will be used for all selected platforms.
                        </p>
                      )}
                      {postDraft.variants.length > 1 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {postDraft.variants.map((variant) => (
                            <span
                              key={variant.platform}
                              className="rounded-full border border-fuchsia-200/15 px-2 py-1 text-[10px] capitalize text-fuchsia-100"
                            >
                              {variant.platform} adaptation ready
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="outline"
                        disabled={toolBusy}
                        onClick={() => void generatePostCaption()}
                      >
                        <Sparkles /> Rewrite
                      </Button>
                      <Button
                        disabled={!postDraft.caption.trim() || toolBusy}
                        onClick={() => setPostStep(4)}
                      >
                        Continue <ArrowRight />
                      </Button>
                    </div>
                  </div>
                )}
                {postStep === 4 && (
                  <div className="mt-4 space-y-3">
                    <p className="text-sm text-slate-300">When should this post go out?</p>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ["now", "Post now"],
                          ["schedule", "Schedule"],
                          ["later", "Save for later"],
                        ] as const
                      ).map(([timing, label]) => (
                        <Button
                          key={timing}
                          size="sm"
                          variant={postDraft.timing === timing ? "secondary" : "outline"} aria-pressed={postDraft.timing === timing}
                          onClick={() => setPostDraft((current) => ({ ...current, timing }))}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                    {postDraft.timing === "schedule" && (
                      <label className="block text-xs text-slate-300">
                        Date and time · {workspaceTimeZone}
                        <input
                          type="datetime-local"
                          value={postDraft.scheduledAt}
                          onChange={(event) =>
                            setPostDraft((current) => ({
                              ...current,
                              scheduledAt: event.target.value,
                            }))
                          }
                          className="mt-2 min-h-11 w-full rounded-xl border border-fuchsia-200/20 bg-[#06182d] px-3 text-sm text-slate-100"
                        />
                      </label>
                    )}
                    <div className="rounded-xl border border-amber-200/15 bg-amber-200/[.05] p-3 text-xs leading-5 text-slate-300">
                      My Agent prepares the draft and timing. You will review the selected accounts
                      and press the final Post or Schedule button in Create Post.
                    </div>
                    <Button
                      className="w-full"
                      disabled={
                        !canOpenPostEditor || toolBusy || (postDraft.timing === "schedule" && !postDraft.scheduledAt)
                      }
                      onClick={() => void finishPostDraft()}
                    >
                      {toolBusy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
                      Prepare reviewable post
                    </Button>
                  </div>
                )}
                {postStep === 5 && postSaved && (
                  <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-emerald-300/20 bg-emerald-300/10 p-3">
                      <div className="flex items-center gap-2 font-semibold text-emerald-100">
                        <CheckCircle2 className="h-4 w-4" /> Post draft created
                      </div>
                      <p className="mt-1 text-xs text-slate-300">{postSaved.title}</p>
                      {!postSaved.variantsSaved && <p role="status" className="mt-2 text-xs text-amber-200">Platform details couldn’t be saved. Open the draft to review and save them.</p>}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="outline"
                        disabled={!canOpenPostEditor}
                        onClick={() =>
                          void navigate({ to: "/create", search: { id: postSaved.id } })
                        }
                      >
                        Open draft
                      </Button>
                      <Button onClick={() => openStudioLauncher()}>Add creative</Button>
                    </div>
                  </div>
                )}
                {toolError && <p className="mt-3 text-xs text-amber-200">{toolError}</p>}
              </section>
            )}
            {activeTool === "studio" && (
              <section className="mr-auto w-full max-w-xl rounded-2xl border border-cyan-300/20 bg-cyan-300/[.05] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-cyan-100">
                  <WandSparkles className="h-4 w-4" /> Creative Studio
                </div>
                <p className="mt-2 text-sm text-slate-300">What do you want to work on?</p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={!canOpenStudio}
                    onClick={() =>
                      void navigate({
                        to: "/creative-studio",
                        search: {
                          post: undefined,
                          workspace: undefined,
                          media: undefined,
                          photo: false,
                        },
                      })
                    }
                    className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border border-cyan-200/15 bg-black/10 px-2 text-xs font-semibold hover:bg-cyan-200/10"
                  >
                    <WandSparkles className="h-5 w-5 text-cyan-200" /> Graphic
                  </button>
                  <button
                    type="button"
                    disabled={!canOpenStudio}
                    onClick={() =>
                      void navigate({
                        to: "/creative-studio",
                        search: {
                          post: undefined,
                          workspace: undefined,
                          media: undefined,
                          photo: true,
                        },
                      })
                    }
                    className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border border-cyan-200/15 bg-black/10 px-2 text-xs font-semibold hover:bg-cyan-200/10"
                  >
                    <ImageIcon className="h-5 w-5 text-cyan-200" /> Photo
                  </button>
                  <button
                    type="button"
                    disabled={!canOpenVideo}
                    onClick={() => void navigate({ to: "/video-maker" })}
                    className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border border-cyan-200/15 bg-black/10 px-2 text-xs font-semibold hover:bg-cyan-200/10"
                  >
                    <Video className="h-5 w-5 text-cyan-200" /> Video
                  </button>
                </div>
                <p className="mt-3 text-[11px] text-slate-400">
                  My Agent stays the central assistant. These open the existing editing tools rather
                  than creating a second chat.
                </p>
              </section>
            )}
            {activeTool === "trends" && (
              <section className="mr-auto w-full max-w-xl rounded-2xl border border-orange-300/20 bg-orange-300/[.05] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-orange-100">
                  <TrendingUp className="h-4 w-4" /> Trending Now
                </div>
                <p className="mt-2 text-sm text-slate-300">What kind of trend should I look for?</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(["topic", "hook", "format", "audio"] as const).map((type) => (
                    <Button
                      key={type}
                      size="sm"
                      variant={trendType === type ? "secondary" : "outline"}
                      className="capitalize"
                      onClick={() => setTrendType(type)}
                    >
                      {type}
                    </Button>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <input
                    value={trendQuery}
                    onChange={(event) => setTrendQuery(event.target.value)}
                    placeholder="e.g. luxury real estate, skincare, restaurants"
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-orange-200/20 bg-[#06182d] px-3 text-sm outline-none"
                  />
                  <Button disabled={toolBusy} onClick={() => void runTrendDiscovery()}>
                    {toolBusy ? <Loader2 className="animate-spin" /> : <Search />} Search
                  </Button>
                </div>
                {trendResults.length > 0 && (
                  <div className="mt-4 space-y-2">
                    {trendResults.map((trend) => (
                      <div
                        key={trend.id}
                        className="rounded-xl border border-orange-200/10 bg-black/10 p-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-100">{trend.title}</p>
                            <p className="mt-1 text-[11px] text-slate-400">
                              {[trend.platform, trend.creator, trend.engagementEvidence]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              startPostFromIdea(
                                `Create an original post inspired by this trend: ${trend.title}. ${trend.excerpt}`,
                              )
                            }
                          >
                            Adapt
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {toolError && <p className="mt-3 text-xs text-amber-200">{toolError}</p>}
                <Button
                  className="mt-3 w-full"
                  variant="outline"
                  disabled={!allowsRoute("/trending-now") || !permissions.can("can_use_competitive_intelligence")}
                  onClick={() => void navigate({ to: "/trending-now" })}
                >
                  Open full Trending Now
                </Button>
              </section>
            )}
            {activeTool === "competitive" && (
              <section className="mr-auto w-full max-w-xl rounded-2xl border border-indigo-300/20 bg-indigo-300/[.05] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-indigo-100">
                  <Globe2 className="h-4 w-4" /> Competitive Intelligence
                </div>
                <p className="mt-2 text-sm text-slate-300">
                  Paste a competitor website or public profile.
                </p>
                <div className="mt-3 flex gap-2">
                  <input
                    value={competitiveUrl}
                    onChange={(event) => setCompetitiveUrl(event.target.value)}
                    placeholder="https://competitor.com"
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-indigo-200/20 bg-[#06182d] px-3 text-sm outline-none"
                  />
                  <Button
                    disabled={!competitiveUrl.trim() || toolBusy}
                    onClick={() => void runCompetitiveResearch()}
                  >
                    {toolBusy ? <Loader2 className="animate-spin" /> : <Search />} Research
                  </Button>
                </div>
                {competitiveReport && (
                  <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-indigo-200/10 bg-black/10 p-3">
                      <p className="font-semibold">
                        {competitiveReport.company ?? "Competitor research"}
                      </p>
                      <div className="mt-2 space-y-2 text-xs text-slate-300">
                        {competitiveReport.sections
                          .flatMap((section) =>
                            section.findings
                              .slice(0, 1)
                              .map((finding) => ({ section: section.title, text: finding.text })),
                          )
                          .slice(0, 3)
                          .map((finding, index) => (
                            <p key={index}>
                              <strong>{finding.section}:</strong> {finding.text}
                            </p>
                          ))}
                      </div>
                    </div>
                    {competitiveReport.ideas[0] && (
                      <Button
                        className="w-full"
                        onClick={() => startPostFromIdea(competitiveReport.ideas[0].text)}
                      >
                        Turn opportunity into a post
                      </Button>
                    )}
                  </div>
                )}
                {toolError && <p className="mt-3 text-xs text-amber-200">{toolError}</p>}
                <Button
                  className="mt-3 w-full"
                  variant="outline"
                  disabled={!allowsRoute("/competitive-intelligence") || !permissions.can("can_use_competitive_intelligence")}
                  onClick={() => void navigate({ to: "/competitive-intelligence" })}
                >
                  Open full report tool
                </Button>
              </section>
            )}
            {activeTool === "seo" && (
              <section className="mr-auto w-full max-w-xl rounded-2xl border border-emerald-300/20 bg-emerald-300/[.05] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-100">
                  <Search className="h-4 w-4" /> SEO Growth
                </div>
                <p className="mt-2 text-sm text-slate-300">What website should I audit?</p>
                <div className="mt-3 flex gap-2">
                  <input
                    value={seoWebsite}
                    onChange={(event) => setSeoWebsite(event.target.value)}
                    placeholder="yourbusiness.com"
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-emerald-200/20 bg-[#06182d] px-3 text-sm outline-none"
                  />
                  <Button
                    disabled={!seoWebsite.trim() || toolBusy}
                    onClick={() => void runSeoResearch()}
                  >
                    {toolBusy ? <Loader2 className="animate-spin" /> : <Search />} Audit
                  </Button>
                </div>
                {seoReport && (
                  <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-emerald-200/10 bg-black/10 p-3">
                      <p className="text-sm font-semibold">
                        {seoReport.business ?? "SEO snapshot"}
                      </p>
                      <p className="mt-2 text-xs leading-5 text-slate-300">{seoReport.summary}</p>
                    </div>
                    <div className="grid gap-2">
                      {seoReport.quickWins.slice(0, 3).map((win, index) => (
                        <div
                          key={index}
                          className="rounded-xl border border-emerald-200/10 bg-black/10 px-3 py-2 text-xs text-slate-300"
                        >
                          <span className="mr-2 font-semibold text-emerald-200">{index + 1}.</span>
                          {win}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {toolError && <p className="mt-3 text-xs text-amber-200">{toolError}</p>}
                <Button
                  className="mt-3 w-full"
                  variant="outline"
                  disabled={!canOpenAnalytics}
                  onClick={() => void navigate({ to: "/analytics" })}
                >
                  Open SEO Growth
                </Button>
              </section>
            )}
            {activeTool === "media" && (
              <section className="mr-auto w-full max-w-xl rounded-2xl border border-cyan-300/20 bg-cyan-300/[.05] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-cyan-100">
                  <FolderOpen className="h-4 w-4" /> Media
                </div>
                <p className="mt-2 text-sm text-slate-300">
                  Pick from WaveOS, Google Drive, Dropbox, Files, Camera Roll / Photos, or Frame.io.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button className="col-span-2" onClick={() => setShowAgentMediaPicker(true)}>
                    <FolderOpen /> Pick media
                  </Button>
                  <Button variant="outline" disabled={!canOpenLibrary} onClick={() => void navigate({ to: "/content" })}>
                    <FolderOpen /> Browse library
                  </Button>
                  <Button
                    disabled={!canOpenPostEditor || !agentPickedMedia.length}
                    onClick={() =>
                      void navigate({
                        to: "/create",
                        search: {
                          media: agentPickedMedia[0],
                          destination: undefined,
                          brief: undefined,
                          briefWorkspace: undefined,
                          studio: undefined,
                          id: undefined,
                        },
                      })
                    }
                  >
                    <FileText /> Use in a post
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!canOpenStudio}
                    onClick={() =>
                      void navigate({
                        to: "/creative-studio",
                        search: {
                          post: undefined,
                          workspace: undefined,
                          media: agentPickedMedia[0],
                          photo: false,
                        },
                      })
                    }
                  >
                    <ImageIcon /> Graphic
                  </Button>
                  <Button variant="outline" disabled={!canOpenVideo} onClick={() => void navigate({ to: "/video-maker" })}>
                    <Video /> Video
                  </Button>
                </div>
                {agentPickedMedia.length > 0 && (
                  <p className="mt-3 text-xs text-cyan-100">
                    {agentPickedMedia.length} media item{agentPickedMedia.length === 1 ? "" : "s"}{" "}
                    selected.
                  </p>
                )}
              </section>
            )}
            {activeTool === "publish" && (
              <section className="mr-auto w-full max-w-xl rounded-2xl border border-violet-300/20 bg-violet-300/[.05] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-violet-100">
                  <CalendarClock className="h-4 w-4" /> Schedule & Publish Review
                </div>
                <p className="mt-2 text-sm text-slate-300">
                  My Agent can prepare the next step, but publishing stays review-first so nothing
                  goes live accidentally.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button variant="outline" disabled={!canOpenLibrary} onClick={() => void navigate({ to: "/content" })}>
                    Review drafts
                  </Button>
                  <Button variant="outline" disabled={!allowsRoute("/calendar") || !permissions.can("can_view_calendar_preview")} onClick={() => void navigate({ to: "/calendar" })}>
                    Open calendar
                  </Button>
                  <Button variant="outline" disabled={!allowsRoute("/approvals")} onClick={() => void navigate({ to: "/approvals" })}>
                    Approvals
                  </Button>
                  <Button onClick={() => startPostBuilder()}>Create next post</Button>
                </div>
              </section>
            )}
            {activeTool === "operations" && (
              <section className="mr-auto w-full max-w-xl rounded-2xl border border-sky-300/20 bg-sky-300/[.05] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-sky-100">
                  <BriefcaseBusiness className="h-4 w-4" /> Workspace Operations
                </div>
                <p className="mt-2 text-sm text-slate-300">
                  My Agent opens the correct workspace tool and keeps the final action review-first.
                  Every screen still enforces your staff or client permissions.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {permissions.isStaff && allowsRoute("/clients") && (
                    <Button onClick={() => void navigate({ to: "/clients" })}>
                      Clients, invoices & contracts
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => void navigate({ to: "/deliveries" })}>
                    Deliveries & Frame.io
                  </Button>
                  {allowsRoute("/approvals") && (
                    <Button variant="outline" onClick={() => void navigate({ to: "/approvals" })}>
                      Approvals
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    onClick={() =>
                      void navigate({ to: permissions.isStaff ? "/projects" : "/my-projects" })
                    }
                  >
                    Projects
                  </Button>
                  {canOpenLibrary && (
                    <Button variant="outline" onClick={() => void navigate({ to: "/content" })}>
                      Content library
                    </Button>
                  )}
                </div>
                <p className="mt-3 text-[11px] leading-5 text-slate-400">
                  {permissions.isStaff
                    ? "Staff operations are available for the active workspace. Destructive, billing, contract-send, and publishing actions require confirmation in their source tool."
                    : "Only the operations included in your workspace access are shown. Ask an administrator if a needed action is unavailable."}
                </p>
              </section>
            )}
            {busy && (
              <AiProcessingIndicator
                className="mr-auto"
                label="Catching the right wave…"
                detail="My Agent is working through your request."
              />
            )}
            {error && (
              <p className="rounded-xl border border-amber-300/20 bg-amber-300/10 p-3 text-xs text-amber-100">
                {error}
              </p>
            )}
            <div ref={endRef} />
          </div>
        )}
      </main>

      <footer className="shrink-0 border-t border-cyan-300/15 bg-[#04172b]/92 p-3 sm:p-4">
        <form
          className="mx-auto max-w-3xl"
          onSubmit={(event) => {
            event.preventDefault();
            void sendMessage(draft);
          }}
        >
          <div className="flex items-end gap-2 rounded-2xl border border-cyan-300/30 bg-[#06182d] p-2 focus-within:ring-2 focus-within:ring-cyan-300/35">
            <button
              type="button"
              onClick={() => setShowAgentMediaPicker(true)}
              disabled={busy}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-fuchsia-200 transition-colors hover:bg-fuchsia-300/10"
              aria-label="Add photo or video"
              title="Add photo or video"
            >
              <ImageIcon />
            </button>
            <button
              type="button"
              onClick={startVoice}
              disabled={busy || historyState === "loading"}
              className={cn(
                "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors",
                listening ? "bg-rose-400/20 text-rose-200" : "text-cyan-200 hover:bg-cyan-300/10",
              )}
              aria-label={listening ? "Stop listening" : "Talk to My Agent"}
            >
              {listening ? <MicOff /> : <Mic />}
            </button>
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void sendMessage(draft);
                }
              }}
              rows={1}
              placeholder={listening ? "Listening…" : "Message My Agent…"}
              className="max-h-36 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={!draft.trim() || busy || historyState === "loading"}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-300 text-[#031326] hover:brightness-110 disabled:opacity-35"
              aria-label="Send message"
            >
              <ArrowUp />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-slate-500">
            <span>Text and voice share this thread · suggestions only</span>
            {latestAnswer && canOpenPostEditor && (
              <button
                type="button"
                className="font-semibold text-cyan-300 hover:text-cyan-200"
                onClick={() =>
                  void navigate({
                    to: "/create",
                    search: { brief: latestAnswer.slice(0, 3000), briefWorkspace: workspaceId! },
                  })
                }
              >
                Turn latest answer into a draft
              </button>
            )}
          </div>
        </form>
      </footer>
      {showAgentMediaPicker && workspaceId && (
        <MediaPicker
          workspaceId={workspaceId}
          picked={
            activeTool === "campaign" && campaignStep === 5 ? campaignMediaIds : agentPickedMedia
          }
          onClose={() => setShowAgentMediaPicker(false)}
          onConfirm={(ids) => {
            if (activeTool === "campaign" && campaignStep === 5) {
              setCampaignMediaFolderId(null);
              setCampaignMediaIds(ids.slice(0, campaignDraft.maxPosts));
            } else {
              setAgentPickedMedia(ids);
              if (activeTool === "post") {
                setPostDraft((current) => ({ ...current, mediaAssetIds: ids }));
              } else if (ids.length) {
                startPostBuilder("Create a post from this media", ids);
              }
            }
            setShowAgentMediaPicker(false);
          }}
        />
      )}
    </div>
  );
}
