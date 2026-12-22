import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  APPROVAL_BYPASS_ACTIVITY,
  APPROVAL_BYPASS_DENIED,
  approvalBypassTargets,
  isSocialManager,
  runApprovalBypass,
} from "../../src/lib/approval-bypass.ts";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const LATER = "2026-12-23T15:00:00.000Z";
const SOCIAL_MANAGER = [{ role: "dream_wave_team", staff_type: "media_manager" }];

function harness({ roles, status = "draft", workspaceAllowed = true }) {
  const calls = { release: [], audit: [] };
  const deps = {
    loadRoles: async () => roles,
    loadItem: async () => ({ id: "post-1", workspace_id: "ws-1", status, title: "Holiday reel" }),
    loadTargets: async () => [
      { platform: "instagram", accountIds: ["ig-1"] },
      { platform: "facebook", accountIds: ["fb-1"] },
    ],
    release: async (action, scheduledAt) => {
      calls.release.push({ action, scheduledAt });
      if (!workspaceAllowed) throw new Error("not assigned");
      return action === "schedule" ? "scheduled" : "approved";
    },
    writeAudit: async (entry) => void calls.audit.push(entry),
  };
  return { deps, calls };
}

test("only the canonical Social Manager role qualifies", () => {
  assert.equal(isSocialManager(SOCIAL_MANAGER), true);
  assert.equal(isSocialManager([{ role: "dream_wave_team", staff_type: "sales" }]), false);
  assert.equal(isSocialManager([{ role: "dream_wave_team", staff_type: "crew" }]), false);
  assert.equal(isSocialManager([{ role: "dream_wave_team", staff_type: null }]), false);
  assert.equal(isSocialManager([{ role: "client_owner", staff_type: "media_manager" }]), false);
  assert.equal(isSocialManager([{ role: "client_approver" }, { role: "client_viewer" }]), false);
  assert.equal(isSocialManager([]), false);
});

test("Social Manager publishes immediately without approval and the bypass is recorded", async () => {
  const { deps, calls } = harness({ roles: SOCIAL_MANAGER });
  const result = await runApprovalBypass(deps, {
    userId: "sm-1",
    action: "publish_now",
    scheduledAt: null,
    now: NOW,
  });
  assert.equal(result.status, "approved");
  assert.deepEqual(calls.release, [{ action: "publish_now", scheduledAt: null }]);
  assert.equal(calls.audit.length, 1);
  const [entry] = calls.audit;
  assert.equal(entry.action, APPROVAL_BYPASS_ACTIVITY);
  assert.equal(entry.actor_user_id, "sm-1");
  assert.equal(entry.workspace_id, "ws-1");
  assert.equal(entry.entity_id, "post-1");
  assert.deepEqual(entry.safe_metadata, {
    release: "published_immediately",
    scheduled_at: null,
    bypassed_at: "2026-12-22T12:00:00.000Z",
    bypassed_by_role: "social_manager",
    approval: "bypassed",
    client_approved: false,
    admin_approved: false,
    accounts: [
      { platform: "instagram", accountIds: ["ig-1"] },
      { platform: "facebook", accountIds: ["fb-1"] },
    ],
    title: "Holiday reel",
  });
});

test("Social Manager schedules without approval through the same path", async () => {
  const { deps, calls } = harness({ roles: SOCIAL_MANAGER });
  const result = await runApprovalBypass(deps, {
    userId: "sm-1",
    action: "schedule",
    scheduledAt: LATER,
    now: NOW,
  });
  assert.equal(result.status, "scheduled");
  assert.deepEqual(calls.release, [{ action: "schedule", scheduledAt: LATER }]);
  assert.equal(calls.audit[0].safe_metadata.release, "scheduled");
  assert.equal(calls.audit[0].safe_metadata.scheduled_at, LATER);
  assert.equal(calls.audit[0].safe_metadata.client_approved, false);
});

test("other staff, clients, ordinary users and admins are denied before anything changes", async () => {
  const denied = [
    [{ role: "dream_wave_team", staff_type: "sales" }],
    [{ role: "dream_wave_team", staff_type: "crew" }],
    [{ role: "client_owner" }],
    [{ role: "client_approver" }],
    [{ role: "client_viewer" }],
    [],
    // Admins keep their own review and publishing path; this action is not theirs.
    [{ role: "dream_wave_owner" }],
  ];
  for (const roles of denied) {
    for (const action of ["publish_now", "schedule"]) {
      const { deps, calls } = harness({ roles });
      await assert.rejects(
        runApprovalBypass(deps, { userId: "u", action, scheduledAt: LATER, now: NOW }),
        { message: APPROVAL_BYPASS_DENIED },
      );
      assert.equal(calls.release.length, 0);
      assert.equal(calls.audit.length, 0);
    }
  }
});

