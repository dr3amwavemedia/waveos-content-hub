import { devices, expect, test, type Page } from "@playwright/test";
import { fromJSON } from "seroval";
import { clientName, contentId, postTitle, routedInvoiceId, userId, useFixture } from "./support/waveos-fixture";

const pressRipple = ".waveos-press-ripple";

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

test("subscriber can dismiss, schedule and undo cancellation with simulated billing", async ({ page, baseURL }) => {
  const base = new URL(baseURL!);
  const changes: boolean[] = [];
  let cancelAtPeriodEnd = false;
  await page.context().route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base.origin) return route.abort();
    if (url.pathname.startsWith("/_serverFn/")) {
      const encoded = url.pathname.slice("/_serverFn/".length);
      const fn = Buffer.from(encoded, "base64url").toString("utf8");
      if (fn.includes("getSocialSubscription_createServerFn_handler")) {
        return route.fulfill({ json: { result: {
          subscription: {
            plan: "full",
            status: "active",
            account_limit: 4,
            entitlement_source: "stripe",
            stripe_customer_id: "fixture-customer",
            current_period_end: "2027-01-14T15:30:00Z",
            cancel_at_period_end: cancelAtPeriodEnd,
          },
          plans: { full: { name: "Current" } },
          connectedAccounts: 0,
          invoices: [],
        } } });
      }
      if (fn.includes("updateSocialSubscriptionCancellation_createServerFn_handler")) {
        const payload = fromJSON(request.postDataJSON());
        const desired = payload?.data?.cancelAtPeriodEnd;
        if (typeof desired !== "boolean") {
          return route.fulfill({ status: 400, json: { error: "Invalid fixture request" } });
        }
        cancelAtPeriodEnd = desired;
        changes.push(cancelAtPeriodEnd);
        return route.fulfill({ json: { result: { cancelAtPeriodEnd } } });
      }
      return route.abort();
    }
    if (!["GET", "HEAD"].includes(request.method()) || url.pathname.startsWith("/api/")) return route.abort();
    return route.continue();
  });
  await useFixture(page, "subscriber");
  await page.goto("/settings");
  const cancel = page.getByRole("button", { name: "Cancel at period end", exact: true });
  await cancel.click();
  await page.getByRole("button", { name: "Keep subscription", exact: true }).click();
  await expect(page.getByRole("button", { name: "Schedule cancellation", exact: true })).toHaveCount(0);
  expect(changes).toEqual([]);
  await cancel.click();
  await page.getByRole("button", { name: "Schedule cancellation", exact: true }).click();
  await expect(page.getByText("Cancellation is scheduled in Stripe. Access continues through the paid period.")).toBeVisible();
  await page.getByRole("button", { name: "Keep subscription active", exact: true }).click();
  await expect(page.getByText("Stripe will keep this subscription active.")).toBeVisible();
  await expect(cancel).toBeVisible();
  expect(changes).toEqual([true, false]);
});

