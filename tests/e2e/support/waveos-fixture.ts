import type { Page } from "@playwright/test";
import { controlRecords } from "./control-records";

export const origin = "https://waveos-fixture.invalid";
export const userId = "00000000-0000-4000-8000-000000000001";
export const workspaceId = "00000000-0000-4000-8000-000000000002";
export const contentId = "00000000-0000-4000-8000-000000000003";
export const appWorkspaceId = "00000000-0000-4000-8000-000000000004";
export const projectId = "00000000-0000-4000-8000-000000000005";
export const routedInvoiceId = "00000000-0000-4000-8000-000000000006";
export const postTitle = "Fixture approval";
export const clientName = "Fixture client";
export const visionBoardId = "00000000-0000-4000-8000-000000000007";

export type FixtureRole =
  | "owner"
  | "staff-sales"
  | "staff-media"
  | "staff-crew"
  | "client"
  | "client-project"
  | "client-wedding"
  | "subscriber"
  | "subscriber-ripple"
  | "subscriber-tidal"
  | "inactive";

export async function useFixture(
  page: Page,
  role: FixtureRole = "owner",
  options: { missingFrameIo?: boolean; currentCalendar?: boolean; controlAuditRecords?: boolean; mediaDraft?: boolean; videoSource?: string; invoiceHistory?: boolean } = {},
) {
  let approved = false;
  let active = true;
  let rejectDecision = true;
  let projectNotes: { id: string; body: string; visibility: string }[] = [];
  const workflowDrafts = new Map<string, Record<string, unknown>>();
  const user = { id: userId, email: "fixture@example.invalid", aud: "authenticated" };
  const auditRecords = options.controlAuditRecords
    ? controlRecords(workspaceId, userId, projectId, options.mediaDraft, options.videoSource)
    : undefined;
  let activeUser = user;
  const staffType = role === "staff-sales" ? "sales" : role === "staff-media" ? "media_manager" : role === "staff-crew" ? "crew" : null;
  const accessTier = role === "client-project" ? "project_client" : role === "client-wedding" ? "wedding_client" : "retainer_full";
  const plan = role === "subscriber-ripple" ? "standard" : role === "subscriber-tidal" ? "expanded" : "full";
  const isSubscriber = role.startsWith("subscriber");
  const workspace = {
    id: workspaceId,
    name: clientName,
    slug: "fixture-client",
    client_name: clientName,
    data_source: isSubscriber || role === "inactive" ? "os_data" : "client_data",
    status: "active",
    account_status: "active",
    access_tier: accessTier,
    timezone: "America/New_York",
    created_at: "2026-11-03T00:00:00Z",
    feature_overrides: {},
  };

  await page.addInitScript(
    ({ user, workspaceId, accessTier }) => {
      const selectedProfile = sessionStorage.getItem("fixture.profile");
      if (selectedProfile) user = { ...user, id: selectedProfile };
      const expires = Math.floor(Date.now() / 1000) + 3600;
      const token = [
        btoa('{"alg":"HS256","typ":"JWT"}'),
        btoa(JSON.stringify({ exp: expires, sub: user.id })),
        "fixture",
      ].join(".");
      localStorage.setItem(
        "sb-waveos-fixture-auth-token",
        JSON.stringify({
          access_token: token,
          refresh_token: "fixture",
          token_type: "bearer",
          expires_at: expires,
          user,
        }),
      );
      for (const staffType of ["null", "undefined"]) {
        localStorage.setItem(`waveos.tour.v1:${user.id}:${workspaceId}:${accessTier}:${staffType}:false`, JSON.stringify({ done: true }));
      }
    },
    { user, workspaceId, accessTier },
  );

  await page.route(`${origin}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const one = request.headers().accept?.includes("vnd.pgrst.object");
    const path = url.pathname;
    let body: unknown = one ? null : [];
    const recordResult = auditRecords?.(request, url, path.slice("/rest/v1/".length), Boolean(one));
    if (recordResult !== undefined) return route.fulfill({ status: 200, headers, json: recordResult });
    if (path === "/auth/v1/user") body = activeUser;
    if (path === "/rest/v1/profiles")
      body = { first_name: "Fixture", account_source: workspace.data_source };
    if (path === "/rest/v1/user_roles") {
      const row = { role: staffType ? "dream_wave_team" : "dream_wave_owner", staff_type: staffType };
      body = role === "owner" || staffType ? (one ? row : [row]) : (one ? null : []);
    }
    if (path === "/rest/v1/workspace_members")
      body = [{ workspace_id: workspaceId, role: "owner" }];
    if (path === "/rest/v1/workspaces") {
      if (request.method() === "PATCH") {
        const { client_work_active: nextActive, ...changes } = request.postDataJSON();
        if (typeof nextActive === "boolean") active = nextActive;
        Object.assign(workspace, changes);
      }
      const row = { ...workspace, client_work_active: active };
      body = one ? row : [row];
      if (url.searchParams.get("select") === "id,name,client_name,business_name,data_source") {
        body = [
          row,
          { id: appWorkspaceId, data_source: "os_data", name: "Fixture WaveOS subscriber" },
        ];
      }
    }
    if (path === "/rest/v1/rpc/admin_update_workspace_name" && request.postDataJSON()._workspace_id === workspaceId) {
      workspace.name = workspace.client_name = request.postDataJSON()._name;
      body = null;
    }
    const today = new Date().toISOString();
    if (path === "/rest/v1/workspace_social_subscriptions" && isSubscriber) {
      const subscription = { workspace_id: workspaceId, plan, status: "active", internal_test_access: true };
      body = one ? subscription : [subscription];
    }
    if (path === "/rest/v1/workflow_drafts") {
      const method = request.method();
      if (method === "POST") {
        const draft = request.postDataJSON();
        const id = draft.entity_id || `${draft.user_id}:${draft.workflow_key}`;
        body = { ...draft, id, updated_at: today };
        workflowDrafts.set(id, body as Record<string, unknown>);
      } else {
        const query = (name: string) => url.searchParams.get(name)?.replace(/^eq\./, "");
        const id = query("id") ?? (query("entity_id") === "is.null"
          ? `${query("user_id")}:${query("workflow_key")}`
          : query("entity_id") ?? "");
        const record = workflowDrafts.get(id);
        const draft = record?.user_id === activeUser.id ? record : null;
        if (method === "PATCH" && draft) {
          body = { ...draft, ...request.postDataJSON(), updated_at: today };
          workflowDrafts.set(id, body as Record<string, unknown>);
        } else {
          body = draft ?? null;
        }
      }
    }
    if (path === "/rest/v1/social_connections") {
      body = [{
        id: "fixture-instagram",
        provider_account_id: "fixture-instagram-account",
        display_name: "Fixture Instagram",
        platform: "instagram",
        provider: "zernio",
        connected: true,
        connection_state: "connected",
      }];
    }
    if (path === "/rest/v1/payment_ledger") {
      body = [
        {
          id: "fixture-ledger",
          workspace_id: workspaceId,
          kind: "payment",
          status: "posted",
          source: "stripe",
          occurred_at: today,
          currency: "USD",
          amount_cents: 8011,
        },
        {
          id: "fixture-excluded",
          workspace_id: appWorkspaceId,
          kind: "payment",
          status: "posted",
          source: "stripe",
          occurred_at: today,
          currency: "USD",
          amount_cents: 99999,
        },
      ];
    }
    if (path === "/rest/v1/workspace_social_subscription_invoices") {
      body = [
        {
          id: "fixture-subscription",
          workspace_id: appWorkspaceId,
          status: "paid",
          stripe_created_at: today,
          amount_paid_cents: 2200,
          currency: "usd",
          invoice_number: "WAV-FIXTURE",
        },
      ];
    }
    if (path === "/rest/v1/projects") {
      const project = {
        id: projectId,
        name: "Fixture project",
        status: "draft",
        project_type: "one_time",
        is_active: true,
        workspace_id: workspaceId,
        published_at: today,
        client_visible: true,
      };
      body = one ? project : [project];
    }
    if (path === "/rest/v1/production_vision_boards") {
      const board = { id: visionBoardId, name: "Fixture vision board", workspace_id: workspaceId, created_at: today, updated_at: today };
      body = one ? board : [board];
    }
    if (path === "/rest/v1/project_notes") {
      if (request.method() === "POST")
        projectNotes.push({ id: "fixture-note", ...request.postDataJSON() });
      if (request.method() === "PATCH")
        projectNotes = projectNotes.map((note) => ({ ...note, ...request.postDataJSON() }));
      body = one ? projectNotes[0] : projectNotes;
    }
    if (path === "/rest/v1/client_invoices" && url.searchParams.get("select") === "id,number") {
      const row = { id: "fixture-invoice", number: "INV-FIXTURE" };
      body = one ? row : [row];
    }
    if (path === "/rest/v1/client_invoices" && url.searchParams.get("select") === "id,workspace_id,number,status,due_at") {
      body = [{ id: routedInvoiceId, workspace_id: workspaceId, number: "INV-ROUTE-FIXTURE", status: "overdue", due_at: today }];
    }
    if (
      path === "/rest/v1/client_invoices" &&
      url.searchParams.get("select")?.includes(",line_items")
    ) {
      const invoice = {
        id: "fixture-invoice",
        number: "INV-FIXTURE",
        currency: "USD",
        status: "overdue",
        issued_at: today,
        due_at: today,
        amount_cents: 10000,
        amount_paid_cents: 0,
        line_items: [],
        payment_plan: null,
        processing_fee_at_checkout: false,
      };
      body = [invoice, { ...invoice, id: routedInvoiceId, number: "INV-ROUTE-FIXTURE" }];
      if (options.invoiceHistory) {
        body = [
          { ...invoice, id: routedInvoiceId, number: "INV-ROUTE-FIXTURE", issued_at: "2026-11-10", description: "Unpaid sample" },
          { ...invoice, number: "INV-PAID-FIXTURE", issued_at: "2026-10-01", status: "paid",
            amount_paid_cents: 10000, paid_at: "2026-10-05", description: "Previously paid sample" },
        ];
      }
    }
    if (path === "/rest/v1/content_items") {
      body =
        approved && url.searchParams.has("status")
          ? []
          : [
              {
                id: contentId,
                workspace_id: workspaceId,
                title: postTitle,
                primary_caption: "A".repeat(400),
                status: approved ? "scheduled" : "in_review",
                updated_at: "2026-12-07T12:00:00Z",
                scheduled_at: options.currentCalendar ? today : "2026-12-12T17:00:00Z",
                metadata: { approval_request: { action: "schedule" } },
              },
            ];
      if (options.missingFrameIo) {
        const post = {
          id: contentId,
          workspace_id: workspaceId,
          title: "Fixture post with removed Frame.io file",
          primary_caption: "Sample post",
          status: "failed",
          created_at: today,
          updated_at: today,
          scheduled_at: today,
          media_asset_ids: [],
          metadata: { scheduledPublishFailure: "frameio_file_removed_from_share" },
        };
        body = one ? post : [post];
      }
    }
    if (path === "/rest/v1/rpc/decide_content_approval") {
      if (rejectDecision) {
        rejectDecision = false;
        return route.fulfill({ status: 400, headers, json: { message: "Fixture write failed" } });
      }
      approved = true;
      body = "scheduled";
    }
    await route.fulfill({ status: 200, headers, json: body });
  });
  return {
    async switchProfile(id: string) {
      activeUser = { ...user, id };
      await page.evaluate((profileId) => sessionStorage.setItem("fixture.profile", profileId), id);
      await page.reload();
    },
  };
}
