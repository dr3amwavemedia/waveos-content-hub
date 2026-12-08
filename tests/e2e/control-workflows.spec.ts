import { appendFileSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { fromJSON } from "seroval";
import { auditAccountName, auditDraftId, auditLiveAccount, auditLiveKey, liveLibraryFixture } from "./support/control-records";
import { origin, routedInvoiceId, workspaceId, useFixture } from "./support/waveos-fixture";

test.skip(process.env.WAVEOS_FIXTURE !== "1" || process.env.WAVEOS_CONTROL_AUDIT !== "1", "requires the marked loopback fixture");
test.use({ serviceWorkers: "block" });

async function isolate(page: Page, baseURL: string, mockServer?: (route: Route) => Promise<boolean>) {
  const base = new URL(baseURL);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) throw new Error("Use the loopback audit server.");
  await page.context().route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === base.origin && url.pathname.startsWith("/_serverFn/") && await mockServer?.(route)) return;
    return url.origin === base.origin && ["GET", "HEAD"].includes(request.method()) &&
      !/^\/(api|mcp|_serverFn)(\/|$)/.test(url.pathname)
      ? route.continue() : route.abort("blockedbyclient");
  });
  await page.context().routeWebSocket("**/*", (socket) => {
    if (new URL(socket.url()).host === base.host) socket.connectToServer();
    else socket.close();
  });
}

function recordWorkflow(auditId: string, role: string, device: string, route: string) {
  const runId = process.env.WAVEOS_CONTROL_RUN ? auditId + ":" + process.env.WAVEOS_CONTROL_RUN : auditId;
  let sequence = 0;
  return async (target: Locator, name: string, act: () => Promise<unknown>, verify: () => Promise<unknown>, resource?: string) => {
    const marker = await target.evaluate((node) =>
      [node.getAttribute("data-waveos-control-callsite"), node.getAttribute("data-waveos-control-source")].filter(Boolean).join(";"));
    await act();
    await verify();
    const output = process.env.WAVEOS_CONTROL_LOG;
    if (output) {
      const { pathname, search } = new URL(target.page().url());
      appendFileSync(output, JSON.stringify({
        auditId: runId, id: runId + ":" + ++sequence, role, device, kind: "action", seed: route, route,
        destination: pathname + search,
        outcome: "asserted workflow outcome", action: "activate or fill", control: { marker, name },
        network: resource ? [{ type: "synthetic response", method: "fixture", resource }] : [],
      }) + "\n");
    }
  };
}

async function capturePrint(page: Page) {
  await page.addInitScript(() => {
    window.open = () => {
      let markup = "";
      const capture = () => {
        document.body.dataset.auditPrint = new DOMParser().parseFromString(markup, "text/html").body.textContent ?? "";
      };
      return {
        opener: null,
        document: { write: (value: string) => { markup = value; }, close: capture },
        focus() {},
        print: capture,
      } as unknown as Window;
    };
  });
}

test("Owner invoice export filters records and prints the selected invoice", async ({ page, baseURL }, info) => {
  await isolate(page, baseURL!);
  await capturePrint(page);
  await useFixture(page, "owner", { invoiceHistory: true });
  const path = `/clients?client=${workspaceId}&invoice=${routedInvoiceId}`;
  const action = recordWorkflow("owner:desktop:invoice-export:" + info.project.name, "owner", "desktop", path);
  await page.goto(path);
  const region = page.locator("details").filter({ hasText: "Download invoice records" });
  const summary = region.locator("summary");
  const download = region.getByRole("button", { name: "Download CSV", exact: true });
  await action(summary, "Open invoice exports", () => summary.click(), () => expect(download).toBeVisible());
  const from = region.getByLabel("Issued from (UTC)");
  const through = region.getByLabel("Through (UTC)");
  await from.fill("2026-11-01");
  await action(through, "Reject an end date before the start date", () => through.fill("2026-10-31"), () =>
    expect(region.getByRole("alert")).toHaveText("The end date must be on or after the start date."));
  await expect(download).toBeDisabled();
  await through.fill("2026-11-30");
  await action(region.getByRole("combobox"), "Filter invoices to overdue", () =>
    region.getByRole("combobox").selectOption("overdue"), () => expect(region.getByText(/1 records/)).toBeVisible());
  let contents = "";
  await action(download, "Download a filtered invoice CSV", async () => {
    const pending = page.waitForEvent("download");
    await download.click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe("waveos-invoice-records.csv");
    contents = readFileSync((await file.path())!, "utf8");
  }, async () => {
    expect(contents).toContain("INV-ROUTE-FIXTURE");
    expect(contents).not.toContain("INV-PAID-FIXTURE");
  });
  const print = region.getByRole("button", { name: "Print / Save PDF", exact: true });
  await action(print, "Render the filtered print report", () => print.click(), async () => {
    await expect(page.locator("body")).toHaveAttribute("data-audit-print", /INV-ROUTE-FIXTURE/);
    expect(await page.locator("body").getAttribute("data-audit-print")).not.toContain("INV-PAID-FIXTURE");
  });
  const preview = page.getByRole("button", { name: "Preview / print", exact: true });
  const document = page.locator("details").filter({ hasText: "Branded invoice document" });
  await document.locator("summary").click();
  const picker = document.getByRole("combobox");
  await picker.selectOption({ label: "INV-PAID-FIXTURE · $100.00 · paid" });
  await action(preview, "Render the paid invoice preview", () => preview.click(), () =>
    expect(page.locator("body")).toHaveAttribute("data-audit-print", /INV-PAID-FIXTURE/));
});