test("a workspace the Social Manager is not assigned to is refused with no bypass record", async () => {
  const { deps, calls } = harness({ roles: SOCIAL_MANAGER, workspaceAllowed: false });
  await assert.rejects(
    runApprovalBypass(deps, { userId: "sm-1", action: "publish_now", scheduledAt: null, now: NOW }),
  );
  assert.equal(calls.audit.length, 0);
});

test("scheduling constraints and review state are preserved", async () => {
  for (const scheduledAt of [null, "2026-12-22T11:00:00.000Z", "nonsense"]) {
    const { deps, calls } = harness({ roles: SOCIAL_MANAGER });
    await assert.rejects(
      runApprovalBypass(deps, { userId: "sm-1", action: "schedule", scheduledAt, now: NOW }),
      /future date/,
    );
    assert.equal(calls.release.length, 0);
  }
  for (const status of ["in_review", "publishing", "published", "archived"]) {
    const { deps, calls } = harness({ roles: SOCIAL_MANAGER, status });
    await assert.rejects(
      runApprovalBypass(deps, { userId: "sm-1", action: "publish_now", scheduledAt: null, now: NOW }),
    );
    assert.equal(calls.release.length, 0);
  }
});

test("a post with no platform is not released", async () => {
  const { deps, calls } = harness({ roles: SOCIAL_MANAGER });
  deps.loadTargets = async () => [];
  await assert.rejects(
    runApprovalBypass(deps, { userId: "sm-1", action: "publish_now", scheduledAt: null, now: NOW }),
    /platform/,
  );
  assert.equal(calls.release.length, 0);
});

test("recorded accounts are the chosen ones, else the connected ones for that platform", () => {
  assert.deepEqual(
    approvalBypassTargets(
      [
        { platform: "instagram", platform_options: { accountIds: ["ig-2"] } },
        { platform: "facebook", platform_options: {} },
      ],
      [
        { platform: "instagram", provider_account_id: "ig-1" },
        { platform: "instagram", provider_account_id: "ig-2" },
        { platform: "facebook", provider_account_id: "fb-1" },
        { platform: "tiktok", provider_account_id: "tt-1" },
      ],
    ),
    [
      { platform: "instagram", accountIds: ["ig-2"] },
      { platform: "facebook", accountIds: ["fb-1"] },
    ],
  );
});

test("the server function is the only route to the bypass and adds no publishing shortcut", () => {
  const fn = readFileSync("src/lib/approval-bypass.functions.ts", "utf8");
  assert.match(fn, /requireSupabaseAuth/);
  assert.match(fn, /runApprovalBypass/);
  assert.match(fn, /"staff_release_content"/);
  assert.match(fn, /context\.supabase/);
  // Releasing never publishes: the normal publish path keeps every check.
  assert.doesNotMatch(fn, /publishContentItemWithZernio|zernioRequest/);
  // Only the audit insert uses elevated access.
  assert.equal(fn.match(/supabaseAdmin\s*\./g)?.length, 1);

  const page = readFileSync("src/routes/_authenticated/create.tsx", "utf8");
  assert.match(page, /Publish without approval/);
  assert.match(page, /scheduleLater\(true\)/);
  assert.match(page, /publishNow\(true\)/);
  assert.match(page, /releaseWithoutApproval\(/);
  // The normal buttons can never reach the bypass by accident.
  assert.match(page, /const handlePublishNow = \(\) => void publishNow\(false\)/);
  assert.match(page, /const handleScheduleLater = \(\) => void scheduleLater\(false\)/);
  assert.match(page, /await runPublish\(id, false, shownPlatforms\)/);
  // The database release still limits the bypass to owner or Social Manager on eligible workspaces.
  const sql = readFileSync(
    "supabase/migrations/20261003133000_staff_direct_content_release.sql",
    "utf8",
  );
  assert.match(sql, /can_staff_manage_workspace/);
});
