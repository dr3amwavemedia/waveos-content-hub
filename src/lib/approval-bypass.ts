// Publish without approval: a Dream Wave Media Social Manager may release a
// post for scheduling or immediate publishing without admin or client approval.
// Pure rules shared by the server function, the screen and the tests.

export type GlobalRoleRow = { role: string; staff_type?: string | null };
export type BypassAction = "publish_now" | "schedule";

export const APPROVAL_BYPASS_ACTIVITY = "content_approval_bypassed";
export const PENDING_REVIEW_SKIPPED_NOTE =
  "Review not completed: released without approval by a Dream Wave Media Social Manager.";
export const APPROVAL_BYPASS_DENIED =
  "Publishing without approval is only available to Dream Wave Media Social Managers.";

/** The canonical Social Manager: Dream Wave team role with the media_manager staff type. */
export function isSocialManager(roles: GlobalRoleRow[]): boolean {
  return roles.some((row) => row.role === "dream_wave_team" && row.staff_type === "media_manager");
}

// A post waiting for admin or client review can be released too: the Social
// Manager does not have to wait for that review to finish.
const RELEASABLE = new Set(["draft", "in_review", "changes_requested", "approved", "failed"]);

/** True when the Publish without approval action applies to a post in this state. */
export function canBypassFromStatus(status: string): boolean {
  return RELEASABLE.has(status);
}

export function approvalBypassRefusal(input: {
  roles: GlobalRoleRow[];
  status: string;
  action: BypassAction;
  scheduledAt: string | null;
  now: number;
}): string | null {
  if (!isSocialManager(input.roles)) return APPROVAL_BYPASS_DENIED;
  if (input.status === "scheduled")
    return "This post is already scheduled. Open it from the calendar to change it.";
  if (!RELEASABLE.has(input.status)) return "This post can no longer be published or scheduled.";
  if (input.action === "schedule") {
    const when = input.scheduledAt ? Date.parse(input.scheduledAt) : Number.NaN;
    if (!Number.isFinite(when) || when <= input.now)
      return "Choose a future date and time to schedule this post.";
  }
  return null;
}

/**
 * Which review a post in review was waiting on. WaveOS has one review state:
 * either staff asked an admin or client approver to review it, or the
 * workspace requires approval and it went to the client's approvers.
 */
export function pendingReviewOrigin(
  status: string,
  metadata: unknown,
): "staff_requested_review" | "workspace_requires_approval" | null {
  if (status !== "in_review") return null;
  const request = (metadata as { approval_request?: { staff_selected_mode?: unknown } } | null)
    ?.approval_request;
  return request?.staff_selected_mode === "approval"
    ? "staff_requested_review"
    : "workspace_requires_approval";
}

export type BypassTarget = { platform: string; accountIds: string[] };

export function approvalBypassTargets(
  variants: Array<{ platform: string; platform_options?: unknown }>,
  connections: Array<{ platform: string; provider_account_id: string | null }>,
): BypassTarget[] {
  return variants.map((variant) => {
    const chosen = (variant.platform_options as { accountIds?: unknown } | null)?.accountIds;
    const selected = Array.isArray(chosen)
      ? chosen.filter((id): id is string => typeof id === "string")
      : [];
    const accountIds = selected.length
      ? selected
      : connections
          .filter((row) => row.platform === variant.platform && row.provider_account_id)
          .map((row) => row.provider_account_id as string);
    return { platform: variant.platform, accountIds };
  });
}

export function approvalBypassAudit(input: {
  action: BypassAction;
  scheduledAt: string | null;
  at: string;
  targets: BypassTarget[];
  title: string | null;
  previousStatus: string;
  pendingReview: ReturnType<typeof pendingReviewOrigin>;
}) {
  return {
    release: input.action === "schedule" ? "scheduled" : "published_immediately",
    scheduled_at: input.action === "schedule" ? input.scheduledAt : null,
    bypassed_at: input.at,
    bypassed_by_role: "social_manager",
    approval: "bypassed",
    previous_status: input.previousStatus,
    // True when an admin or client review was still open and was skipped.
    pending_review_skipped: input.previousStatus === "in_review",
    pending_review: input.pendingReview,
    client_approved: false,
    admin_approved: false,
    accounts: input.targets,
    title: input.title,
  };
}

export type ApprovalBypassDeps = {
  loadRoles: () => Promise<GlobalRoleRow[]>;
  loadItem: () => Promise<{
    id: string;
    workspace_id: string;
    status: string;
    title: string | null;
    metadata?: unknown;
  } | null>;
  /** Database release: re-checks the staff member against the workspace and changes the status. */
  release: (action: BypassAction, scheduledAt: string | null) => Promise<string>;
  loadTargets: (workspaceId: string) => Promise<BypassTarget[]>;
  /** Notes on the open review that it was skipped. It is never marked approved. */
  closePendingReview: (note: string) => Promise<void>;
  writeAudit: (entry: {
    workspace_id: string;
    actor_user_id: string;
    action: string;
    entity_type: string;
    entity_id: string;
    safe_metadata: ReturnType<typeof approvalBypassAudit>;
  }) => Promise<void>;
};

/** The single protected path for both Publish now and Schedule without approval. */
export async function runApprovalBypass(
  deps: ApprovalBypassDeps,
  input: { userId: string; action: BypassAction; scheduledAt: string | null; now?: number },
) {
  const now = input.now ?? Date.now();
  const [roles, item] = await Promise.all([deps.loadRoles(), deps.loadItem()]);
  if (!isSocialManager(roles)) throw new Error(APPROVAL_BYPASS_DENIED);
  if (!item) throw new Error("Post not found.");
  const refusal = approvalBypassRefusal({
    roles,
    status: item.status,
    action: input.action,
    scheduledAt: input.scheduledAt,
    now,
  });
  if (refusal) throw new Error(refusal);
  const scheduledAt = input.action === "schedule" ? input.scheduledAt : null;
  const targets = await deps.loadTargets(item.workspace_id);
  if (!targets.length) throw new Error("Pick at least one platform before publishing.");
  const status = await deps.release(input.action, scheduledAt);
  if (item.status === "in_review") await deps.closePendingReview(PENDING_REVIEW_SKIPPED_NOTE);
  await deps.writeAudit({
    workspace_id: item.workspace_id,
    actor_user_id: input.userId,
    action: APPROVAL_BYPASS_ACTIVITY,
    entity_type: "content_item",
    entity_id: item.id,
    safe_metadata: approvalBypassAudit({
      action: input.action,
      scheduledAt,
      at: new Date(now).toISOString(),
      targets,
      title: item.title,
      previousStatus: item.status,
      pendingReview: pendingReviewOrigin(item.status, item.metadata),
    }),
  });
  return { status, workspaceId: item.workspace_id };
}