test("Media Manager builds a campaign plan and saves approval settings to a private draft", async ({ page, baseURL }, info) => {
  await isolate(page, baseURL!);
  await useFixture(page, "staff-media", { controlAuditRecords: true });
  const path = "/campaigns";
  const action = recordWorkflow("staff-media:desktop:campaign-planning:" + info.project.name, "staff-media", "desktop", path);
  await page.goto(path);
  const build = page.getByRole("button", { name: "Build plan", exact: true });
  await expect(build).toBeDisabled();
  await page.getByRole("textbox", { name: "Campaign name", exact: true }).fill("Fixture campaign review");
  await page.getByLabel("Primary goal").selectOption("leads");
  await page.getByLabel("Maximum posts").fill("2");
  const automatic = page.getByRole("button", { name: "Automatic Optimization", exact: true });
  await action(automatic, "Select automatic campaign optimization", () => automatic.click(), () =>
    expect(page.getByText("WaveOS may optimize future unpublished items and will notify you.")).toBeVisible());
  const requiresApproval = page.getByRole("button", { name: "Approval Required", exact: true });
  await action(requiresApproval, "Return optimization to approval mode", () => requiresApproval.click(), () =>
    expect(page.getByText("WaveOS recommends changes and waits for your approval.")).toBeVisible());
  await action(build, "Generate two internal campaign planning slots", () => build.click(), () =>
    expect(page.getByRole("heading", { name: "Draft plan · 2 items", exact: true })).toBeVisible());
  const save = page.getByRole("button", { name: "Save draft", exact: true }).filter({ visible: true }).first();
  await action(save, "Persist the private campaign draft", () => save.click(), () =>
    expect(page.getByText("Private server draft saved.", { exact: true })).toBeVisible(), "/rest/v1/workflow_drafts");
});

test("Owner access audit and history refresh expose synthetic results", async ({ page, baseURL }, info) => {
  await isolate(page, baseURL!, async (route) => {
    const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
    const id = Buffer.from(encoded, "base64url").toString("utf8");
    if (!id.includes("scanWorkspaceAccessHealth_createServerFn_handler")) return false;
    await route.fulfill({ json: { result: {
      scannedAt: "2026-12-07T21:00:00Z", total: 2, healthy: 1,
      rows: [{ userId: "fixture-access-id", email: "routing-check@example.invalid",
        defaultWorkspace: null, accountSource: "client_data", issues: ["Synthetic missing workspace membership"] }],
    } } });
    return true;
  });
  await useFixture(page, "owner");
  const occurred = "2026-12-07T20:00:00Z";
  let logins = 0;
  let history = 0;
  await page.route(`${origin}/rest/v1/user_login_events**`, (route) => route.fulfill({ json: [{
    id: "fixture-login", user_email: ++logins === 1 ? "first-login@example.invalid" : "refreshed-login@example.invalid",
    device_category: "desktop", occurred_at: occurred,
  }] }));
  await page.route(`${origin}/rest/v1/activity_logs**`, (route) => route.fulfill({ json: [{
    id: "fixture-activity", action: ++history === 1 ? "fixture_initial_history" : "fixture_refreshed_history",
    entity_type: "workspace", created_at: occurred,
  }] }));
  const path = "/admin";
  const action = recordWorkflow("owner:desktop:admin-refresh:" + info.project.name, "owner", "desktop", path);
  await page.goto(path);
  await expect(page.getByText("first-login@example.invalid")).toBeVisible();
  const login = page.getByRole("button", { name: "Refresh login activity", exact: true });
  await action(login, "Refresh synthetic login activity", () => login.click(), () =>
    expect(page.getByText("refreshed-login@example.invalid")).toBeVisible(), "/rest/v1/user_login_events");
  await expect(page.getByText("fixture initial history", { exact: true })).toBeVisible();
  const refresh = page.getByRole("button", { name: "Refresh audit history", exact: true });
  await action(refresh, "Refresh synthetic audit history", () => refresh.click(), () =>
    expect(page.getByText("fixture refreshed history", { exact: true })).toBeVisible(), "/rest/v1/activity_logs");
  const audit = page.getByRole("button", { name: "Run full access audit", exact: true });
  await action(audit, "Review synthetic access scan results", () => audit.click(), async () => {
    await expect(page.getByText(/1 of 2 accounts passed/)).toBeVisible();
    await expect(page.getByText("Synthetic missing workspace membership")).toBeVisible();
  }, "scanWorkspaceAccessHealth");
});