test("Sales can reach CRM and My Agent without seeing shortcuts that return to Overview", async ({ page }) => {
  await useFixture(page, "staff-sales");
  await page.goto("/home");
  const desktop = page.locator("aside nav");
  await expect(desktop.getByRole("link", { name: "My Agent", exact: true })).toBeVisible();
  await expect(desktop.getByRole("link", { name: "Services & Pricing", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Plan Shoot", exact: true })).toHaveCount(0);
  await desktop.getByRole("link", { name: "CRM", exact: true }).click();
  await expect(page).toHaveURL(/\/crm$/);
  await expect(page.getByRole("heading", { name: "WaveCRM", exact: true })).toBeVisible();
  await page.evaluate(() => window.history.pushState(window.history.state, "", "/create"));
  await expect(page).toHaveURL(/\/home$/);
  await desktop.getByRole("link", { name: "Approvals", exact: true }).click();
  await page.getByRole("region", { name: "Approval queue" }).getByRole("button", { name: new RegExp(postTitle) }).click();
  await expect(page.getByRole("heading", { name: postTitle })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open in editor", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve & schedule", exact: true })).toBeVisible();
  await desktop.getByRole("link", { name: "My Agent", exact: true }).click();
  await page.getByRole("button", { name: "Manage clients, deliveries & approvals", exact: true }).click();
  await expect(page.getByRole("button", { name: "Clients, invoices & contracts" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Content library" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Projects", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 393, height: 852 });
  const mobile = page.getByRole("navigation", { name: "Primary mobile navigation" });
  await expect(mobile.getByRole("button", { name: "Create", exact: true })).toHaveCount(0);
  await mobile.getByRole("button", { name: "Open all navigation", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("link", { name: "Create Post", exact: true })).toHaveCount(0);
  await expect(drawer.getByRole("link", { name: "Services & Pricing", exact: true })).toHaveCount(0);
});

test("Crew can read a Calendar post without a shortcut to the restricted editor", async ({ page }) => {
  await useFixture(page, "staff-crew", { currentCalendar: true });
  await page.goto("/calendar");
  await page.getByRole("button", { name: new RegExp(postTitle) }).filter({ visible: true }).first().click();
  const detail = page.getByRole("dialog", { name: "Scheduled post details" });
  await expect(detail.getByRole("heading", { name: postTitle })).toBeVisible();
  await expect(detail.getByRole("link", { name: "Open post", exact: true })).toHaveCount(0);
  await detail.getByRole("button", { name: "Close", exact: true }).click();
  await expect(detail).toBeHidden();
  await expect(page).toHaveURL(/\/calendar$/);
});

test("mobile status shortcuts open the correct Social post filter", async ({ page }) => {
  await useFixture(page, "subscriber");
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/home");
  for (const [label, status, filter] of [
    ["Drafts", "draft", "Drafts"],
    ["Approvals", "review", "Needs review"],
    ["Published", "published", "Published"],
  ]) {
    await page.getByRole("region", { name: "Mobile overview" }).getByRole("link", {
      name: new RegExp(label + "$"),
    }).click();
    await expect(page).toHaveURL(new RegExp("/social\\?view=posts&status=" + status + "$"));
    if (status === "review") {
      await expect(page.getByRole("link", { name: new RegExp(postTitle) })).toBeVisible();
      await expect(page.getByText(filter, { exact: true })).toBeVisible();
      await page.getByRole("button", { name: /^Accounts/ }).click();
      await expect(page).toHaveURL(/\/social\?view=accounts$/);
      await page.getByRole("button", { name: /^Posts/ }).click();
      await expect(page).toHaveURL(/\/social\?view=posts&status=review$/);
    } else {
      await expect(page.getByRole("button", { name: new RegExp("^" + filter + " \\d+$") })).toHaveAttribute("aria-pressed", "true");
    }
    await page.getByRole("navigation", { name: "Primary mobile navigation" }).getByRole("link", { name: "Overview", exact: true }).click();
  }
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
  test.use({ ...iphone, reducedMotion: "reduce", serviceWorkers: "block" });
  test.beforeEach(async ({ page, baseURL }) => {
    test.skip(process.env.WAVEOS_ROUTE_AUDIT !== "1", "run the extended fixture audit on demand");
    const base = new URL(baseURL!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) {
      throw new Error("Use the loopback fixture server for the route audit.");
    }
    await page.context().route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const staticOrPage = !/^\/(api|mcp|_serverFn)(\/|$)/.test(url.pathname);
      return url.origin === base.origin && staticOrPage && ["GET", "HEAD"].includes(request.method())
        ? route.continue()
        : route.abort("blockedbyclient");
    });
    await page.context().routeWebSocket("**/*", (socket) => {
      if (new URL(socket.url()).host === base.host) socket.connectToServer();
      else socket.close();
    });
  });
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
