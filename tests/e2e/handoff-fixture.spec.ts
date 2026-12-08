import { devices, expect, test, type Page } from "@playwright/test";

const origin = "https://waveos-fixture.invalid";
const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000002";
const contentId = "00000000-0000-4000-8000-000000000003";
const appWorkspaceId = "00000000-0000-4000-8000-000000000004";
const projectId = "00000000-0000-4000-8000-000000000005";
const routedInvoiceId = "00000000-0000-4000-8000-000000000006";
const pressRipple = ".waveos-press-ripple";
const postTitle = "Fixture approval";
const clientName = "Fixture client";

async function useFixture(
  page: Page,
  role: "owner" | "client" | "subscriber" | "inactive" = "owner",
  options: { missingFrameIo?: boolean } = {},
) {
  let approved = false;
  let active = true;
  let rejectDecision = true;
  let projectNotes: { id: string; body: string; visibility: string }[] = [];
  const workflowDrafts = new Map<string, Record<string, unknown>>();
  const user = { id: userId, email: "fixture@example.invalid", aud: "authenticated" };
  let activeUser = user;
  const workspace = {
    id: workspaceId,
    name: clientName,
    slug: "fixture-client",
    client_name: clientName,
    data_source: role === "subscriber" || role === "inactive" ? "os_data" : "client_data",
    status: "active",
    account_status: "active",
    access_tier: "retainer_full",
    timezone: "America/New_York",
    created_at: "2026-11-03T00:00:00Z",
    feature_overrides: {},
  };

  await page.addInitScript(
    ({ user, workspaceId }) => {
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
        localStorage.setItem(`waveos.tour.v1:${user.id}:${workspaceId}:retainer_full:${staffType}:false`, JSON.stringify({ done: true }));
      }
    },
    { user, workspaceId },
  );

  await page.route(`${origin}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const one = request.headers().accept?.includes("vnd.pgrst.object");
    const path = url.pathname;
    let body: unknown = one ? null : [];
    if (path === "/auth/v1/user") body = activeUser;
    if (path === "/rest/v1/profiles")
      body = { first_name: "Fixture", account_source: workspace.data_source };
    if (path === "/rest/v1/user_roles") {
      const row = { role: "dream_wave_owner", staff_type: null };
      body = role === "owner" ? (one ? row : [row]) : (one ? null : []);
    }
    if (path === "/rest/v1/workspace_members")
      body = [{ workspace_id: workspaceId, role: "owner" }];
    if (path === "/rest/v1/workspaces") {
      if (request.method() === "PATCH") active = request.postDataJSON().client_work_active;
      const row = { ...workspace, client_work_active: active };
      body = one ? row : [row];
      if (url.searchParams.get("select") === "id,name,client_name,business_name,data_source") {
        body = [
          row,
          { id: appWorkspaceId, data_source: "os_data", name: "Fixture WaveOS subscriber" },
        ];
      }
    }
    const today = new Date().toISOString();
    if (path === "/rest/v1/workspace_social_subscriptions" && role === "subscriber") {
      const subscription = { workspace_id: workspaceId, plan: "full", status: "active", internal_test_access: true };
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
      body = [
        {
          id: projectId,
          name: "Fixture project",
          status: "draft",
          project_type: "one_time",
          is_active: true,
          workspace_id: workspaceId,
        },
      ];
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
                scheduled_at: "2026-12-12T17:00:00Z",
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

test.beforeEach(() => {
  test.skip(process.env.WAVEOS_FIXTURE !== "1", "requires the local fixture-only Supabase origin");
});

test("keeps profile preferences, conversation and voice turns isolated on the same workspace", async ({ page }) => {
  const { switchProfile } = await useFixture(page);
  await page.addInitScript(() => {
    class FixtureSpeech {
      onresult?: (event: { results: { transcript: string }[][] }) => void;
      onend?: () => void;
      start() {
        window.setTimeout(() => {
          this.onresult?.({ results: [[{ transcript: "Create a campaign for local artists" }]] });
          this.onend?.();
        }, 100);
      }
      stop() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { value: FixtureSpeech, configurable: true });
  });
  await page.goto("/my-agent");
  await page.getByText("Agent profile", { exact: true }).click();
  await page.getByLabel("Goals", { exact: true }).fill("First profile private goal");
  await page.getByLabel("Working preferences").fill("Measured and concise");
  await page.getByRole("button", { name: "Save agent profile" }).click();
  await expect(page.getByText("Agent profile saved.")).toBeVisible();
  await page.getByText("Agent profile", { exact: true }).click();
  await page.getByRole("button", { name: "Talk to My Agent" }).click();
  await expect(page.getByRole("article").filter({ hasText: "Create a campaign for local artists" }).getByText("Voice turn")).toBeVisible();
  await page.getByPlaceholder("Message My Agent…").fill("Name it Winter Market");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Name it Winter Market", { exact: true })).toBeVisible();

  await switchProfile("00000000-0000-4000-8000-000000000042");
  await expect(page.getByRole("heading", { name: "What are we working on?" })).toBeVisible();
  await expect(page.getByText("Name it Winter Market", { exact: true })).toHaveCount(0);
  await page.getByText("Agent profile", { exact: true }).click();
  await expect(page.getByLabel("Goals", { exact: true })).toHaveValue("");

  await switchProfile(userId);
  await expect(page.getByRole("article").filter({ hasText: "Create a campaign for local artists" }).getByText("Voice turn")).toBeVisible();
  await expect(page.getByText("Name it Winter Market", { exact: true })).toBeVisible();
  await page.getByText("Agent profile", { exact: true }).click();
  await expect(page.getByLabel("Goals", { exact: true })).toHaveValue("First profile private goal");
});

test("inactive subscriber only gets Billing and old direct links still redirect", async ({ page }) => {
  await useFixture(page, "inactive");
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/calendar");
  await expect(page).toHaveURL(/\/settings$/);
  const navigation = page.getByRole("navigation", { name: "Primary mobile navigation" });
  await expect(navigation.getByRole("link")).toHaveCount(1);
  await expect(navigation.getByRole("link", { name: "Billing", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(navigation.getByRole("button", { name: "Open all navigation" })).toHaveCount(0);
});

test("shows a confirmed missing Frame.io file in Needs attention and Create Post", async ({ page }) => {
  await useFixture(page, "owner", { missingFrameIo: true });
  await page.goto("/social?view=posts");
  await page.getByRole("button", { name: /Needs attention/ }).click();
  const failedPost = page.getByRole("link", { name: /Fixture post with removed Frame.io file/ });
  await expect(failedPost).toContainText("A selected file is no longer shared in Frame.io.");
  await failedPost.click();
  await expect(page).toHaveURL(/\/create\?id=/);
  await expect(page.getByRole("status").filter({ hasText: "A selected file is no longer shared in Frame.io." })).toBeVisible();
});

test.describe("iPhone 15 Pro browser dimensions", () => {
  const { defaultBrowserType: _browser, ...iphone } = devices["iPhone 15 Pro"];
  test.use({ ...iphone, reducedMotion: "reduce" });

  test("continues a My Agent campaign manually before choosing media and reopens the same draft", async ({ page }) => {
    await useFixture(page);
    await page.goto("/my-agent");
    await page.getByPlaceholder("Message My Agent…").fill("Create a campaign to improve brand awareness");
    await page.getByRole("button", { name: "Send message" }).click();
    await page.getByPlaceholder("Campaign name", { exact: true }).fill("Fixture awareness campaign");
    await page.getByRole("button", { name: "Continue in Campaign Manager" }).click();
    await expect(page).toHaveURL(/\/campaigns\?draft=/);
    await expect(page.getByLabel("Campaign name", { exact: true })).toHaveValue("Fixture awareness campaign");
    await expect(page.getByRole("button", { name: "Brand Awareness", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Build manually", exact: true })).toHaveAttribute("aria-pressed", "true");

    await page.getByLabel("Who should this reach?").fill("Local creative teams");
    await page.getByLabel("How will you measure success?").fill("Qualified inquiries");
    const account = page.getByLabel("Instagram account");
    await account.selectOption("fixture-instagram-account");
    await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Who should this reach?")).toHaveValue("Local creative teams");
    await expect(page.getByLabel("How will you measure success?")).toHaveValue("Qualified inquiries");
    await expect(account).toHaveValue("fixture-instagram-account");
  });

  test("opens approval detail, reports failed save, then confirms a successful retry", async ({
    page,
  }) => {
    await useFixture(page);
    await page.goto("/approvals");
    const queue = page.getByRole("region", { name: "Approval queue" });
    const card = queue.getByRole("button", { name: new RegExp(postTitle) });
    await card.click();
    await expect(queue).toBeHidden();
    await expect(page.getByRole("heading", { name: postTitle })).toBeFocused();
    await page.getByRole("button", { name: "Back to approvals" }).click();
    await expect(queue).toBeVisible();
    await card.click();
    await page.getByLabel("Decision note (optional)").fill("Fixture note");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393,
    );

    const approve = page.getByRole("button", { name: "Approve & schedule" });
    await approve.click();
    await expect(page.getByText("The decision couldn’t be saved. Try again.")).toBeVisible();
    await expect(page.getByText("Approval saved. Post scheduled.")).toBeHidden();
    await expect(page.locator(pressRipple)).toHaveCount(0);
    await approve.click();
    await expect(
      page.getByRole("status").filter({ hasText: "Approval saved. Post scheduled." }),
    ).toBeVisible();
    await expect(queue).toBeVisible();
  });
});

test("ripples once at the desktop pointer or keyboard press and respects reduced motion", async ({ page }) => {
  await useFixture(page);
  await page.goto("/payments");
  const period = page.getByRole("button", { name: "Last 3 months", exact: true });
  const ripple = page.locator(pressRipple);
  const rect = await period.boundingBox();
  expect(rect).not.toBeNull();
  await page.mouse.click(rect!.x + 8, rect!.y + 6);
  await expect(ripple).toHaveCount(1);
  const pointerStart = await ripple.locator("span").evaluate((ring) => ({
    x: parseFloat(ring.style.left),
    y: parseFloat(ring.style.top),
  }));
  // Browsers can report integer click coordinates for a fractional layout box.
  expect(Math.abs(pointerStart.x - 8)).toBeLessThanOrEqual(1);
  expect(Math.abs(pointerStart.y - 6)).toBeLessThanOrEqual(1);
  await expect(ripple).toHaveCount(0);
  await period.press("Space");
  await expect(ripple).toHaveCount(1);
  expect(await ripple.locator("span").evaluate((ring) => parseFloat(ring.style.left))).toBeCloseTo(rect!.width / 2, 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(ripple).toHaveCount(0);
  await period.click();
  await expect(ripple).toHaveCount(0);
});

test.describe("touch button feedback", () => {
  const { defaultBrowserType: _browser, ...iphone } = devices["iPhone 15 Pro"];
  test.use(iphone);

  test("ripples on a raw mobile button and skips the disabled Back control", async ({ page }) => {
    await useFixture(page);
    await page.goto("/campaigns");
    const disabled = page.getByRole("button", { name: "Back", exact: true });
    await expect(disabled).toBeDisabled();
    await disabled.scrollIntoViewIfNeeded();
    const back = await disabled.boundingBox();
    expect(back).not.toBeNull();
    await page.touchscreen.tap(back!.x + back!.width / 2, back!.y + back!.height / 2);
    await expect(page.locator(pressRipple)).toHaveCount(0);
    await page.goto("/approvals");
    const allPosts = page.getByRole("button", { name: "All posts", exact: true });
    await allPosts.scrollIntoViewIfNeeded();
    const allPostsRect = (await allPosts.boundingBox())!;
    await page.touchscreen.tap(allPostsRect.x + allPostsRect.width - 6, allPostsRect.y + 7);
    await expect(page.locator(pressRipple)).toHaveCount(1);
    const start = await page.locator(pressRipple).locator("span").evaluate((ring) => ({
      x: parseFloat(ring.style.left),
      y: parseFloat(ring.style.top),
    }));
    expect(Math.abs(start.x - (allPostsRect.width - 6))).toBeLessThanOrEqual(1);
    expect(Math.abs(start.y - 7)).toBeLessThanOrEqual(1);
    await expect(page.locator(pressRipple)).toHaveCount(0);
  });
});

test("shows the queue and detail side by side on desktop", async ({ page }) => {
  await useFixture(page);
  await page.goto("/approvals");
  const queue = page.getByRole("region", { name: "Approval queue" });
  await queue.getByRole("button", { name: new RegExp(postTitle) }).click();
  await expect(queue).toBeVisible();
  await expect(page.getByRole("heading", { name: postTitle })).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to approvals" })).toBeHidden();
});

test("moves a client in both directions and keeps the order on reload", async ({ page }) => {
  await useFixture(page);
  await page.goto("/clients");
  const active = page.getByRole("region", { name: "Active clients", exact: true });
  const inactive = page.getByRole("region", { name: "Inactive clients", exact: true });
  const profile = { name: `Open ${clientName} profile` };
  await active.getByRole("button", profile).click();
  await page.getByRole("button", { name: "Mark inactive" }).click();
  await expect(inactive.getByRole("button", profile)).toBeAttached();
  await page.reload();
  await inactive.getByRole("button", profile).click();
  await page.getByRole("button", { name: "Reactivate client" }).click();
  await expect(active.getByRole("button", profile)).toBeAttached();
  await page.reload();
  await expect(active.getByRole("button", profile)).toBeVisible();
  expect((await active.boundingBox())!.y).toBeLessThan((await inactive.boundingBox())!.y);
});

test("opens the overdue invoice and takes the client to filtered projects", async ({ page }) => {
  await useFixture(page);
  await page.goto("/clients");
  await page.getByRole("button", { name: `Open ${clientName} profile` }).click();
  await page.getByRole("button", { name: "Overdue invoice INV-FIXTURE" }).click();
  await expect(page.locator("#client-invoice-fixture-invoice")).toBeFocused();
  await page
    .getByRole("navigation", { name: "Client actions" })
    .getByRole("link", { name: "Projects" })
    .click();
  await expect(page.getByText("Showing projects for Fixture client")).toBeVisible();
  await page.getByRole("button", { name: /Fixture project/ }).click();
  await page.getByRole("button", { name: "Add note" }).click();
  const editor = page.getByRole("textbox", { name: "Project note" });
  await expect(editor).toBeFocused();
  const before = (await editor.boundingBox())!.height;
  await editor.fill("First note line\n".repeat(10));
  expect((await editor.boundingBox())!.height).toBeGreaterThan(before);
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText("Note saved.")).toBeVisible();
  await page.getByRole("button", { name: "Edit note" }).click();
  await editor.fill("Updated project note");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText("Updated project note", { exact: true })).toBeVisible();
});

test("attributes subscription and client payments to separate source records", async ({ page }) => {
  await useFixture(page);
  await page.goto("/payments");
  await expect(page.getByText(/Last refreshed/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Last 3 months" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const app = page.getByRole("region", { name: "WaveOS app revenue" });
  await expect(app.getByText("$22.00").first()).toBeVisible();
  await expect(app.getByText("Fixture WaveOS subscriber")).toBeVisible();
  await expect(app.getByText("$80.11")).toHaveCount(0);
  await expect(page.getByText("$80.11").first()).toBeVisible();
  await expect(page.getByText("$999.99")).toHaveCount(0);
});

for (const width of [320, 393]) {
  test.describe(`role navigation at ${width}px`, () => {
    const { defaultBrowserType: _browser, ...iphone } = devices["iPhone 15 Pro"];
    test.use({ ...iphone, viewport: { width, height: width === 320 ? 700 : 852 }, reducedMotion: "reduce" });

    test("owner opens an invoice instead of returning to Overview", async ({ page }) => {
      await useFixture(page);
      await page.goto("/home");
      const nav = page.getByRole("navigation", { name: "Primary mobile navigation" });
      const invoices = nav.getByRole("link", { name: "Invoices", exact: true });
      await expect(invoices).toBeVisible();
      await expect.poll(async () => (await invoices.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      await invoices.click();
      await expect(page).toHaveURL(/\/home#invoices$/);
      await expect(page.getByRole("heading", { name: "Client invoices", exact: true })).toBeVisible();
      await expect(invoices).toHaveAttribute("aria-current", /^(page|location)$/);
      await expect(nav.getByRole("link", { name: "Overview", exact: true })).not.toHaveAttribute("aria-current", /./);
      await page.getByRole("link", { name: /INV-ROUTE-FIXTURE/ }).click();
      await expect(page).toHaveURL(/\/clients\?.*client=/);
      await expect(page.getByRole("dialog", { name: clientName, exact: true })).toBeVisible();
      await expect(page.locator(`#client-invoice-${routedInvoiceId}`)).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });

    test("DWM client stays in the client invoicing and deliveries workflows", async ({ page }) => {
      await useFixture(page, "client");
      await page.goto("/home");
      const nav = page.getByRole("navigation", { name: "Primary mobile navigation" });
      await nav.getByRole("link", { name: "Deliveries", exact: true }).click();
      await expect(page).toHaveURL(/\/deliveries$/);
      await expect(page.getByRole("heading", { name: "Your Content", exact: true })).toBeVisible();
      await nav.getByRole("link", { name: "Invoices", exact: true }).click();
      await expect(page).toHaveURL(/\/home#invoices$/);
      await expect(page.locator("#invoices")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Client invoices", exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });

    test("WaveOS subscriber uses Create and has no Dreamwave invoice or admin links", async ({ page }) => {
      await useFixture(page, "subscriber");
      await page.goto("/home");
      const nav = page.getByRole("navigation", { name: "Primary mobile navigation" });
      await expect(nav.getByRole("link", { name: "Invoices", exact: true })).toHaveCount(0);
      await nav.getByRole("button", { name: "Create", exact: true }).click();
      const menu = page.getByRole("dialog", { name: "Create", exact: true });
      await expect(menu).toBeVisible();
      await menu.getByRole("link", { name: "Create Post", exact: true }).click();
      await expect(page).toHaveURL(/\/create$/);
      await expect(page.getByRole("heading", { name: "Create post", exact: true })).toBeVisible();
      await nav.getByRole("button", { name: "Open all navigation" }).click();
      await expect(page.getByRole("dialog").getByRole("link", { name: "Payments", exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  });
}

test.describe("mobile route shell audit", () => {
  const { defaultBrowserType: _browser, ...iphone } = devices["iPhone 15 Pro"];
  test.use({ ...iphone, reducedMotion: "reduce" });
  test.beforeEach(() =>
    test.skip(process.env.WAVEOS_ROUTE_AUDIT !== "1", "run the extended fixture audit on demand"),
  );
  for (const path of [
    "/admin",
    "/analytics",
    "/approvals",
    "/brand-voice",
    "/calendar",
    "/campaigns",
    "/catalog",
    "/clients",
    "/competitive-intelligence",
    "/content",
    "/create",
    "/creative-studio",
    "/crm",
    "/deliveries",
    "/feedback",
    "/home",
    "/home#invoices",
    "/my-agent",
    "/my-projects",
    "/onboarding",
    "/os-data",
    "/payments",
    "/posts",
    "/projects",
    "/saas-dashboard",
    "/settings",
    "/social",
    "/social-accounts",
    "/templates",
    "/tools",
    "/trending-now",
    "/updates",
    "/video-maker",
    "/videographer",
    "/vision-board",
    "/vision-studio",
    "/wedding-content",
  ]) {
    test(path, async ({ page }) => {
      await useFixture(page);
      await page.goto(path);
      await expect(page.locator("main").first()).toBeVisible();
      await expect(page.getByText("This page didn't load")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        393,
      );
    });
  }
});