for (const [device, width] of [["desktop", 1380], ["phone", 393]] as const) {
  test("Crew " + device + " edits and reloads the personal shoot checklist and storyboard", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-crew", { controlAuditRecords: true });
    const path = "/videographer";
    const action = recordWorkflow("staff-crew:" + device + ":shoot-preparation:" + info.project.name, "staff-crew", device, path);
    const expand = page.locator("summary").filter({ hasText: "Personal preparation tools" });
    const storyboard = page.locator("section").filter({ has: page.getByRole("heading", { name: "Storyboard map", exact: true }) }).last();
    const checklist = page.locator("section").filter({ has: page.getByRole("heading", { name: "Personal prep checklist", exact: true }) }).last();
    const beatInput = storyboard.getByPlaceholder("Add storyboard moment");
    const beatTitle = (title: string) => storyboard.getByRole("textbox").filter({ visible: true }).and(storyboard.locator(`input[value="${title}"]`));
    const beatName = "Fixture opening cut";
    const editedName = "Fixture opening cut revised";
    await page.goto(path);
    await action(expand, "Open the personal preparation panel", () => expand.click(), () => expect(beatInput).toBeVisible());
    await beatInput.fill(beatName);
    const addBeat = storyboard.getByRole("button", { name: "Add", exact: true });
    await action(addBeat, "Add a storyboard beat", () => addBeat.click(), () => expect(beatTitle(beatName)).toBeVisible());
    await action(beatTitle(beatName), "Rename the added beat", () => beatTitle(beatName).fill(editedName), () =>
      expect(beatTitle(editedName)).toBeVisible());
    const note = beatTitle(editedName).locator("../..").locator("textarea");
    await action(note, "Add a note to the storyboard beat", () => note.fill("Synthetic shot direction"), () =>
      expect(note).toHaveValue("Synthetic shot direction"));
    const item = "Fixture pack a spare tripod";
    await checklist.getByPlaceholder("Add checklist item").fill(item);
    const addItem = checklist.getByRole("button", { name: "Add", exact: true });
    const itemRow = checklist.getByText(item, { exact: true }).locator("..");
    await action(addItem, "Add a personal preparation item", () => addItem.click(), () => expect(itemRow).toBeVisible());
    const complete = itemRow.getByRole("button", { name: "Mark complete", exact: true });
    const incomplete = itemRow.getByRole("button", { name: "Mark incomplete", exact: true });
    await action(complete, "Complete the preparation item", () => complete.click(), () => expect(incomplete).toBeVisible());
    await page.reload();
    await expand.click();
    await expect(incomplete).toBeVisible();
    await expect(note).toHaveValue("Synthetic shot direction");
    const remove = beatTitle(editedName).locator("..").getByRole("button", { name: "Remove storyboard beat" });
    await action(remove, "Remove the added beat", () => remove.click(), () => expect(beatTitle(editedName)).toHaveCount(0));
    const schedule = page.getByRole("link", { name: "Open schedule", exact: true });
    await action(schedule, "Open the crew schedule", () => schedule.click(), async () => {
      await expect(page).toHaveURL("/calendar");
      await expect(page.getByRole("heading", { name: "Calendar & strategy", exact: true })).toBeVisible();
    });
    await page.goBack();
    const upload = page.getByRole("link", { name: "Upload content", exact: true });
    await expect(expand).toBeVisible();
    if (!(await upload.isVisible())) await expand.click();
    await action(upload, "Open the crew media library", () => upload.click(), () => expect(page).toHaveURL("/content"));
  });

  test("Media Manager " + device + " follows the My Agent creative and workspace shortcuts", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const path = "/my-agent";
    const action = recordWorkflow("staff-media:" + device + ":agent-shortcuts:" + info.project.name, "staff-media", device, path);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const openNewThread = async () => {
      await page.goto(path);
      const start = button("New");
      await action(start, "Start a fresh My Agent conversation", () => start.click(), () =>
        expect(page.getByRole("heading", { name: "What are we working on?" })).toBeVisible());
    };
    const openStudio = async () => {
      await openNewThread();
      const launch = button("Open Creative Studio");
      await action(launch, "Open the creative tool options", () => launch.click(), () => expect(button("Graphic")).toBeVisible());
    };
    for (const [name, target, heading] of [
      ["Graphic", "/creative-studio?photo=false", "Creative Studio"],
      ["Photo", "/creative-studio?photo=true", "Creative Studio"],
      ["Video", "/video-maker", "Video Maker"],
    ]) {
      await openStudio();
      await action(button(name), "Open " + name + " in the mapped editor", () => button(name).click(), async () => {
        await expect(page).toHaveURL(target);
        await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible();
      });
    }
    for (const [name, target, heading] of [
      ["Deliveries & Frame.io", "/deliveries", "Your Content"], ["Approvals", "/approvals", "Approvals"],
      ["Projects", "/projects", "Projects"], ["Content library", "/content", "Content library"],
    ]) {
      await openNewThread();
      const operations = button("Manage clients, deliveries & approvals");
      await action(operations, "Open the role-scoped workspace operations", () => operations.click(), async () => {
        await expect(page.getByText("Workspace Operations", { exact: true })).toBeVisible();
        await expect(button("Clients, invoices & contracts")).toHaveCount(0);
      });
      await action(button(name), "Open " + name + " from Workspace Operations", () => button(name).click(), async () => {
        await expect(page).toHaveURL(target);
        await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible();
      });
    }
  });

  test("Media Manager " + device + " edits layers, steps through history and exports a Creative Studio PNG", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const path = "/creative-studio";
    const action = recordWorkflow("staff-media:" + device + ":creative-layer-workflow:" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    if (device === "phone") {
      const graphics = button("Graphic Design");
      const templates = page.getByRole("dialog", { name: "Templates" });
      await action(graphics, "Open the phone graphic editor", () => graphics.click(), () => expect(templates).toBeVisible());
      await templates.getByRole("button", { name: "Close", exact: true }).click();
      const add = button("Add");
      await action(add, "Open the layer tools", () => add.click(), () => expect(page.getByRole("dialog", { name: "Add" })).toBeVisible());
    }
    const addText = button("Text");
    const undo = page.locator('button[aria-label="Undo"]').filter({ visible: true });
    const redo = button("Redo");
    await action(addText, "Add a text layer to the canvas", () => addText.click(), () => expect(undo).toBeEnabled());
    const more = button("More");
    if (device === "phone") {
      await page.getByRole("dialog", { name: "Add" }).getByRole("button", { name: "Close", exact: true }).click();
      await more.click();
    }
    const text = page.getByRole("textbox", { name: "Text", exact: true });
    const edited = "Synthetic typography";
    await action(text, "Replace the text in the selected layer", () => text.fill(edited), () => expect(text).toHaveValue(edited));
    const duplicate = button("Duplicate layer");
    const copy = page.getByRole("heading", { name: "Text 1 copy", exact: true });
    await action(duplicate, "Duplicate the text layer and keep its content", () => duplicate.click(), async () => {
      await expect(copy).toBeVisible();
      await expect(text).toHaveValue(edited);
    });
    const remove = button("Delete layer");
    await action(remove, "Delete only the duplicated text layer", () => remove.click(), () => expect(copy).toHaveCount(0));
    if (device === "phone") {
      await page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Close", exact: true }).click();
    }
    await action(undo, "Restore the deleted layer with Undo", () => undo.click(), () => expect(redo).toBeEnabled());
    await action(redo, "Reapply the deletion with Redo", () => redo.click(), () => expect(redo).toBeDisabled());
    const exportButton = button(device === "phone" ? "Export" : "Export PNG");
    if (device === "phone") await more.click();
    await action(exportButton, "Export the remaining canvas to a PNG", async () => {
      const pending = page.waitForEvent("download");
      await exportButton.click();
      const file = await pending;
      const png = readFileSync((await file.path())!);
      expect(file.suggestedFilename()).toMatch(/\.png$/);
      expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect(png.readUInt32BE(16)).toBe(1080);
      expect(png.readUInt32BE(20)).toBe(1080);
    }, () => expect(page.getByText("Exported 1080 × 1080 PNG.", { exact: true })).toBeVisible());
  });

  test("Media Manager " + device + " continues a My Agent campaign in the shared draft", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const path = "/my-agent";
    const action = recordWorkflow("staff-media:" + device + ":agent-campaign-handoff:" + info.project.name, "staff-media", device, path);
    const drafts = "/rest/v1/workflow_drafts";
    const writes: { payload: unknown }[] = [];
    await page.route(`${origin}${drafts}**`, async (route) => {
      if (route.request().method() === "POST") writes.push(route.request().postDataJSON());
      await route.fallback();
    });
    await page.goto(path);
    const start = page.getByRole("button", { name: /^Create campaign/ });
    const name = page.getByPlaceholder("Campaign name", { exact: true });
    await action(start, "Open the My Agent campaign builder", () => start.click(), () => expect(name).toBeVisible());
    const continueButton = page.getByRole("button", { name: "Continue", exact: true });
    await expect(continueButton).toBeDisabled();
    await name.fill("Fixture agent-to-manual campaign");
    await action(continueButton, "Advance to campaign goals", () => continueButton.click(), () =>
      expect(page.getByText("What is the main goal?", { exact: true })).toBeVisible());
    const choice = (label: string | RegExp) => page.getByRole("button", { name: label, exact: true });
    const goal = choice("leads");
    await action(goal, "Choose leads and advance to post count", () => goal.click(), () => expect(choice("4")).toBeVisible());
    const count = choice("4");
    await action(count, "Choose four posts and advance to campaign duration", () => count.click(), () => expect(choice("14d")).toBeVisible());
    const duration = choice("14d");
    const facebook = choice("facebook");
    await action(duration, "Choose fourteen days and advance to platforms", () => duration.click(), () => expect(facebook).toBeVisible());
    await facebook.click();
    const media = choice(/Choose campaign content/);
    await action(media, "Open the campaign content chooser", () => media.click(), () =>
      expect(page.getByText("Choose the content for this campaign", { exact: true })).toBeVisible());
    const handoff = choice("Continue in Campaign Manager");
    const manualName = page.getByRole("textbox", { name: "Campaign name", exact: true });
    const verifyHandoff = async () => {
      await expect(manualName).toHaveValue("Fixture agent-to-manual campaign");
      if (device === "phone") await expect(choice("Generate Leads")).toHaveAttribute("aria-pressed", "true");
      else await expect(page.getByLabel("Primary goal")).toHaveValue("leads");
    };
    await action(handoff, "Continue manually with the same private campaign draft", () => handoff.click(), async () => {
      await expect(page).toHaveURL(/\/campaigns\?draft=[\da-f-]+$/);
      await verifyHandoff();
      expect(writes).toHaveLength(1);
      expect(writes[0].payload).toMatchObject({
        name: "Fixture agent-to-manual campaign", goal: "leads", platforms: ["instagram", "facebook"], maxPosts: 4,
        builder: { setup: { mode: "manual" } },
      });
    }, drafts);
    await page.reload();
    await verifyHandoff();
  });

  test("Owner " + device + " refreshes payment totals and keeps the last good snapshot on failure", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page);
    const ledgerPath = "/rest/v1/payment_ledger";
    let ledgerState: "initial" | "unavailable" | "updated" = "initial";
    await page.route(`${origin}${ledgerPath}**`, async (route) => {
      if (ledgerState === "initial") {
        await route.fallback();
      } else if (ledgerState === "unavailable") {
        await route.fulfill({ status: 503, json: { message: "Fixture ledger unavailable" } });
      } else {
        await route.fulfill({ json: [{
          id: "fixture-updated-ledger", workspace_id: workspaceId, kind: "payment", status: "posted",
          source: "stripe", occurred_at: new Date().toISOString(), currency: "USD", amount_cents: 9213,
        }] });
      }
    });
    const path = "/payments";
    const action = recordWorkflow("owner:" + device + ":payments-refresh:" + info.project.name, "owner", device, path);
    await page.goto(path);
    const summary = page.getByText(/Last refreshed/);
    const clientTotal = page.getByText("Cash collected", { exact: true }).locator("..").getByText(/^\$/);
    const appTotal = page.getByRole("region", { name: "WaveOS app revenue" }).getByText("$22.00", { exact: true }).first();
    await expect(clientTotal).toHaveText("$80.11");
    await expect(appTotal).toBeVisible();
    const refreshed = await summary.textContent();
    const refresh = page.getByRole("button", { name: "Refresh records" });
    ledgerState = "unavailable";
    await action(refresh, "Keep the last successful payments snapshot if a refresh fails", () => refresh.click(), async () => {
      await expect(summary).toHaveText(`Refresh failed. ${refreshed}`);
      await expect(clientTotal).toHaveText("$80.11");
      await expect(appTotal).toBeVisible();
    }, ledgerPath);
    ledgerState = "updated";
    await action(refresh, "Refresh the client ledger without changing WaveOS app revenue", () => refresh.click(), async () => {
      await expect(summary).toHaveText(/^Last refreshed/);
      await expect(clientTotal).toHaveText("$92.13");
      await expect(appTotal).toBeVisible();
    }, ledgerPath);
  });

  test("Owner " + device + " document draft export, preview and reopen", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await capturePrint(page);
    await useFixture(page);
    const path = "/clients";
    const action = recordWorkflow("owner:" + device + ":document-draft:" + info.project.name, "owner", device, path);
    await page.goto(path);
    const open = page.getByRole("button", { name: /Prepare vendor or white-label documents/ });
    const recipient = page.getByRole("textbox", { name: "Recipient / vendor" });
    await action(open, "Open document draft tools", () => open.click(), () => expect(recipient).toBeVisible());
    await recipient.fill("Fixture vendor");
    const add = page.getByRole("button", { name: "Add service", exact: true });
    const description = page.getByRole("textbox", { name: "description 1" });
    await action(add, "Add a service line", () => add.click(), () => expect(description).toBeVisible());
    await description.fill("Synthetic design");
    await page.getByRole("spinbutton", { name: "quantity 1" }).fill("2");
    await page.getByRole("spinbutton", { name: "rate 1" }).fill("25");
    const preview = page.getByRole("button", { name: "Preview document", exact: true });
    await action(preview, "Preview totals and service", () => preview.click(), async () => {
      const content = page.frameLocator('iframe[title="Document preview"]');
      await expect(content.getByText("Synthetic design", { exact: true })).toBeVisible();
      await expect(content.getByText("$50.00", { exact: true }).last()).toBeVisible();
    });
    const save = page.getByRole("button", { name: "Save editable draft", exact: true });
    let saved = Buffer.alloc(0);
    await action(save, "Download the editable draft", async () => {
      const pending = page.waitForEvent("download");
      await save.click();
      const file = await pending;
      expect(file.suggestedFilename()).toMatch(/\.json$/);
      saved = readFileSync((await file.path())!);
    }, async () => expect(JSON.parse(saved.toString())).toMatchObject({
      recipient: "Fixture vendor", items: [{ description: "Synthetic design", quantity: "2", rate: "25" }],
    }));
    const reset = page.getByRole("button", { name: "Start new draft", exact: true });
    await action(reset, "Start a blank local draft", () => reset.click(), () => expect(recipient).toHaveValue(""));
    const fileInput = page.getByLabel("Open saved draft");
    await action(fileInput, "Restore the downloaded draft", () =>
      fileInput.setInputFiles({ name: "fixture-draft.json", mimeType: "application/json", buffer: saved }),
    () => expect(description).toHaveValue("Synthetic design"));
    const print = page.getByRole("button", { name: "Print draft / Save PDF", exact: true });
    await action(print, "Render the restored draft for print", () => print.click(), () =>
      expect(page.locator("body")).toHaveAttribute("data-audit-print", /Synthetic design/));
  });

  test("Media Manager " + device + " saves Brand Voice preferences across reload", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const path = "/brand-voice";
    const action = recordWorkflow("staff-media:" + device + ":brand-preferences:" + info.project.name, "staff-media", device, path);
    const step = async (number: number, label: string) => {
      if (device === "phone") await page.getByLabel("Brand voice section").selectOption(String(number));
      else await page.getByRole("button", { name: new RegExp(label + "$") }).click();
    };
    await page.goto(path);
    await expect(page.getByText("Teach WaveOS how your brand sounds.")).toBeVisible();
    await step(3, "Brand voice");
    const tone = page.getByRole("group", { name: "Tone traits — pick as many as fit" })
      .getByRole("button", { name: "Friendly", exact: true });
    await action(tone, "Select Friendly tone", () => tone.click(), () => expect(tone).toHaveAttribute("aria-pressed", "true"));
    await step(4, "Content preferences");
    const emoji = page.getByRole("group", { name: "Emoji usage" })
      .getByRole("button", { name: "None", exact: true });
    await action(emoji, "Select no emojis", () => emoji.click(), () => expect(emoji).toHaveAttribute("aria-pressed", "true"));
    const length = page.getByLabel("Caption length");
    await action(length, "Select long captions", () => length.selectOption("long"), () => expect(length).toHaveValue("long"));
    const primary = page.getByLabel("Primary language");
    await action(primary, "Select Spanish as the primary language", () => primary.selectOption("es"), () => expect(primary).toHaveValue("es"));
    const secondary = page.getByLabel("Secondary language (optional)");
    await action(secondary, "Select English as the secondary language", () => secondary.selectOption("en"), () => expect(secondary).toHaveValue("en"));
    const save = page.getByRole("button", { name: "Save", exact: true });
    await action(save, "Save the synthetic brand profile", () => save.click(), () =>
      expect(page.getByText("Saved.", { exact: true })).toBeVisible(), "/rest/v1/brand_profiles");
    await page.reload();
    await expect(page.getByText("Teach WaveOS how your brand sounds.")).toBeVisible();
    await step(4, "Content preferences");
    await expect(emoji).toHaveAttribute("aria-pressed", "true");
    await expect(length).toHaveValue("long");
    await expect(primary).toHaveValue("es");
    await expect(secondary).toHaveValue("en");
    await step(3, "Brand voice");
    await expect(tone).toHaveAttribute("aria-pressed", "true");
  });

  for (const [role, result, destination] of [
    ["owner", "scheduled", "/calendar"], ["staff-media", "in_review", "/approvals"],
  ] as const) {
    test(role + " " + device + " schedules through the composer and recovers from a rejected request", async ({ page, baseURL }, info) => {
      await page.setViewportSize({ width, height: 852 });
      await isolate(page, baseURL!);
      await useFixture(page, role, { controlAuditRecords: true, mediaDraft: true });
      const rpc = "/rest/v1/rpc/submit_content_for_approval";
      const submissions: unknown[] = [];
      await page.route(origin + rpc, async (route) => {
        submissions.push(route.request().postDataJSON());
        if (submissions.length === 1) {
          await route.fulfill({ status: 400, json: { message: "Fixture schedule temporarily unavailable" } });
        } else {
          await route.fulfill({ json: result });
        }
      });
      const path = "/create?id=" + auditDraftId;
      const action = recordWorkflow(role + ":" + device + ":schedule-draft:" + info.project.name, role, device, path);
      await page.goto(path);
      const checklist = page.locator("summary").filter({ hasText: "Publishing checklist" });
      await action(checklist, "Open the publishing checklist for a populated draft", () => checklist.click(), async () => {
        const details = page.locator("details").filter({ has: checklist });
        await expect(details).toHaveAttribute("open", "");
        for (const label of ["Caption written", "Media attached", "Platform selected", "Draft saved"]) {
          await expect(details.getByText(label, { exact: true }).locator("..").locator("svg")).toBeVisible();
        }
      });
      const date = page.locator("#post-publish-time");
      const schedule = page.getByRole("button", { name: device === "phone" ? "Schedule" : "Post later", exact: true });
      await date.fill("2000-01-01T12:00");
      await action(schedule, "Reject a time in the past", () => schedule.click(), async () => {
        await expect(page.getByText("Schedule time must be in the future", { exact: true })).toBeVisible();
        expect(submissions).toHaveLength(0);
      });
      const future = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString().slice(0, 16);
      await date.fill(future);
      await action(schedule, "Keep the composer and show a scheduling error", () => schedule.click(), async () => {
        await expect(page.getByText("Fixture schedule temporarily unavailable", { exact: true })).toBeVisible();
        await expect(page).toHaveURL(new RegExp("/create\\?id=" + auditDraftId));
        await expect(date).toHaveValue(future);
      }, rpc);
      await action(schedule, "Retry scheduling and open " + destination, () => schedule.click(), async () => {
        await expect(page).toHaveURL(new RegExp(destination + "(?:\\?|$)"));
        await expect(page.getByText(result === "in_review" ? /^Submitted for approval to schedule/ : /^Scheduled for/)).toBeVisible();
        expect(submissions).toHaveLength(2);
        expect(submissions[0]).toEqual(submissions[1]);
        expect(submissions[1]).toMatchObject({
          _content_id: auditDraftId,
          _requested_action: "schedule",
          _scheduled_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{3}Z$/),
        });
      }, rpc);
    });
  }

  for (const role of ["owner", "staff-media"] as const) {
    test(role + " " + device + " CRM contacts, notes and task persistence", async ({ page, baseURL }, info) => {
      await page.setViewportSize({ width, height: 852 });
      test.setTimeout(55000);
      await isolate(page, baseURL!);
      await useFixture(page, role, { controlAuditRecords: true });
      await page.goto("/crm");
      const account = page.getByRole("button", { name: new RegExp(auditAccountName) }).filter({ visible: true }).first();
      const drawer = page.locator("main aside").filter({ has: page.getByRole("heading", { name: auditAccountName }) });
      const action = recordWorkflow(role + ":" + device + ":asserted-crm:" + info.project.name, role, device, "/crm");
      const tab = (name: string) => drawer.getByRole("button", { name, exact: true });
      const open = async () => action(account, auditAccountName, () => account.click(), () => expect(drawer).toBeVisible());
      await open();

      await action(tab("Contacts"), "Contacts", () => tab("Contacts").click(), () =>
        expect(drawer.getByText("Sample Lead", { exact: true })).toBeVisible());
      const coordinator = drawer.getByRole("listitem").filter({ hasText: "Sample Coordinator" });
      await action(coordinator.getByRole("button", { name: "Make primary" }), "Make primary", () =>
        coordinator.getByRole("button", { name: "Make primary" }).click(), () =>
        expect(coordinator.getByText("Primary", { exact: true })).toBeVisible(), "/rest/v1/crm_contacts");
      await action(tab("Add contact"), "Add contact", () => tab("Add contact").click(), () =>
        expect(drawer.getByRole("textbox", { name: "First name" })).toBeVisible());
      await drawer.getByRole("textbox", { name: "First name" }).fill("Audit contact");
      await action(tab("Save contact"), "Save contact", () => tab("Save contact").click(), () =>
        expect(drawer.getByText("Audit contact", { exact: true })).toBeVisible(), "/rest/v1/crm_contacts");

      const note = "Fixture note verifies CRM state across a reload";
      await action(tab("Notes"), "Notes", () => tab("Notes").click(), () =>
        expect(drawer.getByText("Synthetic proposal notes")).toBeVisible());
      await drawer.getByPlaceholder("Add a private staff note…").fill(note);
      await action(tab("Add note"), "Add note", () => tab("Add note").click(), () =>
        expect(drawer.getByText(note, { exact: true })).toBeVisible(), "/rest/v1/crm_notes");

      await action(tab("Tasks"), "Tasks", () => tab("Tasks").click(), () =>
        expect(drawer.getByText("Review sample proposal")).toBeVisible());
      await drawer.getByPlaceholder("Call about proposal").fill("Audit follow-up");
      await action(tab("Add task"), "Add task", () => tab("Add task").click(), () =>
        expect(drawer.getByText("Audit follow-up", { exact: true })).toBeVisible(), "/rest/v1/crm_tasks");
      const task = drawer.getByRole("listitem").filter({ hasText: "Audit follow-up" }).getByRole("checkbox");
      await action(task, "Complete follow-up", () => task.click(), () => expect(task).toBeChecked(), "/rest/v1/crm_tasks");
      await page.reload();
      await open();
      await tab("Tasks").click();
      await expect(task).toBeChecked();
      await action(task, "Reopen follow-up", () => task.click(), () => expect(task).not.toBeChecked(), "/rest/v1/crm_tasks");
      await tab("Notes").click();
      await expect(drawer.getByText(note, { exact: true })).toBeVisible();
    });

    test(role + " " + device + " published post keeps or removes only the sample copy", async ({ page, baseURL }, info) => {
      test.setTimeout(55000);
      await page.setViewportSize({ width, height: 852 });
      let removedAt: string | null = null;
      let removalCalls = 0;
      await isolate(page, baseURL!, async (route) => {
        const request = route.request();
        const encoded = new URL(request.url()).pathname.slice("/_serverFn/".length);
        const handler = Buffer.from(encoded, "base64url").toString("utf8");
        if (handler.includes("listLivePosts_createServerFn_handler")) {
          await route.fulfill({ json: { result: liveLibraryFixture(removedAt) } });
          return true;
        }
        if (!handler.includes("removeLivePost_createServerFn_handler")) return false;
        const { data } = fromJSON(request.postDataJSON());
        expect(data).toMatchObject({
          accountId: "fixture-facebook-page", platform: "facebook", platformPostId: "fixture-published-post", confirmation: "REMOVE",
        });
        removalCalls++;
        removedAt = "2026-12-02T16:00:00Z";
        await route.fulfill({ json: { result: { key: auditLiveKey, removedAt } } });
        return true;
      });
      await useFixture(page, role);
      const path = "/social?view=live";
      const action = recordWorkflow(role + ":" + device + ":asserted-live:" + info.project.name, role, device, path);
      await page.goto(path);
      const card = page.getByRole("button", { name: /Open Facebook post/ });
      const filter = page.getByRole("combobox", { name: "Filter by platform" });
      await expect(card).toBeVisible();
      await action(filter, "Filter to Instagram", () => filter.selectOption("instagram"), () => expect(card).toHaveCount(0));
      await action(filter, "Filter to Facebook", () => filter.selectOption("facebook"), () => expect(card).toBeVisible());
      const dialog = page.getByRole("dialog", { name: "Facebook · " + auditLiveAccount });
      await action(card, "Open published post", () => card.click(), () => expect(dialog).toBeVisible());
      const removal = dialog.getByRole("button", { name: "Remove from Facebook", exact: true });
      const confirmation = dialog.getByRole("textbox", { name: /Type REMOVE/ });
      await action(removal, "Open removal confirmation", () => removal.click(), () => expect(confirmation).toBeVisible());
      await expect(removal).toBeDisabled();
      const keep = dialog.getByRole("button", { name: "Keep post", exact: true });
      await action(keep, "Keep post", () => keep.click(), () => expect(confirmation).toHaveCount(0));
      expect(removalCalls).toBe(0);
      await removal.click();
      await action(confirmation, "Type removal confirmation", () => confirmation.fill("REMOVE"), () => expect(removal).toBeEnabled());
      await action(removal, "Remove sample Facebook post", () => removal.click(), () =>
        expect(dialog.getByText("Removed from Facebook", { exact: true })).toBeVisible(), "removeLivePost");
      const close = dialog.getByRole("button", { name: "Close post", exact: true });
      await action(close, "Close post", () => close.click(), () => expect(dialog).toHaveCount(0));
      await page.reload();
      await card.click();
      await expect(dialog.getByText("Removed from Facebook", { exact: true })).toBeVisible();
      expect(removalCalls).toBe(1);
    });
  }
  test("owner " + device + " Story draft and unavailable cover recovery", async ({ page, baseURL }, info) => {
    test.setTimeout(55000);
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true, mediaDraft: true });
    const path = "/create?id=" + auditDraftId;
    const action = recordWorkflow("owner:" + device + ":asserted-cover:" + info.project.name, "owner", device, path);
    await page.goto(path);
    const story = page.getByRole("checkbox", { name: /Also publish to Story/ });
    const frame = page.getByRole("button", { name: "Choose frame", exact: true });
    await action(frame, "Choose frame with unavailable clip", () => frame.click(), () =>
      expect(page.getByText("The video preview couldn’t load.", { exact: true })).toBeVisible());
    await page.getByRole("dialog", { name: "Choose a video frame" }).getByRole("button", { name: "Close", exact: true }).click();
    const cover = page.getByRole("button", { name: "Upload cover", exact: true });
    const upload = page.getByRole("dialog", { name: "Upload a video cover" });
    await action(cover, "Upload cover", () => cover.click(), () => expect(upload).toBeVisible());
    const file = upload.getByLabel("Choose cover image");
    await action(file, "Preview a synthetic crop", () => file.setInputFiles({
      name: "sample.png", mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPqEAAAAASUVORK5CYII=", "base64"),
    }), () => expect(upload.getByRole("slider").first()).toBeVisible());
    await upload.getByRole("button", { name: "Close", exact: true }).click();
    await expect(upload).toHaveCount(0);
    await action(story, "Enable Story for the draft", () => story.click(), () => expect(story).toBeChecked());
    const save = page.getByRole("button", { name: /Save draft/i }).filter({ visible: true }).first();
    await action(save, "Save the Story selection in the fixture", () => save.click(), () =>
      expect(page.getByText(/Saved to this workspace/)).toBeVisible(), "/rest/v1/content_items");
    await page.reload();
    await expect(story).toBeChecked();
  });

  test("owner " + device + " saves an exact video frame and replaces it with a crop", async ({ page, baseURL }, info) => {
    test.setTimeout(55000);
    await page.setViewportSize({ width, height: 852 });
    const canDecode = await page.evaluate(() =>
      document.createElement("video").canPlayType('video/mp4; codecs="avc1.64001f"') !== "");
    test.skip(!canDecode, "This browser build does not include an H.264 decoder.");
    await isolate(page, baseURL!);
    const clip = readFileSync(new URL("./fixtures/control-audit-clip.mp4", import.meta.url));
    await useFixture(page, "owner", { controlAuditRecords: true, mediaDraft: true,
      videoSource: "data:video/mp4;base64," + clip.toString("base64") });
    const path = "/create?id=" + auditDraftId;
    const action = recordWorkflow("owner:" + device + ":asserted-filmstrip:" + info.project.name, "owner", device, path);
    await page.goto(path);
    const frame = page.getByRole("button", { name: "Choose frame", exact: true });
    const frameDialog = page.getByRole("dialog", { name: "Choose a video frame" });
    const filmstrip = frameDialog.locator('[aria-label="Video filmstrip"]');
    await action(frame, "Open the video filmstrip", () => frame.click(), () =>
      expect(filmstrip.getByRole("button")).toHaveCount(5));
    const middle = filmstrip.getByRole("button").nth(2);
    await action(middle, "Choose the middle frame", () => middle.click(), () =>
      expect(middle).toHaveAttribute("aria-pressed", "true"));
    const slider = frameDialog.getByRole("slider");
    const before = Number(await slider.inputValue());
    await action(slider, "Advance the frame by one millisecond", () => slider.press("ArrowRight"), () =>
      expect(slider).toHaveValue(String(before + 1)));
    const useFrame = frameDialog.getByRole("button", { name: "Use this frame", exact: true });
    const expected = "Selected frame at " + ((before + 1) / 1000).toFixed(3) + " s";
    await action(useFrame, "Use the exact frame", () => useFrame.click(), () => expect(page.getByText(expected)).toBeVisible());
    const save = page.getByRole("button", { name: /Save draft/i }).filter({ visible: true }).first();
    await save.click();
    await expect(page.getByText(/Saved to this workspace/)).toBeVisible();
    await page.reload();
    await expect(page.getByText(expected)).toBeVisible();

    const upload = page.getByRole("dialog", { name: "Upload a video cover" });
    await page.getByRole("button", { name: "Upload cover", exact: true }).click();
    await upload.getByLabel("Choose cover image").setInputFiles({
      name: "sample.png", mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPqEAAAAASUVORK5CYII=", "base64"),
    });
    const crop = upload.getByRole("slider", { name: /Crop left or right/ });
    await action(crop, "Adjust the horizontal crop", () => crop.press("ArrowRight"), () => expect(crop).toHaveValue("51"));
    const useCrop = upload.getByRole("button", { name: "Use cropped cover", exact: true });
    await action(useCrop, "Attach the cropped cover to the sample draft", () => useCrop.click(), () =>
      expect(page.getByText("Custom cover attached", { exact: true })).toBeVisible(), "/rest/v1/media_assets");
    const remove = page.getByRole("button", { name: "Remove cover", exact: true });
    await action(remove, "Remove the custom cover", () => remove.click(), () =>
      expect(page.getByText("Custom cover attached", { exact: true })).toHaveCount(0));
  });
}

