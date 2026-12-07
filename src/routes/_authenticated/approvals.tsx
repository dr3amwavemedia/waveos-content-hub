import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useId, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckSquare,
  Clock,
  Filter,
  Loader2,
  MessageSquare,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { EmptyState } from "@/components/app/empty-state";
import { useWorkspace } from "@/components/app/workspace-context";
import { useCurrentUser } from "@/hooks/use-waveos";
import { getMediaPreview, type MediaAsset } from "@/hooks/use-media";
import {
  useAddComment,
  useComments,
  useContentItems,
  useDecideApproval,
  type ContentItem,
} from "@/hooks/use-content";
import { ClientCommunicationCenter } from "@/components/client-communication-center";
import { publishContentItem } from "@/lib/publish.functions";

export const Route = createFileRoute("/_authenticated/approvals")({
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
  },
  component: ApprovalsPage,
  head: () => ({
    meta: [{ title: "Approvals — WaveOS" }, { name: "robots", content: "noindex" }],
  }),
});

function ApprovalsPage() {
  const { activeWorkspace } = useWorkspace();
  const { data: user } = useCurrentUser();
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [area, setArea] = useState<"content" | "client">("content");
  const items = useContentItems(
    activeWorkspace?.id ?? null,
    filter === "pending" ? ["in_review", "changes_requested"] : undefined,
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{ workspaceId: string; text: string } | null>(
    null,
  );
  const selected = (items.data ?? []).find((i) => i.id === selectedId) ?? null;
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);

  function focusVisible(heading: HTMLHeadingElement | null) {
    requestAnimationFrame(() => {
      if (heading?.getClientRects().length) heading.focus();
    });
  }

  if (!activeWorkspace) {
    return (
      <EmptyState
        icon={CheckSquare}
        title="No workspace selected"
        body="Pick a workspace to review its pending content."
      />
    );
  }

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-foreground sm:text-3xl">Approvals</h1>
          <p className="text-sm text-muted-foreground">
            Review and decide on content waiting on {user?.isStaff ? "clients" : "you"}.
          </p>
        </div>
      </div>

      <div className="inline-flex rounded-full border border-border bg-elevated p-1 text-xs">
        <button
          onClick={() => setArea("content")}
          aria-pressed={area === "content"}
          className={cn(
            "min-h-11 rounded-full px-3 sm:px-4",
            area === "content" ? "bg-primary text-primary-foreground" : "text-muted-foreground",
          )}
        >
          Content approvals
        </button>
        <button
          onClick={() => setArea("client")}
          aria-pressed={area === "client"}
          className={cn(
            "min-h-11 rounded-full px-3 sm:px-4",
            area === "client" ? "bg-primary text-primary-foreground" : "text-muted-foreground",
          )}
        >
          Client center
        </button>
      </div>

      {area === "client" ? (
        <ClientCommunicationCenter />
      ) : (
        <>
          <div role="status">
            {confirmation?.workspaceId === activeWorkspace.id && (
              <p className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm text-foreground">
                <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                {confirmation.text}
              </p>
            )}
          </div>
          <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-6">
            <section
              aria-labelledby="approval-queue"
              className={cn(
                "surface-card min-w-0 divide-y divide-border p-0",
                selected && "hidden lg:block",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <h2
                  ref={queueHeading}
                  tabIndex={-1}
                  id="approval-queue"
                  className="text-base font-semibold"
                >
                  Approval queue
                </h2>
                <div
                  aria-label="Filter approvals"
                  role="group"
                  className="inline-flex rounded-full border border-border bg-elevated text-xs"
                >
                  {(["pending", "all"] as const).map((f) => (
                    <button
                      key={f}
                      aria-pressed={filter === f}
                      onClick={() => {
                        setFilter(f);
                        setSelectedId(null);
                      }}
                      className={cn(
                        "min-h-11 rounded-full px-3 font-medium capitalize",
                        filter === f
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground",
                      )}
                    >
                      {f === "all" ? "All posts" : f}
                    </button>
                  ))}
                </div>
              </div>
              {items.isLoading ? (
                <div
                  role="status"
                  className="flex items-center justify-center p-10 text-muted-foreground"
                >
                  <Loader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" /> Loading…
                </div>
              ) : items.isError ? (
                <div className="space-y-2 p-4 text-sm">
                  <p role="alert">The approval queue couldn’t load.</p>
                  <button
                    onClick={() => void items.refetch()}
                    className="min-h-11 rounded-lg border border-border px-3"
                  >
                    Try again
                  </button>
                </div>
              ) : (items.data ?? []).length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  Nothing waiting on approval.
                </div>
              ) : (
                (items.data ?? []).map((c) => (
                  <button
                    key={c.id}
                    aria-current={selectedId === c.id ? "true" : undefined}
                    onClick={() => {
                      setSelectedId(c.id);
                      setConfirmation(null);
                      requestAnimationFrame(() => detailHeading.current?.focus());
                    }}
                    className={cn(
                      "flex w-full flex-col gap-1 p-4 text-left transition-colors",
                      selectedId === c.id ? "bg-primary/10" : "hover:bg-elevated/60",
                    )}
                  >
                    <div className="flex w-full items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                        {c.title || "Untitled post"}
                      </span>
                      <StatusPill status={c.status} />
                      <ArrowRight
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    </div>
                    <span className="line-clamp-2 text-xs text-muted-foreground">
                      {c.primary_caption ?? "No caption yet"}
                    </span>
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      {new Date(c.updated_at).toLocaleString()}
                    </span>
                  </button>
                ))
              )}
            </section>

            <div className={cn("min-w-0", !selected && "hidden lg:block")}>
              {selected ? (
                <>
                  <button
                    onClick={() => {
                      setSelectedId(null);
                      focusVisible(queueHeading.current);
                    }}
                    className="mb-2 inline-flex min-h-11 items-center gap-2 text-sm text-primary lg:hidden"
                  >
                    <ArrowLeft className="size-4" aria-hidden="true" /> Back to approvals
                  </button>
                  <ApprovalDetail
                    key={selected.id}
                    item={selected}
                    headingRef={detailHeading}
                    onApproved={(text) =>
                      setConfirmation({ workspaceId: selected.workspace_id, text })
                    }
                  />
                </>
              ) : (
                <div className="surface-card flex flex-col items-center justify-center gap-2 p-12 text-center text-muted-foreground">
                  <Filter className="h-6 w-6" />
                  <p className="text-sm">Select a post from the list to review it.</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function StatusPill({ status }: { status: ContentItem["status"] }) {
  const map: Record<string, string> = {
    draft: "bg-muted text-muted-foreground",
    in_review: "bg-amber-500/15 text-amber-300",
    changes_requested: "bg-orange-500/15 text-orange-300",
    approved: "bg-emerald-500/15 text-emerald-300",
    scheduled: "bg-sky-500/15 text-sky-300",
    publishing: "bg-primary/20 text-primary",
    published: "bg-emerald-500/20 text-emerald-300",
    failed: "bg-destructive/20 text-destructive",
    archived: "bg-muted text-muted-foreground",
  };
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
        map[status],
      )}
    >
      {status.replace("_", " ")}
    </span>
  );
}

function ApprovalMedia({ item }: { item: ContentItem }) {
  const ids = item.media_asset_ids ?? [];
  const media = useQuery({
    queryKey: ["approvals", "media", item.workspace_id, ids],
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("media_assets")
        .select("*")
        .eq("workspace_id", item.workspace_id)
        .in("id", ids);
      if (error) throw error;
      const assets = new Map(data.map((asset) => [asset.id, asset as MediaAsset]));
      return Promise.all(
        ids.map(async (id) => {
          const asset = assets.get(id);
          if (!asset) return { id, name: "Attachment", url: null, isVideo: false };
          const preview = await getMediaPreview(asset, 600).catch(() => null);
          return {
            id,
            name: asset.name,
            url: preview?.url ?? null,
            isVideo: preview?.kind
              ? preview.kind === "video"
              : asset.mime_type.startsWith("video/"),
          };
        }),
      );
    },
  });

  if (!ids.length) return null;
  if (media.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading attachments…
      </p>
    );
  if (media.isError) {
    return (
      <button
        type="button"
        onClick={() => void media.refetch()}
        className="min-h-11 text-sm text-primary"
      >
        Attachments couldn’t load. Try again
      </button>
    );
  }
  return (
    <div aria-label="Post attachments" className="grid gap-3">
      {media.data.map((attachment) => (
        <figure
          key={attachment.id}
          className="overflow-hidden rounded-lg border border-border bg-background/60"
        >
          {attachment.url ? (
            attachment.isVideo ? (
              <video
                aria-label={attachment.name}
                src={attachment.url}
                controls
                playsInline
                preload="metadata"
                className="max-h-[55dvh] w-full"
              />
            ) : (
              <img
                alt={attachment.name}
                src={attachment.url}
                loading="lazy"
                className="mx-auto max-h-[55dvh] w-full object-contain"
              />
            )
          ) : (
            <p className="p-3 text-sm text-muted-foreground">
              Preview unavailable for {attachment.name}.
            </p>
          )}
        </figure>
      ))}
    </div>
  );
}

function ApprovalDetail({
  item,
  headingRef,
  onApproved,
}: {
  item: ContentItem;
  headingRef: React.Ref<HTMLHeadingElement>;
  onApproved: (text: string) => void;
}) {
  const { activeWorkspace } = useWorkspace();
  const { data: user } = useCurrentUser();
  const decide = useDecideApproval();
  const publishFn = useServerFn(publishContentItem);
  const comments = useComments(item.id);
  const add = useAddComment();
  const [note, setNote] = useState("");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const noteId = useId();
  const [ripple, setRipple] = useState<{ x: number; y: number } | null>(null);
  const role = activeWorkspace?.role;
  const canDecide = item.status === "in_review" || item.status === "changes_requested";
  const canApprove = Boolean(
    user?.isStaff || role === "owner" || role === "admin" || role === "approver",
  );
  const metadata =
    item.metadata && typeof item.metadata === "object" && !Array.isArray(item.metadata)
      ? (item.metadata as Record<string, unknown>)
      : {};
  const approvalRequest =
    metadata.approval_request && typeof metadata.approval_request === "object"
      ? (metadata.approval_request as Record<string, unknown>)
      : {};
  const requestedAction = approvalRequest.action === "schedule" ? "schedule" : "publish_now";

  async function act(decision: "approved" | "changes_requested" | "rejected") {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    let saved = false;
    try {
      await decide.mutateAsync({
        contentId: item.id,
        workspaceId: item.workspace_id,
        decision,
        note: note.trim() || undefined,
      });
      saved = true;
      setNote("");
      if (decision === "approved") {
        onApproved(
          requestedAction === "schedule" ? "Approval saved. Post scheduled." : "Approval saved.",
        );
      }
      if (decision === "approved" && requestedAction === "publish_now") {
        const result = await publishFn({ data: { contentId: item.id } });
        if (result.duplicateGuard?.length) {
          toast.warning(
            "Approved, but not published: the same caption and media already went out from another post in the last 24 hours. Open the post to review it and confirm before publishing another copy.",
          );
          return;
        }
        if (result.failed) {
          toast.warning(
            `Approval saved. Published to ${result.success} channels. ${result.failed} failed.`,
          );
        } else {
          toast.success(
            `Approved and published to ${result.success} channel${result.success === 1 ? "" : "s"}.`,
          );
        }
        return;
      }
      toast.success(
        decision === "approved"
          ? requestedAction === "schedule"
            ? "Approved and scheduled"
            : "Approved"
          : decision === "changes_requested"
            ? "Changes requested"
            : "Rejected",
      );
    } catch (e) {
      toast.error(
        saved
          ? "Approval saved. Publishing couldn’t be confirmed. Open the post to check its status."
          : "The decision couldn’t be saved. Try again.",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6">
      <div className="surface-card min-w-0 space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="wrap-anywhere text-lg font-semibold text-foreground"
            >
              {item.title || "Untitled post"}
            </h2>
            <p className="mt-1 text-xs uppercase tracking-widest text-muted-foreground">
              Updated {new Date(item.updated_at).toLocaleString()}
            </p>
          </div>
          <Link
            to="/create"
            search={{ id: item.id }}
            className="inline-flex min-h-11 items-center rounded-full border border-border bg-elevated px-3 text-xs font-medium hover:bg-surface-2"
          >
            Open in editor
          </Link>
        </div>
        <ApprovalMedia item={item} />
        <div className="wrap-anywhere rounded-lg border border-border bg-elevated/40 p-4 text-sm leading-relaxed whitespace-pre-wrap text-foreground/90">
          {item.primary_caption || "No caption written."}
        </div>

        {canDecide && (
          <div className="rounded-lg border border-primary/25 bg-primary/10 px-4 py-3 text-sm text-foreground">
            Requested action:{" "}
            <span className="font-semibold">
              {requestedAction === "schedule"
                ? `Schedule for ${item.scheduled_at ? new Date(item.scheduled_at).toLocaleString() : "the selected time"}`
                : "Publish immediately after approval"}
            </span>
          </div>
        )}

        {canApprove && canDecide && (
          <div className="space-y-2">
            <label
              htmlFor={noteId}
              className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Decision note (optional)
            </label>
            <textarea
              id={noteId}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="Add context for the requester…"
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-base outline-none focus:border-primary/60 sm:text-sm"
            />
          </div>
        )}

        {canApprove && canDecide ? (
          <div className="grid gap-2 sm:flex sm:flex-wrap" aria-busy={saving}>
            <button
              disabled={saving}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setRipple({
                  x: event.detail ? event.clientX - rect.left : rect.width / 2,
                  y: event.detail ? event.clientY - rect.top : rect.height / 2,
                });
                void act("approved");
              }}
              className="relative isolate inline-flex min-h-11 items-center justify-center gap-2 overflow-hidden rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-70"
            >
              {ripple && (
                <span
                  aria-hidden="true"
                  className="approval-ripple"
                  style={{ left: ripple.x, top: ripple.y }}
                  onAnimationEnd={() => setRipple(null)}
                />
              )}
              <ThumbsUp className="h-4 w-4" />{" "}
              {requestedAction === "schedule" ? "Approve & schedule" : "Approve & publish"}
            </button>
            <button
              disabled={saving}
              onClick={() => act("changes_requested")}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-primary/40 px-4 py-2 text-sm font-semibold hover:bg-primary/10"
            >
              <ThumbsDown className="h-4 w-4" /> Request changes
            </button>
            <button
              disabled={saving}
              onClick={() => act("rejected")}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm font-semibold text-destructive hover:bg-destructive/20"
            >
              <XCircle className="h-4 w-4" /> Reject
            </button>
          </div>
        ) : canDecide ? (
          <p className="rounded-lg border border-border bg-elevated p-3 text-sm text-muted-foreground">
            This post is waiting for a client approver or Dream Wave Media admin.
          </p>
        ) : (
          <StatusPill status={item.status} />
        )}
      </div>

      <div className="surface-card min-w-0 space-y-3 p-4 sm:p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <MessageSquare className="h-4 w-4" /> Comments
        </div>
        <div className="space-y-2">
          {comments.isLoading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading comments…
            </p>
          ) : comments.isError ? (
            <button
              className="min-h-11 text-sm text-primary"
              onClick={() => void comments.refetch()}
            >
              Comments couldn’t load. Try again
            </button>
          ) : (comments.data ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No comments yet.</p>
          ) : (
            (comments.data ?? []).map((c) => (
              <div key={c.id} className="rounded-lg border border-border bg-elevated/50 p-3">
                <p className="wrap-anywhere whitespace-pre-wrap text-sm text-foreground">
                  {c.body}
                </p>
                <p className="mt-1 text-[10px] uppercase tracking-widest text-muted-foreground">
                  {new Date(c.created_at).toLocaleString()}
                </p>
              </div>
            ))
          )}
        </div>
        <form
          className="flex min-w-0 gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!comment.trim() || add.isPending) return;
            try {
              await add.mutateAsync({
                contentId: item.id,
                workspaceId: item.workspace_id,
                body: comment.trim(),
              });
              setComment("");
            } catch {
              toast.error("The comment couldn’t be posted. Try again.");
            }
          }}
        >
          <input
            aria-label="Add a comment"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Add a comment"
            className="min-w-0 flex-1 rounded-lg border border-border bg-elevated px-3 py-2 text-base outline-none focus:border-primary/60 sm:text-sm"
          />
          <button
            disabled={!comment.trim() || add.isPending}
            type="submit"
            className="min-h-11 shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
          >
            Post
          </button>
        </form>
      </div>
    </div>
  );
}