test("Owner phone opens the exact outstanding invoice from Payments", async ({ page, baseURL }, info) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await isolate(page, baseURL!);
  await useFixture(page);
  await page.route(`${origin}/rest/v1/client_invoices**`, async (route) => {
    const fields = new URL(route.request().url()).searchParams.get("select");
    if (!fields?.includes("billing_month,paid_at")) return route.fallback();
    const sample = {
      id: routedInvoiceId, workspace_id: workspaceId, number: "INV-ROUTE-FIXTURE", status: "overdue",
      description: "Sample outstanding invoice", currency: "USD", amount_cents: 10000, amount_paid_cents: 0,
      issued_at: new Date().toISOString(), due_at: new Date().toISOString(),
    };
    await route.fulfill({ json: [sample] });
  });
  const path = "/payments";
  const action = recordWorkflow("owner:phone:payments-invoice:" + info.project.name, "owner", "phone", path);
  await page.goto(path);
  await expect(page.getByText(/Last refreshed/)).toBeVisible();
  const outstanding = page.getByRole("button", { name: "Outstanding", exact: true });
  const invoice = page.getByRole("link", { name: /INV-ROUTE-FIXTURE/ });
  await action(outstanding, "Show outstanding invoices", () => outstanding.click(), () => expect(invoice).toBeVisible());
  await action(invoice, "Open and focus the selected invoice", () => invoice.click(), async () => {
    await expect(page).toHaveURL(`/clients?client=${workspaceId}&invoice=${routedInvoiceId}`);
    await expect(page.locator(`#client-invoice-${routedInvoiceId}`)).toBeFocused();
  });
});
