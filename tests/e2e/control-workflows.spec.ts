import { appendFileSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { fromJSON } from "seroval";
import { unavailableAnalyticsSource } from "../../src/lib/analytics-transparency";
import { buildSocialPerformance } from "../../src/lib/social-performance";
import type { SocialMetricObservation } from "../../src/lib/social-metrics-contract";
import { auditAccountName, auditDraftId, auditLiveAccount, auditLiveKey, auditVideoId, liveLibraryFixture } from "./support/control-records";
import { contentId, origin, postTitle, projectId, routedInvoiceId, userId, workspaceId, useFixture } from "./support/waveos-fixture";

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
    const before = await target.evaluate((node) => {
      const form = node instanceof HTMLButtonElement && node.type === "submit" ? node.form : null;
      const formMarker = form?.getAttribute("data-waveos-control-source");
      const submission = formMarker ? "data-waveos-submit-" + crypto.randomUUID() : null;
      if (form && formMarker && submission) {
        form.addEventListener("submit", (event) => {
          if (event.submitter === node) document.documentElement.setAttribute(submission, formMarker);
        }, { capture: true, once: true });
      }
      return {
        markers: [node.getAttribute("data-waveos-control-callsite"), node.getAttribute("data-waveos-control-source")],
        nativeValue: node instanceof HTMLSelectElement ? node.value : null,
        submission,
      };
    });
    await act();
    await verify();
    const output = process.env.WAVEOS_CONTROL_LOG;
    if (output) {
      if (before.submission) {
        const formMarker = await target.page().evaluate((attribute) => {
          const marker = document.documentElement.getAttribute(attribute);
          document.documentElement.removeAttribute(attribute);
          return marker;
        }, before.submission).catch(() => null);
        before.markers.push(formMarker);
      }
      if (before.nativeValue !== null) {
        const optionMarker = await target.evaluate((node, previous) =>
          node instanceof HTMLSelectElement && node.value !== previous
            ? node.selectedOptions[0]?.getAttribute("data-waveos-control-source")
            : null, before.nativeValue, { timeout: 500 }).catch(() => null);
        before.markers.push(optionMarker ?? null);
      }
      const marker = before.markers.filter(Boolean).join(";");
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
  test("Media Manager " + device + " creates a folder and recovers a rejected media edit", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true, mediaDraft: true });
    let reject = true;
    await page.route(`${origin}/rest/v1/media_assets**`, async (route) => {
      if (!reject || route.request().method() !== "PATCH") return route.fallback();
      reject = false;
      await route.fulfill({ status: 400, json: { message: "Synthetic media edit failure" } });
    });
    const path = "/content";
    const action = recordWorkflow("staff-media:" + device + ":library-move:" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const folderName = "Synthetic media folder";
    const newFolder = page.getByRole("button", { name: "New folder", exact: true });
    const folderDialog = page.getByRole("dialog", { name: "New folder", exact: true });
    const folderInput = folderDialog.getByRole("textbox", { name: "Folder name" });
    await action(newFolder, "Open the folder form", () => newFolder.click(), () => expect(folderInput).toBeVisible());
    const create = folderDialog.getByRole("button", { name: "Create", exact: true });
    await expect(create).toBeDisabled();
    await action(folderInput, "Name the synthetic folder", () => folderInput.fill(folderName), () => expect(create).toBeEnabled());
    await action(create, "Create and persist the folder", () => create.click(), () => expect(folderDialog).toBeHidden(), "/rest/v1/media_folders");
    const media = page.getByRole("button", { name: /Fixture unavailable clip/ });
    const asset = page.getByRole("dialog", { name: "Fixture unavailable clip", exact: true });
    await action(media, "Open the sample media details", () => media.click(), () => expect(asset).toBeVisible());
    const folder = asset.getByRole("combobox", { name: "Folder", exact: true });
    await action(folder, "Move the media into the synthetic folder", () => folder.selectOption({ label: folderName }), () =>
      expect(folder.locator("option:checked")).toHaveText(folderName));
    const tag = asset.getByPlaceholder("Add tag…");
    await tag.fill("Audited asset");
    const add = asset.getByRole("button", { name: "Add", exact: true });
    const remove = asset.getByRole("button", { name: "Remove tag audited asset" });
    await action(add, "Add the normalized media tag", () => add.click(), () => expect(remove).toBeVisible());
    const save = asset.getByRole("button", { name: "Save", exact: true });
    await action(save, "Keep the folder and tags after a rejected save", () => save.click(), async () => {
      await expect(page.getByText("Couldn't save media changes. Try again.", { exact: true })).toBeVisible();
      await expect(folder.locator("option:checked")).toHaveText(folderName);
      await expect(remove).toBeVisible();
    }, "/rest/v1/media_assets");
    await action(save, "Retry the same media edit", () => save.click(), () => expect(asset).toBeHidden(), "/rest/v1/media_assets");
    await page.reload();
    await expect(media).toBeVisible();
    const sources = page.locator("summary").filter({ hasText: "Sources & folders" });
    const folderButton = page.getByRole("button", { name: folderName, exact: true });
    await action(sources, "Open the sources and folders list", () => sources.click(), () => expect(folderButton).toBeVisible());
    const root = page.getByRole("button", { name: "Uncategorized", exact: true });
    await action(root, "Hide the moved asset from Uncategorized", () => root.click(), () => expect(media).toHaveCount(0));
    await action(folderButton, "Find the moved asset in its new folder", () => folderButton.click(), () => expect(media).toBeVisible());
    const filter = page.getByRole("combobox", { name: "Filter by tag" });
    await expect(filter.getByRole("option", { name: "audited asset" })).toHaveCount(1);
    await filter.selectOption("audited asset");
    const photos = page.getByRole("button", { name: "Photos", exact: true });
    await action(photos, "Keep the selected tag clearable when Photos has no match", () => photos.click(), async () => {
      await expect(media).toHaveCount(0);
      await expect(filter).toHaveValue("audited asset");
    });
    await action(filter, "Clear a tag filter even with no matching assets", () => filter.selectOption(""), () => expect(filter).toHaveCount(0));
  });

  test("Owner " + device + " persists project details and milestone status changes", async ({ page, baseURL }, info) => {
    test.setTimeout(55_000);
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const path = "/projects";
    const action = recordWorkflow("owner:" + device + ":project-milestones:" + info.project.name, "owner", device, path);
    await page.goto(path);
    const open = page.getByRole("button", { name: /Fixture project/ });
    const name = page.getByPlaceholder("Project name", { exact: true });
    await action(open, "Open the existing project details", () => open.click(), () => expect(name).toHaveValue("Fixture project"));
    const status = page.getByRole("combobox", { name: "Project status", exact: true });
    await action(status, "Move the project into planning", () => status.selectOption("planning"), () => expect(status).toHaveValue("planning"), "/rest/v1/projects");
    const description = page.getByPlaceholder("Project description");
    await description.fill("Fixture project continuity notes");
    const eventDate = page.getByLabel(/Shoot \/ event date/);
    await action(eventDate, "Enter the shoot date", () => eventDate.fill("2027-02-03"), () => expect(eventDate).toHaveValue("2027-02-03"));
    const save = page.getByRole("button", { name: "Save details & back to project list", exact: true });
    await action(save, "Save dates and details and return to the list", () => save.click(), () => expect(open).toBeVisible(), "/rest/v1/projects");
    await open.click();
    const label = "Fixture review handoff";
    const milestones = page.locator("section").filter({ has: page.getByRole("heading", { name: "Milestones", exact: true }) });
    const titleInput = milestones.getByPlaceholder("Milestone title");
    const add = milestones.getByRole("button", { name: "Add", exact: true });
    await expect(add).toBeDisabled();
    await titleInput.fill(label);
    const row = milestones.getByRole("listitem").filter({ hasText: label });
    await action(add, "Create a project milestone", () => add.click(), () => expect(row).toBeVisible(), "/rest/v1/project_milestones");
    const milestoneStatus = row.getByRole("combobox", { name: `Status for ${label}` });
    await action(milestoneStatus, "Mark the new milestone done", () => milestoneStatus.selectOption("done"), () => expect(milestoneStatus).toHaveValue("done"), "/rest/v1/project_milestones");
    const active = row.getByRole("button", { name: "Active", exact: true });
    const inactive = row.getByRole("button", { name: "Inactive", exact: true });
    await action(active, "Deactivate only the new milestone", () => active.click(), () => expect(inactive).toBeVisible(), "/rest/v1/project_milestones");
    await page.reload();
    await open.click();
    await expect(status).toHaveValue("planning");
    await expect(description).toHaveValue("Fixture project continuity notes");
    await expect(eventDate).toHaveValue("2027-02-03");
    await expect(milestoneStatus).toHaveValue("done");
    await expect(inactive).toBeVisible();
  });

  test("Sales " + device + " previews, duplicates and archives only a synthetic Vision Studio copy", async ({ page, baseURL }, info) => {
    test.setTimeout(55_000);
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales", { controlAuditRecords: true });
    const path = "/vision-studio";
    const resource = "/rest/v1/vision_decks";
    const action = recordWorkflow("staff-sales:" + device + ":vision-studio-deck:" + info.project.name, "staff-sales", device, path);
    await page.goto(path);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const title = page.getByLabel("Internal title", { exact: true });
    const name = "Synthetic vision deck";
    await action(button("New vision deck"), "Create a private draft deck", () => button("New vision deck").click(), () =>
      expect(title).toHaveValue("Untitled vision deck"), resource);
    await expect(button("Save")).toBeDisabled();
    await action(title, "Edit the internal deck title", () => title.fill(name), () => expect(button("Save")).toBeEnabled());
    await page.getByLabel("Company name", { exact: true }).fill("Fixture prospect");
    await action(button("Save"), "Save the deck settings", () => button("Save").click(), () =>
      expect(page.getByText("Vision deck saved.", { exact: true })).toBeVisible(), resource);
    const close = button("Close presentation");
    await action(button("Preview"), "Open the local presentation", () => button("Preview").click(), () => expect(close).toBeVisible());
    const next = button("Next slide");
    const previous = button("Previous slide");
    await expect(previous).toBeDisabled();
    await action(next, "Advance to the next presentation slide", () => next.click(), () => expect(previous).toBeEnabled());
    await action(previous, "Return to the opening slide", () => previous.click(), () => expect(previous).toBeDisabled());
    await action(close, "Close the presentation and return to the saved editor", () => close.click(), () => expect(title).toHaveValue(name));
    const settings = page.getByRole("tab", { name: "Settings", exact: true });
    const duplicate = button("Duplicate deck");
    await action(settings, "Open the deck settings and actions", () => settings.click(), () => expect(duplicate).toBeVisible());
    await action(duplicate, "Create a separate copy from the saved deck", () => duplicate.click(), () =>
      expect(title).toHaveValue(name + " — Copy"), resource);
    await settings.click();
    const archive = button("Archive deck");
    await action(archive, "Archive only the synthetic duplicate", () => archive.click(), async () => {
      await expect(page.getByText("Vision deck archived.", { exact: true })).toBeVisible();
      await expect(title).toHaveValue(name);
    }, resource);
    await page.reload();
    await expect(title).toHaveValue(name);
    await expect(page.getByText(name + " — Copy", { exact: true })).toHaveCount(0);
  });

  test("Crew " + device + " restores a new Vision Board and reopens the saved storyboard", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-crew", { controlAuditRecords: true });
    const path = "/vision-board/new";
    const resource = "/rest/v1/production_vision_boards";
    const id = "00000000-0000-4000-8000-000000000082";
    let saved: Record<string, unknown> | null = null;
    await page.route(`${origin}${resource}**`, async (route) => {
      const method = route.request().method();
      if (method === "POST" || method === "PATCH") {
        saved = { ...route.request().postDataJSON(), id, public_token: "fixture-unused-storyboard-token", updated_at: "2026-12-07T16:00:00Z" };
      }
      const list = method === "GET" && !new URL(route.request().url()).searchParams.has("id");
      await route.fulfill({ json: list ? (saved ? [saved] : []) : saved });
    });
    const action = recordWorkflow("staff-crew:" + device + ":vision-board-draft:" + info.project.name, "staff-crew", device, path);
    const library = recordWorkflow("staff-crew:" + device + ":vision-board-library:" + info.project.name, "staff-crew", device, "/vision-board");
    await page.goto("/vision-board");
    const projectName = page.getByRole("textbox", { name: "Project name", exact: true });
    const openNew = page.getByRole("link", { name: "New storyboard", exact: true }).first();
    await library(openNew, "Open the storyboard editor from the library", () => openNew.click(), () =>
      expect(projectName).toHaveValue("Untitled production"));
    const title = page.getByLabel("Scene title", { exact: true });
    const deletePage = page.getByRole("button", { name: "Delete page", exact: true });
    await expect(deletePage).toBeDisabled();
    await action(projectName, "Name the new storyboard", () => projectName.fill("Fixture production board"), () =>
      expect(projectName).toHaveValue("Fixture production board"));
    await title.fill("Fixture opening");
    const duplicate = page.getByRole("button", { name: "Duplicate page", exact: true }).first();
    await action(duplicate, "Duplicate the opening scene", () => duplicate.click(), () => expect(title.nth(1)).toHaveValue("Fixture opening"));
    const add = page.getByRole("button", { name: "Add scene after this page", exact: true }).first();
    await action(add, "Insert a scene between the existing pages", () => add.click(), async () => {
      await expect(title).toHaveCount(3);
      await expect(title.nth(1)).toHaveValue("");
      await expect(title.nth(2)).toHaveValue("Fixture opening");
    });
    await title.nth(1).fill("Fixture close-up");
    await action(deletePage.nth(2), "Remove only the duplicated scene", () => deletePage.nth(2).click(), () => expect(title).toHaveCount(2));
    await page.reload();
    await expect(projectName).toHaveValue("Fixture production board");
    await expect(title.nth(1)).toHaveValue("Fixture close-up");
    const save = page.getByRole("button", { name: "Save draft", exact: true }).first();
    await action(save, "Save the storyboard as a private draft", () => save.click(), async () => {
      await expect(page).toHaveURL(`/vision-board/${id}`);
      await expect(title.nth(1)).toHaveValue("Fixture close-up");
      expect(saved).toMatchObject({ status: "draft", project_name: "Fixture production board" });
      await expect(page.getByRole("button", { name: "Share", exact: true }).first()).toBeDisabled();
    }, resource);
    await page.getByRole("link", { name: /All storyboards/ }).click();
    const drafts = page.getByRole("button", { name: "Drafts (1)", exact: true });
    const editBoard = page.getByRole("link", { name: "Edit board", exact: true });
    await library(drafts, "Filter the storyboard library to drafts", () => drafts.click(), () => expect(editBoard).toBeVisible());
    await library(editBoard, "Reopen the saved draft from the library", () => editBoard.click(), () =>
      expect(title.nth(1)).toHaveValue("Fixture close-up"));
    await page.getByRole("link", { name: /All storyboards/ }).click();
    await openNew.click();
    await expect(projectName).toHaveValue("Untitled production");
    await expect(title).toHaveCount(1);
  });

  test("Owner " + device + " saves client and CRM details and removes a delivery only after confirmation", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const path = `/clients?client=${workspaceId}`;
    const action = recordWorkflow("owner:" + device + ":client-detail:" + info.project.name, "owner", device, path);
    await page.goto(path);
    const client = page.getByRole("dialog").filter({ has: page.getByRole("navigation", { name: "Client actions" }) });
    const edit = client.getByRole("button", { name: "Edit info", exact: true });
    const phone = client.getByLabel("Business phone", { exact: true });
    await action(edit, "Open the linked CRM contact fields", () => edit.click(), () => expect(phone).toHaveValue("+12025550123"));
    const profileIndustry = client.getByLabel("Industry", { exact: true });
    await action(profileIndustry, "Change the client industry", () => profileIndustry.fill("Fixture production"), () =>
      expect(profileIndustry).toHaveValue("Fixture production"));
    const syntheticPhone = "+12025550142";
    await action(phone, "Change the linked phone number", () => phone.fill(syntheticPhone), () => expect(phone).toHaveValue(syntheticPhone));
    const contact = client.getByLabel("First name", { exact: true });
    await contact.fill("Updated sample");
    const name = client.getByLabel("Client / business name", { exact: true });
    await expect(name).toHaveValue("Fixture client");
    const save = client.getByRole("button", { name: "Save client info", exact: true });
    await action(save, "Save the workspace, linked CRM and primary contact", () => save.click(), () =>
      expect(page.getByText("Client information updated.", { exact: true })).toBeVisible(), "/rest/v1/crm_accounts");
    await page.reload();
    await expect(profileIndustry).toHaveValue("Fixture production");
    await expect(phone).toHaveValue(syntheticPhone);
    await expect(contact).toHaveValue("Updated sample");
    await expect(name).toHaveValue("Fixture client");
    await name.fill("Fixture client renamed on purpose");
    await action(save, "Apply an explicit client rename", () => save.click(), () =>
      expect(page.getByRole("dialog", { name: "Fixture client renamed on purpose", exact: true })).toBeVisible(),
    "/rest/v1/rpc/admin_update_workspace_name");
    const deliveries = client.getByRole("button", { name: "Deliverables", exact: true });
    const delivery = client.getByRole("listitem").filter({ hasText: "Sample approved media" });
    await action(deliveries, "Open the client's deliveries", async () => {
      if (device === "phone") {
        const notice = page.locator('[data-sonner-toast][data-type="success"]').filter({ hasText: "Client information updated." });
        await expect(notice).toBeVisible();
        await deliveries.evaluate((button) => button.closest(".overflow-y-auto")?.scrollTo(0, 0));
        await expect(notice).toHaveCSS("opacity", "1");
        const button = (await deliveries.boundingBox())!;
        const toast = (await notice.boundingBox())!;
        const top = Math.max(button.y, toast.y);
        const bottom = Math.min(button.y + button.height, toast.y + toast.height);
        expect(bottom).toBeGreaterThan(top);
        await page.mouse.click(button.x + button.width / 2, (top + bottom) / 2);
        await expect(deliveries).toHaveAttribute("aria-pressed", "true", { timeout: 800 });
        await expect(notice).toBeVisible();
        return;
      }
      await deliveries.click();
    }, () => expect(delivery).toBeVisible());
    await expect(delivery.getByRole("link", { name: "Open link" })).toHaveAttribute("href", "https://example.invalid/media");
    const invoices = client.getByRole("button", { name: "Invoices", exact: true });
    await action(invoices, "Switch the same client to Invoices", () => invoices.click(), async () => {
      await expect(invoices).toHaveAttribute("aria-pressed", "true");
      await expect(delivery).toHaveCount(0);
    });
    await action(deliveries, "Return from Invoices to the same client's delivery", () => deliveries.click(), () => expect(delivery).toBeVisible());
    const remove = delivery.getByRole("button", { name: "Remove delivery Sample approved media" });
    page.once("dialog", (dialog) => dialog.dismiss());
    await action(remove, "Cancel removal and keep the sample delivery", () => remove.click(), () => expect(delivery).toBeVisible());
    page.once("dialog", (dialog) => dialog.accept());
    await action(remove, "Confirm removal of the sample delivery", () => remove.click(), async () => {
      await expect(delivery).toHaveCount(0);
      await expect(client.getByText("No deliveries yet.")).toBeVisible();
    }, "/rest/v1/client_deliveries");
    await page.reload();
    await deliveries.click();
    await expect(client.getByText("No deliveries yet.")).toBeVisible();
  });

  test("Media Manager " + device + " cancels CRM edits and retries a rejected account save", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    let reject = true;
    await page.route(`${origin}/rest/v1/crm_accounts**`, async (route) => {
      if (route.request().method() !== "PATCH" || !reject) return route.fallback();
      reject = false;
      await route.fulfill({ status: 400, json: { message: "Fixture CRM temporarily unavailable" } });
    });
    const path = "/crm";
    const action = recordWorkflow("staff-media:" + device + ":crm-edit:" + info.project.name, "staff-media", device, path);
    const account = page.getByRole("button", { name: new RegExp(auditAccountName) }).filter({ visible: true }).first();
    const drawer = page.locator("main aside").filter({ has: page.getByRole("heading", { name: auditAccountName }) });
    const edit = drawer.getByRole("button", { name: "Edit account", exact: true });
    const industry = drawer.getByLabel("Industry", { exact: true });
    await page.goto(path);
    await account.click();
    await action(edit, "Open CRM account editing", () => edit.click(), () => expect(industry).toHaveValue("Creative services"));
    await industry.fill("Discarded value");
    const cancel = drawer.getByRole("button", { name: "Cancel editing", exact: true });
    await action(cancel, "Discard an unsaved edit", () => cancel.click(), () => expect(industry).toHaveCount(0));
    await edit.click();
    await expect(industry).toHaveValue("Creative services");
    await industry.fill("Fixture post production");
    const save = drawer.getByRole("button", { name: "Save changes", exact: true });
    await action(save, "Show the rejected CRM save and preserve the input", () => save.click(), async () => {
      await expect(page.getByText("Fixture CRM temporarily unavailable", { exact: true })).toBeVisible();
      await expect(industry).toHaveValue("Fixture post production");
    }, "/rest/v1/crm_accounts");
    await action(save, "Retry and save the same CRM account", () => save.click(), () =>
      expect(page.getByText("Account updated.", { exact: true })).toBeVisible(), "/rest/v1/crm_accounts");
    await page.reload();
    await account.click();
    await edit.click();
    await expect(industry).toHaveValue("Fixture post production");
  });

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
    const financialOverview = page.locator("section").filter({ has: page.getByRole("heading", { name: "Dream Wave client payments", exact: true }) });
    for (const name of ["Year", "All time", "Day", "Last 3 months"]) {
      const period = financialOverview.getByRole("button", { name: new RegExp("^" + name + "$", "i") });
      await action(period, "Select the client payments period " + name, () => period.click(), async () => {
        await expect(period).toHaveAttribute("aria-pressed", "true");
        await expect(financialOverview.getByRole("button", { pressed: true })).toHaveCount(1);
      });
    }
    const calculation = financialOverview.getByText("How these totals are calculated", { exact: true });
    await action(calculation, "Open the explanation for client payment totals", () => calculation.click(), () =>
      expect(financialOverview.getByText(/Net sales includes issued WaveOS invoices/)).toBeVisible());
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
    const professional = page.getByRole("group", { name: "Tone traits — pick as many as fit" })
      .getByRole("button", { name: "Professional", exact: true });
    await expect(professional).toHaveAttribute("aria-pressed", "true");
    await action(professional, "Remove Professional from the saved tone choices", () => professional.click(), () =>
      expect(professional).toHaveAttribute("aria-pressed", "false"));
    const tone = page.getByRole("group", { name: "Tone traits — pick as many as fit" })
      .getByRole("button", { name: "Friendly", exact: true });
    await action(tone, "Select Friendly tone", () => tone.click(), () => expect(tone).toHaveAttribute("aria-pressed", "true"));
    await step(4, "Content preferences");
    const hashtags = page.getByLabel("Default hashtags", { exact: true });
    await action(hashtags, "Set two default hashtags", () => hashtags.fill("#fixture #samplestudio"), () =>
      expect(hashtags).toHaveValue("#fixture #samplestudio"));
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
    await expect(hashtags).toHaveValue("#fixture #samplestudio");
    await expect(emoji).toHaveAttribute("aria-pressed", "true");
    await expect(length).toHaveValue("long");
    await expect(primary).toHaveValue("es");
    await expect(secondary).toHaveValue("en");
    await step(3, "Brand voice");
    await expect(tone).toHaveAttribute("aria-pressed", "true");
    await expect(professional).toHaveAttribute("aria-pressed", "false");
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
    const verticalCrop = upload.getByRole("slider", { name: /Crop up or down/ });
    await action(verticalCrop, "Adjust the vertical crop in the image preview", () => verticalCrop.press("ArrowRight"), async () => {
      await expect(verticalCrop).toHaveValue("51");
      await expect(upload.getByRole("img", { name: "Cropped cover preview" })).toHaveCSS("object-position", "51% 51%");
    });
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

for (const [device, width] of [["desktop", 1380], ["phone", 393]] as const) {
  test("Media Manager " + device + " keeps video edits and hands the clip to both post destinations", async ({ page, baseURL }, info) => {
    test.setTimeout(55_000);
    await page.setViewportSize({ width, height: 852 });
    const canDecode = await page.evaluate(() =>
      document.createElement("video").canPlayType('video/mp4; codecs="avc1.64001f"') !== "");
    test.skip(!canDecode, "This browser build does not include an H.264 decoder.");
    await isolate(page, baseURL!);
    const clip = readFileSync(new URL("./fixtures/control-audit-clip.mp4", import.meta.url));
    await useFixture(page, "staff-media", {
      controlAuditRecords: true,
      mediaDraft: true,
      videoSource: "data:video/mp4;base64," + clip.toString("base64"),
    });
    const path = "/video-maker";
    const action = recordWorkflow("media:" + device + ":video-edits:" + info.project.name, "staff-media", device, path);
    const library = page.getByRole("region", { name: device === "phone" ? "Choose a clip" : "Video library" });
    const asset = library.getByRole("button", { name: /Fixture playable clip/ });
    const tools = page.getByRole("region", { name: "Video Maker tools" }).filter({ visible: true });
    const tab = (name: string) => tools.getByRole(device === "phone" ? "tab" : "button", { name, exact: true });
    const text = tools.getByRole("textbox", { name: "On-screen text" });
    const save = tools.getByRole("button", { name: "Save changes" });
    await page.goto(path);
    await action(asset, "Select the library clip", () => asset.click(), () => expect(save).toBeDisabled());
    await action(tab("Text"), "Open the text editing tools", () => tab("Text").click(), () => expect(text).toBeVisible());
    const overlay = "Synthetic editorial headline";
    await action(text, "Set a headline on the video preview", () => text.fill(overlay), async () => {
      await expect(page.getByRole("region", { name: "Video preview" }).getByText(overlay, { exact: true })).toBeVisible();
      await expect(save).toBeEnabled();
    });
    const mute = tools.getByRole("button", { name: "Mute clip", exact: true });
    await action(tab("Sound"), "Open sound controls", () => tab("Sound").click(), () => expect(mute).toBeVisible());
    await action(mute, "Mute the clip", () => mute.click(), async () => {
      await expect(tools.getByRole("button", { name: "Muted", exact: true })).toBeVisible();
      await expect(tools.getByRole("slider")).toBeDisabled();
    });
    await action(save, "Save video edits", () => save.click(), async () => {
      await expect(page.locator("[data-sonner-toast]").getByText("Edit setup saved with this clip.")).toBeVisible();
      await expect(save).toBeDisabled();
    }, "/rest/v1/media_assets");
    await asset.click();
    await tab("Text").click();
    await expect(text).toHaveValue(overlay);
    await page.reload();
    await asset.click();
    await tab("Text").click();
    await expect(text).toHaveValue(overlay);
    await tab("Sound").click();
    await expect(tools.getByRole("button", { name: "Muted", exact: true })).toBeVisible();

    for (const destination of ["Feed", "Story"]) {
      const next = page.getByRole("button", { name: "Continue to " + destination, exact: true }).filter({ visible: true });
      await action(next, "Open Create Post for " + destination, () => next.click(), async () => {
        await expect(page).toHaveURL((url) => url.pathname === "/create" &&
          url.searchParams.get("media") === auditVideoId &&
          url.searchParams.get("destination") === destination.toLowerCase());
        await expect(page.getByRole("heading", { name: /^Create post$/i })).toBeVisible();
        await expect(page.getByText("Fixture playable clip", { exact: true }).filter({ visible: true }).first()).toBeVisible();
      });
      if (destination === "Feed") {
        await page.goBack();
        await asset.click();
      }
    }
  });
}

for (const [device, width] of [["desktop", 1380], ["phone", 393]] as const) {
  test("Owner " + device + " opens the scheduled post from Calendar and switches planning views", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { currentCalendar: true });
    const now = new Date();
    const previousMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1)
      .toLocaleDateString("en-US", { month: "long", year: "numeric" });
    const path = "/calendar";
    const action = recordWorkflow("owner:" + device + ":calendar-details:" + info.project.name, "owner", device, path);
    await page.goto(path);
    const event = page.getByRole("button", { name: new RegExp(postTitle) }).filter({ visible: true });
    const previous = page.getByRole("button", { name: "Previous month" });
    const next = page.getByRole("button", { name: "Next month" });
    await expect(event).toBeVisible();
    await action(previous, "View the previous calendar month", () => previous.click(), async () => {
      await expect(page.getByText(previousMonth, { exact: true }).first()).toBeVisible();
      await expect(event).toHaveCount(0);
    });
    await action(next, "Return to the month with the scheduled post", () => next.click(), () => expect(event).toBeVisible());
    const colors = page.getByRole("button", { name: "Colors", exact: true });
    const palette = page.getByRole("dialog", { name: "Calendar colors" });
    await action(colors, "Open Calendar colors", () => colors.click(), () =>
      expect(palette.getByRole("heading", { name: "Names and colors" })).toBeVisible());
    const dismiss = palette.getByRole("button", { name: "Close calendar colors" });
    await action(dismiss, "Close Calendar colors", () => dismiss.click(), () => expect(palette).toHaveCount(0));
    const ideas = page.getByRole("button", { name: "Ideas & strategy", exact: true });
    await action(ideas, "Switch to the monthly strategy planner", () => ideas.click(), () =>
      expect(page.getByRole("heading", { name: "Ideas & strategy", exact: true })).toBeVisible());
    const calendar = page.getByRole("button", { name: "Calendar", exact: true });
    await action(calendar, "Return to the calendar", () => calendar.click(), () => expect(event).toBeVisible());
    const details = page.getByRole("dialog", { name: "Scheduled post details" });
    await action(event, "Open details for the scheduled fixture", () => event.click(), async () => {
      await expect(details.getByRole("heading", { name: postTitle })).toBeVisible();
      await expect(details.getByText("Timezone: America/New_York", { exact: true })).toBeVisible();
    });
    const close = details.getByRole("button", { name: "Close details", exact: true });
    await action(close, "Dismiss the scheduled post details", () => close.click(), () => expect(details).toHaveCount(0));
    await event.click();
    const post = details.getByRole("link", { name: "Open post", exact: true });
    await action(post, "Open the matching scheduled post in Create Post", () => post.click(), () =>
      expect(page).toHaveURL((url) => url.pathname === "/create" && url.searchParams.get("id") === contentId));
  });
}

for (const [device, width] of [["desktop", 1380], ["phone", 393]] as const) {
  test("Sales " + device + " persists CRM contacts, private notes and follow-up tasks", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales", { controlAuditRecords: true });
    const primaryRpc = "/rest/v1/rpc/set_crm_primary_contact";
    let calls = 0;
    await page.route(origin + primaryRpc, (route) => {
      if (route.request().method() !== "POST" || ++calls > 1) return route.fallback();
      return route.fulfill({ status: 400, json: { message: "Synthetic primary contact change rejected" } });
    });
    const path = "/crm";
    const action = recordWorkflow("sales:" + device + ":crm-records:" + info.project.name, "staff-sales", device, path);
    await page.goto(path);
    const account = page.getByRole("button", { name: new RegExp(auditAccountName) }).filter({ visible: true }).first();
    const drawer = page.locator("main aside").filter({ has: page.getByRole("heading", { name: auditAccountName }) });
    const tab = (name: string) => drawer.getByRole("button", { name, exact: true });
    const addContact = tab("Add contact");
    const contactName = "Fixture Operations";
    const contact = drawer.getByRole("listitem").filter({ hasText: contactName });
    const primary = contact.getByText("Primary", { exact: true });
    await account.click();
    await action(tab("Contacts"), "Open the account contacts tab", () => tab("Contacts").click(), () => expect(addContact).toBeVisible());
    const firstName = drawer.getByLabel(/^First name/);
    await action(addContact, "Open the CRM contact form", () => addContact.click(), () => expect(firstName).toBeVisible());
    const saveContact = tab("Save contact");
    await expect(saveContact).toBeDisabled();
    await firstName.fill("Fixture");
    await drawer.getByLabel("Last name", { exact: true }).fill("Operations");
    await drawer.getByLabel("Job title", { exact: true }).fill("Coordinator");
    await drawer.getByLabel("Email", { exact: true }).fill("operations@example.invalid");
    await drawer.getByLabel("Phone", { exact: true }).fill("+12025550119");
    await action(saveContact, "Save a fictional account contact", () => saveContact.click(), async () => {
      await expect(contact.getByText("operations@example.invalid")).toBeVisible();
      await expect(contact.getByText("+12025550119")).toBeVisible();
    }, "/rest/v1/crm_contacts");
    const makePrimary = contact.getByRole("button", { name: "Make primary", exact: true });
    const originalPrimary = drawer.getByRole("listitem").filter({ hasText: "Sample Lead" }).getByText("Primary", { exact: true });
    await action(makePrimary, "Keep the original primary after a rejected switch", () => makePrimary.click(), async () => {
      await expect(page.getByText("Couldn't confirm the primary contact change. Try again.", { exact: true })).toBeVisible();
      await expect(originalPrimary).toBeVisible();
      await expect(drawer.getByText("Primary", { exact: true })).toHaveCount(1);
    }, primaryRpc);
    await page.reload();
    await account.click();
    await tab("Contacts").click();
    await expect(originalPrimary).toBeVisible();
    await action(makePrimary, "Retry and persist the new primary contact", () => makePrimary.click(), async () => {
      await expect(primary).toBeVisible();
      await expect(drawer.getByText("Primary", { exact: true })).toHaveCount(1);
    }, primaryRpc);
    expect(calls).toBe(2);

    const note = drawer.getByPlaceholder("Add a private staff note…");
    await action(tab("Notes"), "Open the private CRM notes tab", () => tab("Notes").click(), () => expect(note).toBeVisible());
    const noteContent = "Fixture private follow-up context";
    await note.fill(noteContent);
    await action(tab("Add note"), "Save the private note", () => tab("Add note").click(), () =>
      expect(drawer.getByText(noteContent, { exact: true })).toBeVisible(), "/rest/v1/crm_notes");

    const task = drawer.getByLabel(/^Task or follow-up/);
    await action(tab("Tasks"), "Open the CRM follow-up task tab", () => tab("Tasks").click(), () => expect(task).toBeVisible());
    const taskTitle = "Fixture confirm estimate";
    const taskItem = drawer.getByRole("listitem").filter({ hasText: taskTitle });
    const complete = taskItem.getByRole("checkbox");
    await task.fill(taskTitle);
    await drawer.getByRole("combobox", { name: "Priority", exact: true }).selectOption("high");
    await action(tab("Add task"), "Add a high-priority follow-up task", () => tab("Add task").click(), () =>
      expect(taskItem.getByText("high", { exact: false })).toBeVisible(), "/rest/v1/crm_tasks");
    await action(complete, "Complete the fictional follow-up task", () => complete.click(), () => expect(complete).toBeChecked(),
      "/rest/v1/crm_tasks");
    await page.reload();
    await account.click();
    await tab("Tasks").click();
    await expect(complete).toBeChecked();
    await tab("Notes").click();
    await expect(drawer.getByText(noteContent, { exact: true })).toBeVisible();
    await tab("Contacts").click();
    await expect(primary).toBeVisible();
  });
}

for (const [device, width] of [["desktop", 1380], ["phone", 393]] as const) {
  test("Media Manager " + device + " applies and resets Video Maker preview adjustments", async ({ page, baseURL }, info) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width, height: 852 });
    const canDecode = await page.evaluate(() =>
      document.createElement("video").canPlayType('video/mp4; codecs="avc1.64001f"') !== "");
    test.skip(!canDecode, "This browser build does not include an H.264 decoder.");
    await isolate(page, baseURL!);
    const clip = readFileSync(new URL("./fixtures/control-audit-clip.mp4", import.meta.url));
    await useFixture(page, "staff-media", {
      controlAuditRecords: true,
      mediaDraft: true,
      videoSource: "data:video/mp4;base64," + clip.toString("base64"),
    });
    const path = "/video-maker";
    const action = recordWorkflow("media:" + device + ":video-preview-adjustments:" + info.project.name, "staff-media", device, path);
    const library = page.getByRole("region", { name: device === "phone" ? "Choose a clip" : "Video library" });
    const asset = library.getByRole("button", { name: /Fixture playable clip/ });
    const tools = page.getByRole("region", { name: "Video Maker tools" }).filter({ visible: true });
    const tab = (name: string) => tools.getByRole(device === "phone" ? "tab" : "button", { name, exact: true });
    const button = (name: string | RegExp) => tools.getByRole("button", { name, exact: typeof name === "string" });
    const preview = page.getByRole("region", { name: "Video preview" });
    const video = preview.locator("video").filter({ visible: true });
    await page.goto(path);
    await asset.click();
    await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.readyState), { timeout: 20_000 }).toBeGreaterThan(0);
    await action(tab("Look"), "Open the video looks", () => tab("Look").click(), () => expect(button("Mono")).toBeVisible());
    await action(button("Mono"), "Apply a monochrome preview", () => button("Mono").click(), async () => {
      await expect(video).toHaveCSS("filter", /grayscale\(1\)/);
      await expect(tools.getByText("Unsaved edit setup.", { exact: true })).toBeVisible();
    });
    const save = button("Save changes");
    await action(save, "Save the look on its own", () => save.click(), () =>
      expect(tools.getByText("Edit setup saved with this clip.", { exact: true })).toBeVisible(), "/rest/v1/media_assets");
    await page.reload();
    await asset.click();
    await expect(video).toHaveCSS("filter", /grayscale\(1\)/);

    const speedTab = tab(device === "phone" ? "Speed" : "Trim");
    await speedTab.click();
    const faster = button("1.5×");
    await action(faster, "Increase playback speed to 1.5×", () => faster.click(), () =>
      expect(video).toHaveJSProperty("playbackRate", 1.5));
    const framing = tab(device === "phone" ? "Aspect" : "Size");
    await action(framing, "Open framing tools", () => framing.click(), () => expect(button("Fill screen")).toBeVisible());
    await action(button("Fill screen"), "Crop to fill the preview", () => button("Fill screen").click(), () =>
      expect(video).toHaveCSS("object-fit", "cover"));
    await action(button("Right"), "Rotate the preview clockwise", () => button("Right").click(), () =>
      expect(video).toHaveCSS("transform", "matrix(0, 1, -1, 0, 0, 0)"));
    await action(button("Left"), "Restore the original rotation", () => button("Left").click(), () =>
      expect(video).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)"));
    await action(button("Show full video"), "Restore the full frame while keeping the current playback speed", () => button("Show full video").click(), async () => {
      await expect(video).toHaveCSS("object-fit", "contain");
      await expect(video).toHaveJSProperty("playbackRate", 1.5);
    });
    const volume = tools.getByRole("slider", { name: /Volume/ });
    await action(tab("Sound"), "Open clip sound controls", () => tab("Sound").click(), () => expect(volume).toBeEnabled());
    await action(button("Mute clip"), "Mute the clip and disable volume adjustment", () => button("Mute clip").click(), async () => {
      await expect(video).toHaveJSProperty("muted", true);
      await expect(volume).toBeDisabled();
    });
    await action(button("Muted"), "Unmute the clip and restore the volume control", () => button("Muted").click(), async () => {
      await expect(video).toHaveJSProperty("muted", false);
      await expect(volume).toBeEnabled();
    });
    await action(volume, "Use the keyboard to lower preview volume by one step", () => volume.press("ArrowLeft"), () =>
      expect(video).toHaveJSProperty("volume", 0.95));

    await tab("Captions").click();
    const addCaption = button(device === "phone" ? "Add" : "Add caption");
    const caption = device === "phone" ? tools.getByPlaceholder("Caption text") : tools.getByRole("textbox", { name: /^Caption at/ });
    await action(addCaption, "Add a manual timed caption", () => addCaption.click(), () => expect(caption).toBeVisible());
    const captionText = "Synthetic timed caption";
    await action(caption, "Show the caption in the preview", () => caption.fill(captionText), () => expect(preview.getByText(captionText, { exact: true })).toBeVisible());
    const remove = button(device === "phone" ? "Delete caption" : "Remove caption");
    await action(remove, "Remove the caption from the preview", () => remove.click(), () => expect(preview.getByText(captionText, { exact: true })).toHaveCount(0));
    await tab("Trim").click();
    const reset = button(device === "phone" ? "Reset all" : "Reset");
    await action(reset, "Reset speed, framing and look together", () => reset.click(), async () => {
      await expect(video).toHaveJSProperty("playbackRate", 1);
      await expect(video).toHaveJSProperty("volume", 1);
      await expect(video).toHaveCSS("object-fit", "contain");
      await expect(video).not.toHaveCSS("filter", /grayscale/);
    });
  });
}

test.describe("CRM follow-up times outside UTC", () => {
  test.use({ timezoneId: "America/New_York" });

  for (const [device, width] of [["desktop", 1380], ["phone", 393]] as const) {
    test("Owner " + device + " saves linked client details and preserves the follow-up time", async ({ page, baseURL }, info) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: 852 });
      await isolate(page, baseURL!);
      await useFixture(page, "owner", { controlAuditRecords: true });
      const updates: Record<string, unknown>[] = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.origin === origin && url.pathname === "/rest/v1/crm_accounts" && request.method() === "PATCH") {
          updates.push(request.postDataJSON());
        }
      });
      const path = `/clients?client=${workspaceId}`;
      const action = recordWorkflow("owner:" + device + ":client-linked-fields:" + info.project.name, "owner", device, path);
      await page.goto(path);
      const client = page.getByRole("dialog").filter({ has: page.getByRole("navigation", { name: "Client actions" }) });
      await client.getByRole("button", { name: "Edit info", exact: true }).click();
      const values = {
        Website: "https://fixture.example.invalid",
        "Preferred contact method": "Video call",
        Address: "25 Fixture Avenue",
        "Address line 2": "Unit B",
        City: "Fixture City",
        State: "NY",
        "Postal code": "10006",
        Country: "US",
        "Lead source": "Fixture event",
        "Referral name": "Fixture Studio",
        "Interested services": "Design, Photography",
        "Estimated value ($)": "1250.75",
        "Next follow-up": "2027-02-11T13:25",
        "Job title": "Creative Lead",
        "Contact preference": "Email first",
      };
      for (const [label, value] of Object.entries(values)) {
        const field = client.getByLabel(label, { exact: true });
        await action(field, "Edit the client field " + label, () => field.fill(value), () => expect(field).toHaveValue(value));
      }
      const priority = client.getByLabel("Priority", { exact: true });
      await action(priority, "Set the linked CRM priority", () => priority.selectOption("urgent"), () => expect(priority).toHaveValue("urgent"));
      const save = client.getByRole("button", { name: "Save client info", exact: true });
      await action(save, "Save the updated client and linked CRM fields", () => save.click(), async () => {
        await expect(page.getByText("Client information updated.", { exact: true })).toBeVisible();
        expect(updates.at(-1)).toMatchObject({
          estimated_value_cents: 125075, next_follow_up_at: "2027-02-11T18:25:00.000Z",
          interested_services: ["Design", "Photography"], priority: "urgent",
        });
      }, "/rest/v1/crm_accounts");
      await page.reload();
      for (const [label, value] of Object.entries(values)) {
        await expect(client.getByLabel(label, { exact: true })).toHaveValue(value);
      }
      await expect(priority).toHaveValue("urgent");
      await client.getByLabel("City", { exact: true }).fill("Fixture City revised");
      await save.click();
      await expect(page.getByText("Client information updated.", { exact: true })).toBeVisible();
      expect(updates.at(-1)).not.toHaveProperty("next_follow_up_at");

      const crmPath = "/crm";
      const crmAction = recordWorkflow("owner:" + device + ":crm-follow-up:" + info.project.name, "owner", device, crmPath);
      const account = page.getByRole("button", { name: new RegExp(auditAccountName) }).filter({ visible: true }).first();
      await page.goto(crmPath);
      await account.click();
      const crm = page.locator("main aside").filter({ has: page.getByRole("heading", { name: auditAccountName }) });
      const editAccount = crm.getByRole("button", { name: "Edit account", exact: true });
      const saveAccount = crm.getByRole("button", { name: "Save changes", exact: true });
      const followUp = crm.locator('input[type="datetime-local"]');
      await editAccount.click();
      await expect(followUp).toHaveValue(values["Next follow-up"]);
      await crm.getByLabel("Industry", { exact: true }).fill("Synthetic CRM update");
      await saveAccount.click();
      await expect(editAccount).toBeVisible();
      expect(updates.at(-1)).not.toHaveProperty("next_follow_up_at");

      await editAccount.click();
      const summerFollowUp = "2027-07-15T13:25";
      await crmAction(followUp, "Edit the local follow-up time in CRM", () => followUp.fill(summerFollowUp), () =>
        expect(followUp).toHaveValue(summerFollowUp));
      await crmAction(saveAccount, "Save the summer follow-up with the correct UTC offset", () => saveAccount.click(), async () => {
        await expect(editAccount).toBeVisible();
        expect(updates.at(-1)).toHaveProperty("next_follow_up_at", "2027-07-15T17:25:00.000Z");
      }, "/rest/v1/crm_accounts");
      await page.reload();
      await account.click();
      await editAccount.click();
      await expect(followUp).toHaveValue(summerFollowUp);
      await followUp.fill("");
      await crmAction(saveAccount, "Clear the optional follow-up", () => saveAccount.click(), async () => {
        await expect(editAccount).toBeVisible();
        expect(updates.at(-1)).toHaveProperty("next_follow_up_at", null);
      }, "/rest/v1/crm_accounts");
    });
  }
});

for (const device of ["desktop", "phone"] as const) {
  test("Staff " + device + " Outlook routes stay gated without provider requests", async ({ page, baseURL }) => {
    test.setTimeout(50_000);
    if (device === "phone") await page.setViewportSize({ width: 393, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales");
    const requests: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (/^\/(?:functions\/v1\/outlook-|api\/outlook\/)/.test(pathname)) requests.push(pathname);
    });
    for (const path of ["/outlook", "/staff-email"]) {
      await page.goto(path, { waitUntil: "commit" });
      await expect(page).toHaveURL(/\/home$/);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await expect(page.getByRole("link", { name: /Outlook Calendar|Staff Email/ })).toHaveCount(0);
    }
    expect(requests).toEqual([]);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Crew " + device + " can edit their assigned project note with crew permissions", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    if (device === "phone") await page.setViewportSize({ width: 393, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-crew", { controlAuditRecords: true });
    const action = recordWorkflow("crew-project-note-" + device + "-" + info.project.name, "staff-crew", device, "/projects");
    const writes: Array<Record<string, unknown>> = [];
    page.on("request", (request) => {
      if (request.url().startsWith(origin + "/rest/v1/project_notes") && ["POST", "PATCH"].includes(request.method())) {
        writes.push(request.postDataJSON());
      }
    });
    await page.goto("/projects");
    const project = page.getByRole("button", { name: /Fixture project/ });
    const note = page.getByRole("textbox", { name: "Project note" });
    const add = page.getByRole("button", { name: "Add note", exact: true });
    const edit = page.getByRole("button", { name: "Edit note", exact: true });
    const cancel = page.getByRole("button", { name: "Cancel", exact: true });
    const save = page.getByRole("button", { name: "Save note", exact: true });
    const back = page.getByRole("button", { name: "Back to projects", exact: true });
    await action(project, "Open an assigned project", () => project.click(), () => expect(add).toBeVisible());
    await expect(page.getByRole("heading", { name: "Staff assignments" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Publish to client|Hide from client/ })).toHaveCount(0);
    await action(add, "Open the private project note editor", () => add.click(), () => expect(note).toBeFocused());
    await expect(page.getByLabel("Note visibility")).toHaveCount(0);
    await expect(save).toBeDisabled();
    await note.fill("Discarded synthetic note");
    await action(cancel, "Discard the unsaved note", () => cancel.click(), async () => {
      await expect(note).toBeHidden();
      expect(writes).toEqual([]);
    });
    await add.click();
    const original = "Synthetic crew lighting note";
    const updated = "Updated synthetic crew lighting note";
    await action(note, "Type a private project note", () => note.fill(original), () => expect(note).toHaveValue(original));
    await action(save, "Save a crew-only note", () => save.click(), async () => {
      await expect(page.getByText(original, { exact: true })).toBeVisible();
      expect(writes.at(-1)).toMatchObject({ body: original, visibility: "internal" });
    }, "/rest/v1/project_notes");
    await expect(page.getByRole("button", { name: "Delete note", exact: true })).toHaveCount(0);
    await action(edit, "Reopen the crew member’s own note", () => edit.click(), () => expect(note).toHaveValue(original));
    await note.fill(updated);
    await action(save, "Save the updated crew note", () => save.click(), async () => {
      await expect(page.getByText(updated, { exact: true })).toBeVisible();
      expect(writes.at(-1)).toMatchObject({ body: updated, visibility: "internal" });
    }, "/rest/v1/project_notes");
    await action(back, "Return to the assigned projects list", () => back.click(), () => expect(project).toBeVisible());
    await page.reload();
    await project.click();
    await expect(page.getByText(updated, { exact: true })).toBeVisible();
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Sales " + device + " handles duplicate lead confirmation and saves a new primary contact", async ({ page, baseURL }, info) => {
    test.setTimeout(70_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales", { controlAuditRecords: true });
    const duplicate = "/rest/v1/rpc/crm_find_duplicates";
    const createLead = "/rest/v1/rpc/create_crm_lead_with_contact";
    const newName = "Fixture independent storefront";
    const contactEmail = "lead-intake@example.invalid";
    const creates: Record<string, unknown>[] = [];
    const searches: Record<string, unknown>[] = [];
    await page.route(origin + duplicate, async (route) => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      searches.push(route.request().postDataJSON());
      await route.fulfill({ headers, json: [{ account_id: "fixture-existing-lead", business_name: "Fixture design agency" }] });
    });
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().split("?")[0] === origin + createLead) {
        creates.push(request.postDataJSON());
      }
    });
    const action = recordWorkflow("sales-lead-intake-" + device + "-" + info.project.name, "staff-sales", device, "/crm");
    await page.goto("/crm");
    const add = page.getByRole("button", { name: "Add lead", exact: true }).first();
    const form = page.locator("form").filter({ has: page.getByRole("heading", { name: "Add CRM lead" }) });
    const submit = form.getByRole("button", { name: "Add lead", exact: true });
    const cancel = form.getByRole("button", { name: "Cancel", exact: true });
    await action(add, "Open the CRM lead intake", () => add.click(), () => expect(submit).toBeDisabled());
    await action(cancel, "Close an empty lead without writing", () => cancel.click(), async () => {
      await expect(form).toBeHidden();
      expect(creates).toEqual([]);
    });
    await add.click();
    const fields = {
      "Business name": newName, Industry: "Retail", "Contact first name": "Audit", "Contact last name": "Sample",
      Email: contactEmail, Phone: "+12025550132", "Interested services": "Photography, Web",
      "Lead source": "Referral", "Estimated value ($)": "725", "Next follow-up": "2027-02-11T13:25",
    };
    for (const [name, value] of Object.entries(fields)) {
      const field = name === "Business name" || name === "Contact first name"
        ? form.getByRole("textbox", { name: new RegExp("^" + name) })
        : form.getByLabel(name, { exact: true });
      await action(field, "Enter the lead " + name, () => field.fill(value), () => expect(field).toHaveValue(value));
    }
    const priority = form.getByRole("combobox");
    await action(priority, "Flag the new lead as high priority", () => priority.selectOption("high"), () => expect(priority).toHaveValue("high"));
    const dismissed = page.waitForEvent("dialog").then(async (dialog) => {
      expect(dialog.message()).toMatch(/Possible duplicate: Fixture design agency/);
      await dialog.dismiss();
    });
    await action(submit, "Decline the duplicate confirmation and keep the draft", async () => {
      await submit.click();
      await dismissed;
    }, async () => {
      await expect(submit).toBeEnabled();
      await expect(form.getByLabel("Email", { exact: true })).toHaveValue(contactEmail);
      expect(creates).toEqual([]);
      expect(searches).toEqual([{ _email: contactEmail, _phone: "+12025550132", _business_name: newName }]);
    }, duplicate);
    const accepted = page.waitForEvent("dialog").then((dialog) => dialog.accept());
    const business = () => page.getByText(newName, { exact: true }).filter({ visible: true });
    await action(submit, "Accept the duplicate prompt and create the sample lead", async () => {
      await submit.click();
      await accepted;
    }, async () => {
      await expect(form).toBeHidden();
      await expect(business()).toBeVisible();
      expect(creates).toEqual([expect.objectContaining({
        _account_id: expect.any(String), _business_name: newName, _email: contactEmail, _estimated_value_cents: 72500,
        _interested_services: ["Photography", "Web"], _priority: "high", _first_name: "Audit", _last_name: "Sample",
      })]);
    }, createLead);
    await page.reload();
    await expect(business()).toBeVisible();
    const search = page.getByPlaceholder("Search business, contact, email or phone");
    await action(search, "Find the saved lead by its primary email", () => search.fill(contactEmail), async () => {
      await expect(business()).toBeVisible();
      await expect(page.getByText("Fixture design agency", { exact: true }).filter({ visible: true })).toHaveCount(0);
    });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " creates a filtered draft project from the archive view", async ({ page, baseURL }, info) => {
    test.setTimeout(55_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const path = "/projects?workspace=" + workspaceId;
    const action = recordWorkflow("narrow-project-" + device + "-" + info.project.name, "owner", device, path);
    const writes: Record<string, unknown>[] = [];
    page.on("request", (request) => {
      if (request.url().startsWith(origin + "/rest/v1/projects?") && request.method() === "POST") writes.push(request.postDataJSON());
    });
    await page.goto(path);
    const archive = page.getByRole("button", { name: "Show archived" });
    const showActive = page.getByRole("button", { name: "Show active" });
    const start = page.getByRole("button", { name: "New project", exact: true });
    const existing = page.getByRole("button", { name: /Fixture project/ });
    await expect(existing).toBeVisible();
    await action(archive, "Hide the existing active project in the archive view", () => archive.click(), async () => {
      await expect(showActive).toBeVisible();
      await expect(existing).toHaveCount(0);
    });
    const create = page.getByRole("button", { name: "Create project", exact: true });
    await action(start, "Open an empty project draft from the archive view", () => start.click(), () => expect(create).toBeDisabled());
    const nameInput = page.getByPlaceholder("Project name", { exact: true });
    const projectType = page.getByRole("combobox").filter({ has: page.getByRole("option", { name: "One time", exact: true }) });
    const client = page.getByRole("combobox").filter({ has: page.getByRole("option", { name: "No client account", exact: true }) });
    await expect(client).toHaveValue(workspaceId);
    const name = "Fixture campaign production";
    await action(nameInput, "Enter a name for the new project", () => nameInput.fill(name), () => expect(create).toBeEnabled());
    await action(projectType, "Choose Campaign as the project type", () => projectType.selectOption("campaign"), () => expect(projectType).toHaveValue("campaign"));
    await action(create, "Create only the private sample draft", () => create.click(), async () => {
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
      expect(writes).toEqual([expect.objectContaining({ name, project_type: "campaign", workspace_id: workspaceId })]);
    }, "/rest/v1/projects");
    await page.reload();
    await expect(page.getByRole("button", { name: new RegExp(name) })).toBeVisible();
    await expect(existing).toBeVisible();
  });

  test("Owner " + device + " updates only the recorded status of an external contract", async ({ page, baseURL }, info) => {
    test.setTimeout(50_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("narrow-contract-" + device + "-" + info.project.name, "owner", device, path);
    const changes: Record<string, unknown>[] = [];
    page.on("request", (request) => {
      if (request.url().startsWith(origin + "/rest/v1/client_contracts?") && request.method() === "PATCH") {
        const url = new URL(request.url());
        changes.push({ ...request.postDataJSON(), id: url.searchParams.get("id"), workspace: url.searchParams.get("workspace_id") });
      }
    });
    await page.goto(path);
    const contracts = page.getByRole("dialog").getByRole("button", { name: /^contracts$/i });
    const record = page.getByRole("listitem").filter({ hasText: "Sample agreement" });
    const status = record.getByRole("combobox");
    await action(contracts, "Open the client contract and read its current status", () => contracts.click(), () => expect(status).toHaveValue("sent"));
    await expect(record.getByRole("link", { name: "Open contract" })).toHaveAttribute("href", "https://example.invalid/agreement");
    await action(status, "Record a signature for the synthetic external contract", () => status.selectOption("signed"), async () => {
      await expect(status).toHaveValue("signed");
      expect(changes[0]).toMatchObject({ status: "signed", signed_at: expect.stringMatching(/^\d{4}-/), id: "eq.fixture-client-contract", workspace: "eq." + workspaceId });
    }, "/rest/v1/client_contracts");
    await page.reload();
    await contracts.click();
    await expect(status).toHaveValue("signed");
    await action(status, "Return to Sent and clear the recorded signature date", () => status.selectOption("sent"), async () => {
      await expect(status).toHaveValue("sent");
      expect(changes[1]).toMatchObject({ status: "sent", signed_at: null });
    }, "/rest/v1/client_contracts");
  });
}

test("Media Manager opens Analytics from the Overview performance Details link", async ({ page, baseURL }, info) => {
  await isolate(page, baseURL!);
  await useFixture(page, "staff-media", { mediaDraft: true, controlAuditRecords: true });
  await page.goto("/posts");
  await expect(page).toHaveURL(/\/home$/);
  const action = recordWorkflow("narrow-overview-details-" + info.project.name, "staff-media", "desktop", "/home");
  const details = page.getByRole("region", { name: "Last 30 days performance" }).getByRole("link", { name: "Details" });
  await action(details, "Open Analytics from the Overview performance card", () => details.click(), async () => {
    await expect(page).toHaveURL(/\/analytics$/);
    await expect(page.getByRole("heading", { name: "Analytics", exact: true })).toBeVisible();
  });
});

test("Media Manager applies and undoes the Behind the scenes template", async ({ page, baseURL }, info) => {
  await isolate(page, baseURL!);
  await useFixture(page, "staff-media", { controlAuditRecords: true });
  const path = "/creative-studio?photo=false";
  const action = recordWorkflow("narrow-studio-template-" + info.project.name, "staff-media", "desktop", path);
  await page.goto(path);
  const name = page.getByLabel("Design name", { exact: true });
  const template = page.getByRole("button", { name: "Use Behind the scenes template", exact: true });
  const undo = page.locator('button[aria-label="Undo"]').filter({ visible: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  await action(template, "Apply the Behind the scenes template to the canvas", () => template.click(), async () => {
    await expect(name).toHaveValue("Behind the scenes");
    await expect(undo).toBeEnabled();
  });
  await action(undo, "Undo the template document change", () => undo.click(), () => expect(redo).toBeEnabled());
});

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " switches campaign modes without losing the goal or audience", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const path = "/campaigns";
    const action = recordWorkflow("narrow-campaign-modes-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const setup = page.getByRole("region", { name: "Campaign setup" });
    const agent = setup.getByRole("button", { name: "Use my agent" });
    const manual = setup.getByRole("button", { name: "Build manually" });
    const audience = setup.getByLabel("Who should this reach?");
    const desktopGoal = page.getByRole("combobox", { name: "Primary goal", exact: true });
    await action(agent, "Enable the agent path in the same campaign", () => agent.click(), () => expect(agent).toHaveAttribute("aria-pressed", "true"));
    await action(audience, "Set a synthetic campaign audience", () => audience.fill("Local independent shops"), () => expect(audience).toHaveValue("Local independent shops"));
    if (device === "phone") {
      const leads = page.getByRole("button", { name: "Generate Leads", exact: true });
      const awareness = page.getByRole("button", { name: "Brand Awareness", exact: true });
      await leads.click();
      await action(awareness, "Change the campaign to Brand Awareness", () => awareness.click(), () => expect(awareness).toHaveAttribute("aria-pressed", "true"));
    } else {
      await desktopGoal.selectOption("awareness");
    }
    await action(manual, "Continue manually with the same audience and goal", () => manual.click(), async () => {
      await expect(manual).toHaveAttribute("aria-pressed", "true");
      await expect(agent).toHaveAttribute("aria-pressed", "false");
      await expect(audience).toHaveValue("Local independent shops");
      if (device === "phone") await expect(page.getByRole("button", { name: "Brand Awareness", exact: true })).toHaveAttribute("aria-pressed", "true");
      else await expect(desktopGoal).toHaveValue("awareness");
    });
  });
}

test("Media Manager switches the Analytics provider period back to Last month", async ({ page, baseURL }, info) => {
  let requests = 0;
  await isolate(page, baseURL!, async (route) => {
    const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
    const handler = Buffer.from(encoded, "base64url").toString("utf8");
    if (handler.includes("getSocialIntelligenceProfile_createServerFn_handler")) {
      await route.fulfill({ json: { result: { schemaAvailable: true, profile: null, snapshots: [] } } });
      return true;
    }
    if (!handler.includes("getZernioAnalytics_createServerFn_handler")) return false;
    requests++;
    const range = { requestedRangeStart: "2026-11-08", requestedRangeEnd: "2026-12-08" };
    await route.fulfill({ json: { result: {
      ...range,
      sources: (["organic", "external", "paid"] as const).map((key) => unavailableAnalyticsSource({
        key, ...range, availability: "not_synced", safeMessage: "No fixture provider profile is linked.",
      })),
      sync: { state: "profile_missing", message: "No fixture provider profile is linked.", lastSuccessAt: null, accounts: 0 },
    } } });
    return true;
  });
  await useFixture(page, "staff-media", { controlAuditRecords: true });
  const action = recordWorkflow("narrow-analytics-period-" + info.project.name, "staff-media", "desktop", "/analytics");
  await page.goto("/analytics");
  const period = page.getByRole("combobox", { name: /Performance period/ });
  await expect(period).toContainText("Last month");
  await expect.poll(() => requests).toBeGreaterThan(0);
  const before = requests;
  await period.click();
  const next = page.getByRole("option", { name: "Last 3 months", exact: true });
  await action(next, "Select a three-month Analytics period and query the fixture", () => next.click(), async () => {
    await expect(period).toContainText("Last 3 months");
    await expect.poll(() => requests).toBeGreaterThan(before);
  }, "getZernioAnalytics");
  await period.click();
  const month = page.getByRole("option", { name: "Last month", exact: true });
  await action(month, "Return to the month Analytics view", () => month.click(), () => expect(period).toContainText("Last month"));
});

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " preserves client intake through an error and an ambiguous CRM match", async ({ page, baseURL }, info) => {
    test.setTimeout(50_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const rpc = "/rest/v1/rpc/create_client_with_crm";
    const requests: Array<{ _workspace_id: string; _workspace: { name: string; slug: string }; _contact: { phone: string }; _match_id: string | null }> = [];
    const candidate = "fixture-first-crm-choice";
    let invitationRequests = 0;
    page.on("request", (request) => {
      if (request.url().startsWith(origin + "/rest/v1/rpc/create_invite")) invitationRequests++;
    });
    await page.route(origin + rpc, async (route) => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const payload = route.request().postDataJSON();
      requests.push(payload);
      if (requests.length === 1) return route.fulfill({ status: 503, headers, json: { message: "Fixture temporary error" } });
      if (payload._match_id === candidate) {
        return route.fulfill({ headers, json: { id: payload._workspace_id, name: payload._workspace.name, crm: "linked" } });
      }
      return route.fulfill({ headers, json: { candidates: [
        { id: candidate, name: "Fixture available lead", email: "available@example.invalid", selectable: true },
        { id: "fixture-already-linked", name: "Fixture linked lead", email: null, selectable: false },
      ] } });
    });
    await page.goto("/clients");
    const action = recordWorkflow("narrow-client-intake-" + device + "-" + info.project.name, "owner", device, "/clients");
    const open = page.getByRole("button", { name: "New client", exact: true });
    const dialog = page.getByRole("dialog", { name: "Onboard a new client" });
    const create = dialog.getByRole("button", { name: "Create without invite" });
    const send = dialog.getByRole("button", { name: "Create & send invite" });
    await action(open, "Open the empty client intake", () => open.click(), () => expect(create).toBeDisabled());
    const name = dialog.getByRole("textbox", { name: /^Client \/ brand name/ });
    const first = dialog.getByRole("textbox", { name: /^Contact first name/ });
    const last = dialog.getByRole("textbox", { name: /^Contact last name/ });
    const phone = dialog.getByRole("textbox", { name: /^Phone$/ });
    await action(name, "Enter the new client name", () => name.fill("Fixture client intake"), () => expect(name).toHaveValue("Fixture client intake"));
    await action(first, "Enter the primary contact first name", () => first.fill("Sample"), () => expect(first).toHaveValue("Sample"));
    await action(last, "Enter the primary contact last name", () => last.fill("Contact"), () => expect(last).toHaveValue("Contact"));
    await action(phone, "Reject a phone number that is too short", () => phone.fill("12"), () => expect(create).toBeDisabled());
    await action(phone, "Allow a valid phone number with no invitation email", () => phone.fill("+12025550163"), async () => {
      await expect(create).toBeEnabled();
      await expect(send).toBeDisabled();
    });
    await action(create, "Keep intake values visible after the synthetic save error", () => create.click(), async () => {
      await expect(dialog.getByText("The client and CRM record couldn’t be saved. Try again.", { exact: true })).toBeVisible();
      await expect(phone).toHaveValue("+12025550163");
    }, rpc);
    const match = dialog.getByRole("combobox", { name: "Matching CRM record", exact: true });
    await action(create, "Require a choice when the fixture returns ambiguous CRM matches", () => create.click(), async () => {
      await expect(match).toBeVisible();
      await expect(create).toBeDisabled();
      await expect(match.getByRole("option", { name: /Fixture linked lead/ })).toBeDisabled();
    }, rpc);
    await action(match, "Select the available matching CRM record", () => match.selectOption(candidate), () => expect(create).toBeEnabled());
    await action(create, "Save the match using the same workspace ID without sending an invite", () => create.click(), async () => {
      await expect(dialog).toBeHidden();
      await expect(page.getByText("Client saved. Linked to the existing CRM record.", { exact: true })).toBeVisible();
      expect(requests).toHaveLength(3);
      expect(new Set(requests.map((item) => item._workspace_id)).size).toBe(1);
      expect(requests.at(-1)).toMatchObject({
        _workspace: { name: "Fixture client intake", slug: "fixture-client-intake" },
        _contact: { phone: "+12025550163" }, _match_id: candidate,
      });
      expect(invitationRequests).toBe(0);
    }, rpc);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " creates and publishes only a synthetic client questionnaire", async ({ page, baseURL }, info) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const resource = "/rest/v1/client_forms";
    const mutations: { method: string; body: unknown; workspace: string | null }[] = [];
    let failPublish = true;
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      const method = request.method();
      if (["POST", "PATCH", "DELETE"].includes(method)) {
        mutations.push({ method, body: request.postDataJSON(), workspace: new URL(request.url()).searchParams.get("workspace_id") });
      }
      if (method === "PATCH" && failPublish) {
        failPublish = false;
        await route.fulfill({ status: 503, json: { message: "Synthetic form publication unavailable" } });
        return;
      }
      await route.fallback();
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-client-form-" + device + "-" + info.project.name, "owner", device, path);
    const openForms = async () => {
      await page.getByRole("dialog").getByRole("button", { name: /^documents$/i }).click();
      await page.getByRole("button", { name: "Forms", exact: true }).click();
    };
    await page.goto(path);
    await openForms();
    const title = "Synthetic production consent";
    const newForm = page.getByRole("button", { name: "New form", exact: true });
    const titleInput = page.getByPlaceholder("Form title");
    await action(newForm, "Open the client-bound questionnaire draft", () => newForm.click(), () => expect(titleInput).toBeVisible());
    await action(titleInput, "Name the draft questionnaire", () => titleInput.fill(title), () => expect(titleInput).toHaveValue(title));
    const description = page.getByPlaceholder("Short intro for the client (optional)");
    const due = page.getByLabel("Due date (optional)");
    const question = page.getByPlaceholder("Question 1");
    await action(description, "Set questionnaire instructions", () => description.fill("Synthetic approval exercise"), () => expect(description).toHaveValue("Synthetic approval exercise"));
    await action(due, "Set the questionnaire due date", () => due.fill("2027-02-25"), () => expect(due).toHaveValue("2027-02-25"));
    await action(question, "Write the approval question", () => question.fill("May this fixture be published?"), () => expect(question).toHaveValue("May this fixture be published?"));
    const type = page.locator("form").filter({ has: titleInput }).getByRole("combobox").first();
    await action(type, "Choose the Yes / no question type", () => type.selectOption("yes_no"), () => expect(type).toHaveValue("yes_no"));
    const add = page.getByRole("button", { name: "Add question", exact: true });
    await action(add, "Add a second question to the draft", () => add.click(), () => expect(page.getByPlaceholder("Question 2")).toBeVisible());
    const removeQuestion = page.getByRole("button", { name: "Remove question", exact: true }).nth(1);
    await action(removeQuestion, "Remove only the second question", () => removeQuestion.click(), () => expect(page.getByPlaceholder("Question 2")).toHaveCount(0));
    const save = page.getByRole("button", { name: "Create without sending" });
    const row = page.getByRole("listitem").filter({ hasText: title });
    const send = row.getByRole("button", { name: "Send form", exact: true });
    await action(save, "Save only a private draft in the selected client workspace", () => save.click(), async () => {
      await expect(row.getByText("draft", { exact: true })).toBeVisible();
      expect(mutations).toHaveLength(1);
      expect(mutations[0].body).toMatchObject({
        workspace_id: workspaceId, status: "draft", title, due_at: "2027-02-25T12:00:00.000Z",
        fields: [{ label: "May this fixture be published?", type: "yes_no" }],
      });
    }, resource);
    await page.reload();
    await openForms();
    await expect(row.getByText("1 question(s)", { exact: false })).toBeVisible();
    page.once("dialog", (dialog) => dialog.dismiss());
    await action(send, "Cancel publication and leave the draft private", () => send.click(), async () => {
      await expect(row.getByText("draft", { exact: true })).toBeVisible();
      expect(mutations).toHaveLength(1);
    });
    page.once("dialog", (dialog) => dialog.accept());
    await action(send, "Keep the draft available after failed publication", () => send.click(), async () => {
      await expect(page.getByText(/Synthetic form publication unavailable|Could not send the form/)).toBeVisible();
      await expect(row.getByText("draft", { exact: true })).toBeVisible();
      await expect(send).toBeEnabled();
    }, resource);
    page.once("dialog", (dialog) => dialog.accept());
    await action(send, "Publish the fixture to its own portal on retry", () => send.click(), async () => {
      await expect(row.getByText("sent", { exact: true })).toBeVisible();
      expect(mutations.at(-1)).toMatchObject({ method: "PATCH", workspace: "eq." + workspaceId, body: { status: "published" } });
    }, resource);
    const remove = row.getByRole("button", { name: "Remove form" });
    page.once("dialog", (dialog) => dialog.dismiss());
    await action(remove, "Cancel deletion and keep the sent sample", () => remove.click(), () => expect(row).toBeVisible());
    page.once("dialog", (dialog) => dialog.accept());
    await action(remove, "Remove the synthetic form from the same client workspace", () => remove.click(), async () => {
      await expect(row).toHaveCount(0);
      expect(mutations.at(-1)).toMatchObject({ method: "DELETE", workspace: "eq." + workspaceId });
    }, resource);
  });

  test("Owner " + device + " validates and downloads a synthetic private project file", async ({ page, baseURL, browserName }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const bucket = "private-project-files";
    const storage = "/storage/v1/object";
    const resource = storage + "/" + bucket;
    const binary = Buffer.from("%PDF-1.4\n% Synthetic production note\n%%EOF\n");
    const filename = "production-note.pdf";
    await page.addInitScript((uploadPrefix) => {
      const fetchRequest = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.startsWith(uploadPrefix) && init?.body instanceof FormData) {
          const file = Array.from(init.body.values()).find((value) => value instanceof File);
          if (file instanceof File) document.body.dataset.auditUploadBytes = await file.text();
        }
        return fetchRequest(input, init);
      };
    }, origin + resource + "/");
    let listUnavailable = true;
    const uploaded: Array<{ id: string; name: string }> = [];
    const signed: Array<{ path: string; expiresIn: number }> = [];
    await page.route(origin + storage + "/**", async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (pathname === storage + "/list/" + bucket) {
        expect(request.postDataJSON()).toMatchObject({ prefix: projectId, limit: 100 });
        if (listUnavailable) {
          return route.fulfill({ status: 503, headers, json: { message: "Synthetic file list unavailable" } });
        }
        return route.fulfill({ headers, json: uploaded });
      }
      if (pathname.startsWith(resource + "/") && request.method() === "POST") {
        expect(pathname).toContain("/" + projectId + "/");
        expect(request.headers()["x-upsert"]).toBe("false");
        const multipart = request.postDataBuffer();
        expect(multipart?.toString()).toContain('filename="' + filename + '"');
        if (browserName !== "webkit") expect(multipart?.includes(binary)).toBe(true);
        uploaded.push({ id: "fixture-private-project-file", name: decodeURIComponent(pathname.split("/").at(-1)!) });
        return route.fulfill({ headers, json: { Key: pathname.slice(storage.length + 1) } });
      }
      const signPath = storage + "/sign/" + bucket + "/" + projectId + "/";
      if (pathname.startsWith(signPath) && request.method() === "POST") {
        signed.push({ path: pathname, expiresIn: request.postDataJSON().expiresIn });
        return route.fulfill({ headers, json: { signedURL: pathname.slice("/storage/v1".length) + "?token=fictional" } });
      }
      if (pathname.startsWith(signPath) && request.method() === "GET") {
        return route.fulfill({ headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="' + filename + '"' }, body: binary });
      }
      await route.fallback();
    });
    const action = recordWorkflow("overnight-project-file-" + device + "-" + info.project.name, "owner", device, "/projects");
    await page.goto("/projects");
    const project = page.getByRole("button", { name: /Fixture project/ });
    await project.click();
    const retry = page.getByRole("button", { name: "Files couldn’t load. Try again" });
    await expect(retry).toBeVisible({ timeout: 18_000 });
    listUnavailable = false;
    await action(retry, "Recover a failed private file list", () => retry.click(), () => expect(page.getByText("No files yet.", { exact: true })).toBeVisible(), storage + "/list/" + bucket);
    const add = page.getByRole("button", { name: "Add PDF or Word document" });
    const choose = async (file: string, mimeType: string, buffer: Buffer) => {
      const chooser = page.waitForEvent("filechooser");
      await add.click();
      await (await chooser).setFiles({ name: file, mimeType, buffer });
    };
    await action(add, "Reject a file whose type is outside PDF or Word", () => choose("notes.txt", "text/plain", Buffer.from("synthetic")), async () => {
      await expect(page.getByText("Choose a PDF or Word document under 25 MB.", { exact: true })).toBeVisible();
      expect(uploaded).toEqual([]);
    });
    const file = page.getByRole("button", { name: filename, exact: true });
    await action(add, "Upload a PDF under the assigned project's private path", () => choose(filename, "application/pdf", binary), async () => {
      await expect(file).toBeVisible();
      await expect(page.locator("body")).toHaveAttribute("data-audit-upload-bytes", binary.toString());
      expect(uploaded[0]?.name).toMatch(/^[0-9a-f-]{36}_production-note\.pdf$/i);
    }, resource);
    await page.reload();
    await project.click();
    await expect(file).toBeVisible();
    const downloadAction = browserName === "webkit" ? "Open the signed PDF attachment response" : "Download and compare the fixture PDF";
    await action(file, downloadAction, async () => {
      if (browserName === "webkit") {
        // WebKit's intercepted attachment reaches the signed endpoint without
        // producing a Playwright download artifact in this harness.
        const attachment = page.waitForResponse((response) =>
          response.url().startsWith(origin + storage + "/sign/" + bucket + "/") && response.request().method() === "GET",
        );
        await file.click();
        const response = await attachment;
        expect(response.status()).toBe(200);
        expect(response.headers()["content-disposition"]).toBe('attachment; filename="' + filename + '"');
        return;
      }
      const download = page.waitForEvent("download", { timeout: 12_000 });
      await file.click();
      const result = await download;
      expect(result.suggestedFilename()).toBe(filename);
      expect(readFileSync((await result.path())!)).toEqual(binary);
    }, async () => {
      expect(signed).toEqual([{ path: storage + "/sign/" + bucket + "/" + projectId + "/" + uploaded[0].name, expiresIn: 60 }]);
    }, storage + "/sign/" + bucket);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " versions and restores a synthetic priced invoice template", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.addInitScript(() => {
      window.open = () => {
        let markup = "";
        return { opener: null, document: {
          write: (html: string) => { markup = html; },
          close: () => { document.body.dataset.auditPreview = new DOMParser().parseFromString(markup, "text/html").body.textContent ?? ""; },
        } } as unknown as Window;
      };
    });
    const path = "/templates";
    const resource = "/rest/v1/document_templates";
    const action = recordWorkflow("overnight-priced-items-" + device + "-" + info.project.name, "owner", device, path);
    const writes: Record<string, unknown>[] = [];
    page.on("request", (request) => {
      if (request.url().startsWith(origin + resource) && ["POST", "PATCH"].includes(request.method())) writes.push(request.postDataJSON());
    });
    await page.goto(path);
    const newTemplate = page.getByRole("button", { name: "New invoice item template" });
    const name = page.getByPlaceholder("Item collection name");
    const firstTitle = page.getByLabel("Item title", { exact: true }).first();
    const firstDescription = page.getByLabel("Item description", { exact: true }).first();
    const quantity = page.getByLabel("Qty", { exact: true }).first();
    const price = page.getByLabel("Price (USD)", { exact: true }).first();
    const label = "Synthetic production rates";
    await action(newTemplate, "Open the invoice item template editor", () => newTemplate.click(), () => expect(name).toBeVisible());
    await action(name, "Enter the invoice item collection name", () => name.fill(label), () => expect(name).toHaveValue(label));
    await action(firstTitle, "Name the first invoice item", () => firstTitle.fill("Sample planning"), () => expect(firstTitle).toHaveValue("Sample planning"));
    await action(firstDescription, "Describe the first invoice item", () => firstDescription.fill("Fictional creative briefing"), () => expect(firstDescription).toHaveValue("Fictional creative briefing"));
    await action(quantity, "Set two units of the first item", () => quantity.fill("2"), () => expect(quantity).toHaveValue("2"));
    await action(price, "Price the first item at $42.50", () => price.fill("42.50"), () => expect(page.getByText("Template total: $85.00")).toBeVisible());
    const add = page.getByRole("button", { name: /Add priced item/ });
    const titles = page.getByLabel("Item title", { exact: true });
    await action(add, "Add a new price row", () => add.click(), () => expect(titles).toHaveCount(2));
    const remove = page.getByRole("button", { name: "Remove", exact: true }).last();
    await action(remove, "Remove only the new price row", () => remove.click(), () => expect(titles).toHaveCount(1));
    const create = page.getByRole("button", { name: "Create priced items" });
    const row = page.getByRole("listitem").filter({ hasText: label });
    await action(create, "Save a version-one priced fixture with amounts in cents", () => create.click(), async () => {
      await expect(row.getByText("v1")).toBeVisible();
      expect(writes[0]).toMatchObject({ kind: "invoice", name: label, body: {
        items: [{ title: "Sample planning", description: "Fictional creative briefing", quantity: 2, unitCents: 4250 }],
      } });
    }, resource);
    const preview = row.getByRole("button", { name: "Preview" });
    await action(preview, "Render the priced preview with the calculated amount", () => preview.click(), async () => {
      await expect(page.locator("body")).toHaveAttribute("data-audit-preview", /Fictional creative briefing.*\$85\.00/s);
    });
    const edit = row.getByRole("button", { name: "Edit", exact: true });
    await action(edit, "Reopen the saved template with its exact unit price", () => edit.click(), () => expect(price).toHaveValue("42.50"));
    await price.fill("50.00");
    const save = page.getByRole("button", { name: "Save as version 2" });
    await action(save, "Save the updated template version", () => save.click(), async () => {
      await expect(row.getByText("v2")).toBeVisible();
      expect(writes.at(-1)).toMatchObject({ version: 2, body: { items: [{ unitCents: 5000 }] } });
    }, resource);
    const archive = row.getByRole("button", { name: "Archive" });
    await action(archive, "Hide the fixture from active templates", () => archive.click(), () => expect(row).toHaveCount(0), resource);
    const archived = page.getByRole("checkbox", { name: "Show archived" });
    await action(archived, "Reveal the archived fixture and retain version two", () => archived.check(), () => expect(row.getByText("archived", { exact: true })).toBeVisible());
    const restore = row.getByRole("button", { name: "Restore" });
    await action(restore, "Restore the archived fixture", () => restore.click(), () => expect(archive).toBeVisible(), resource);
    await page.reload();
    await expect(row.getByText("v2")).toBeVisible();
  });

  test("Owner " + device + " creates a synthetic approval request and saves a staff-only note", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const rpc = "/rest/v1/rpc/phase4_create_request";
    const endpoint = "/rest/v1/client_requests";
    let records: Record<string, unknown>[] = [];
    let emailRequestCount = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname === "/functions/v1/transactional-email") emailRequestCount++;
    });
    await page.route(origin + rpc, async (route) => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const data = route.request().postDataJSON();
      expect(data).toMatchObject({ _workspace_id: workspaceId, _request_type: "decision" });
      records = [{
        id: "fixture-decision-request", title: data._title, description: data._description,
        due_at: data._due_at, request_type: data._request_type, decision: "pending",
      }];
      await route.fulfill({ headers, json: null });
    });
    await page.route(origin + endpoint + "**", async (route) => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      await route.fulfill({ headers, json: records });
    });
    const path = "/approvals";
    const action = recordWorkflow("overnight-request-note-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const clientCenter = page.getByRole("button", { name: "Client center", exact: true });
    const newRequest = page.getByRole("button", { name: "New request", exact: true });
    await action(clientCenter, "Open the client request center from Approvals", () => clientCenter.click(), () => expect(newRequest).toBeVisible());
    const create = page.getByRole("button", { name: "Create request", exact: true });
    await action(newRequest, "Open the staff request form", () => newRequest.click(), () => expect(create).toBeDisabled());
    const title = "Fixture decision request";
    const titleInput = page.getByPlaceholder("What needs approval?");
    const instructions = page.getByPlaceholder("Instructions for the client");
    const type = page.locator("form").filter({ has: titleInput }).getByRole("combobox");
    const due = page.locator('input[type="datetime-local"]').filter({ visible: true });
    await action(titleInput, "Enter the synthetic request title", () => titleInput.fill(title), () => expect(create).toBeEnabled());
    await action(instructions, "Enter the visible instructions", () => instructions.fill("Choose an example format."), () => expect(instructions).toHaveValue("Choose an example format."));
    await action(type, "Request a decision", () => type.selectOption("decision"), () => expect(type).toHaveValue("decision"));
    await action(due, "Set the synthetic request due date", () => due.fill("2027-02-25T13:30"), () => expect(due).toHaveValue("2027-02-25T13:30"));
    const heading = page.getByRole("heading", { name: title, exact: true });
    await action(create, "Create a fixture request in the selected workspace", () => create.click(), () => expect(heading).toBeVisible(), rpc);
    const internal = page.getByPlaceholder("Staff-only note");
    const note = "Private fixture production note";
    await action(internal, "Enter an internal note without changing the client instructions", () => internal.fill(note), () => expect(internal).toHaveValue(note));
    const addNote = page.getByRole("button", { name: "Add", exact: true });
    await action(addNote, "Save the staff-only note for the selected request", () => addNote.click(), () => expect(page.getByText(note, { exact: true })).toBeVisible(), "/rest/v1/client_request_internal_notes");
    await page.reload();
    await clientCenter.click();
    await expect(heading).toBeVisible();
    await expect(page.getByText("Choose an example format.", { exact: true })).toBeVisible();
    await expect(page.getByText(note, { exact: true })).toBeVisible();
    expect(emailRequestCount).toBe(0);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Sales " + device + " persists a Vision Studio reference and keeps prospect email outside the preview", async ({ page, baseURL }, info) => {
    test.setTimeout(58_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales", { controlAuditRecords: true });
    const path = "/vision-studio";
    const table = "/rest/v1/vision_decks";
    const action = recordWorkflow("overnight-vision-reference-" + device + "-" + info.project.name, "staff-sales", device, path);
    const updates: Record<string, unknown>[] = [];
    page.on("request", (request) => {
      if (request.url().startsWith(origin + table + "?") && request.method() === "PATCH") updates.push(request.postDataJSON());
    });
    await page.goto(path);
    const open = page.getByRole("button", { name: "New vision deck", exact: true });
    const title = page.getByLabel("Internal title", { exact: true });
    const email = page.getByRole("textbox", { name: /^Prospect email/ });
    const headline = page.getByRole("textbox", { name: "Headline", exact: true });
    const supporting = page.getByRole("textbox", { name: "Supporting statement", exact: true });
    const name = "Fixture reference deck";
    const headlineValue = "A synthetic spring campaign";
    await open.click();
    await title.fill(name);
    await action(email, "Set the internal-only prospect email", () => email.fill("prospect@example.invalid"), () => expect(email).toHaveValue("prospect@example.invalid"));
    await action(headline, "Set the opening slide headline", () => headline.fill(headlineValue), () => expect(headline).toHaveValue(headlineValue));
    await action(supporting, "Set the opening slide supporting statement", () => supporting.fill("Synthetic supporting statement"), () => expect(supporting).toHaveValue("Synthetic supporting statement"));
    const direction = page.getByRole("button", { name: /^Creative direction/ });
    const add = page.getByRole("button", { name: "Add reference", exact: true });
    await action(direction, "Expand Creative direction", () => direction.click(), () => expect(add).toBeVisible());
    const label = page.getByPlaceholder("Reference label");
    await action(add, "Add one creative reference", () => add.click(), () => expect(label).toHaveCount(1));
    const kind = page.getByRole("combobox").filter({ has: page.getByRole("option", { name: "Image", exact: true }) });
    await action(kind, "Switch the reference to Link", () => kind.selectOption("link"), () => expect(kind).toHaveValue("link"));
    await action(label, "Label the synthetic creative reference", () => label.fill("Example visual guide"), () => expect(label).toHaveValue("Example visual guide"));
    const url = page.getByPlaceholder("https://…", { exact: true }).filter({ visible: true });
    await action(url, "Enter a fixture-only reference URL", () => url.fill("https://example.invalid/visual-guide"), () => expect(url).toHaveValue("https://example.invalid/visual-guide"));
    const notes = page.getByPlaceholder("Why this reference matters…");
    await action(notes, "Describe why the reference matters", () => notes.fill("Fixture production reference"), () => expect(notes).toHaveValue("Fixture production reference"));
    await add.click();
    const remove = page.getByRole("button", { name: "Remove reference", exact: true }).last();
    await action(remove, "Remove only the second added reference", () => remove.click(), () => expect(label).toHaveCount(1));
    const save = page.getByRole("button", { name: "Save", exact: true });
    await action(save, "Persist the opening and single synthetic reference to the draft", () => save.click(), async () => {
      await expect(page.getByText("Vision deck saved.", { exact: true })).toBeVisible();
      expect(updates.at(-1)).toMatchObject({
        prospect_email: "prospect@example.invalid",
        content: {
          cover: { headline: headlineValue, subhead: "Synthetic supporting statement" },
          direction: { references: [{ kind: "link", label: "Example visual guide", url: "https://example.invalid/visual-guide", note: "Fixture production reference" }] },
        },
      });
    }, table);
    const preview = page.getByRole("button", { name: "Preview", exact: true });
    const stage = page.locator(".vision-stage");
    await action(preview, "Preview the saved opening and keep the contact email out of the presentation", () => preview.click(), async () => {
      await expect(stage.getByText(headlineValue, { exact: true })).toBeVisible();
      await expect(stage.getByText("prospect@example.invalid", { exact: true })).toHaveCount(0);
    });
    await page.reload();
    await page.getByRole("button", { name: new RegExp(name) }).click();
    await direction.click();
    await expect(label).toHaveValue("Example visual guide");
    await expect(kind).toHaveValue("link");
  });

  test("Client " + device + " responds to a synthetic request without staff controls", async ({ page, baseURL }, info) => {
    test.setTimeout(48_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "client", { controlAuditRecords: true });
    const read = "/rest/v1/client_requests";
    const response = "/rest/v1/rpc/phase4_respond_to_request";
    const title = "Fixture client decision";
    const row = { id: "fixture-client-request-response", title, request_type: "decision", decision: "pending", response_note: "" };
    const calls: Record<string, unknown>[] = [];
    let noteReads = 0;
    page.on("request", (request) => {
      if (request.url().startsWith(origin + "/rest/v1/client_request_internal_notes")) noteReads++;
    });
    await page.route(origin + read + "**", async (route) => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      expect(new URL(route.request().url()).searchParams.get("workspace_id")).toBe("eq." + workspaceId);
      await route.fulfill({ headers, json: [row] });
    });
    await page.route(origin + response, async (route) => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const body = route.request().postDataJSON();
      calls.push(body);
      row.decision = body._decision;
      row.response_note = body._response_note;
      await route.fulfill({ headers, json: null });
    });
    const action = recordWorkflow("overnight-client-request-response-" + device + "-" + info.project.name, "client", device, "/approvals");
    await page.goto("/approvals");
    const panel = page.getByRole("button", { name: "Client center", exact: true });
    const request = page.getByRole("heading", { name: title });
    await action(panel, "Open the client's own pending request", () => panel.click(), () => expect(request).toBeVisible());
    const feedback = page.getByPlaceholder("Add feedback");
    const note = "Use the example outline.";
    await expect(page.getByRole("button", { name: "New request", exact: true })).toHaveCount(0);
    await expect(page.getByPlaceholder("Staff-only note")).toHaveCount(0);
    await action(feedback, "Enter the client response", () => feedback.fill(note), () => expect(feedback).toHaveValue(note));
    const choose = page.getByRole("button", { name: "changes requested", exact: true });
    await action(choose, "Request changes for this pending fixture and preserve the note", () => choose.click(), async () => {
      await expect(page.getByText("Response: " + note, { exact: true })).toBeVisible();
      expect(calls).toEqual([{ _request_id: row.id, _decision: "changes_requested", _response_note: note }]);
      await expect(feedback).toHaveCount(0);
    }, response);
    await page.reload();
    await panel.click();
    await expect(page.getByText("Response: " + note, { exact: true })).toBeVisible();
    expect(noteReads).toBe(0);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Staff " + device + " recovers a synthetic Agent profile save and switches profiles safely", async ({ page, baseURL }, info) => {
    test.setTimeout(62_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    const { switchProfile } = await useFixture(page, "staff-media");
    const path = "/my-agent";
    const resource = "/rest/v1/workflow_drafts";
    const writes: Record<string, unknown>[] = [];
    let rejectSave = true;
    await page.route(origin + resource + "**", async (route) => {
      if (route.request().method() === "POST") {
        writes.push(route.request().postDataJSON());
        if (rejectSave) {
          rejectSave = false;
          return route.fulfill({ status: 503, json: { message: "Synthetic Agent save unavailable" } });
        }
      }
      await route.fallback();
    });
    const action = recordWorkflow("overnight-agent-profile-" + device + "-" + info.project.name, "staff-media", device, path);
    const profile = page.getByText("Agent profile", { exact: true });
    const goals = page.getByLabel("Goals", { exact: true });
    const preferences = page.getByLabel("Working preferences", { exact: true });
    const save = page.getByRole("button", { name: "Save agent profile", exact: true });
    await page.goto(path);
    await action(profile, "Open the active Agent profile", () => profile.click(), () => expect(goals).toBeEditable());
    const original = "Synthetic campaign pacing";
    const style = "Brief and measured";
    await action(goals, "Enter the first profile's private goals", () => goals.fill(original), () => expect(goals).toHaveValue(original));
    await action(preferences, "Enter the working preferences", () => preferences.fill(style), () => expect(preferences).toHaveValue(style));
    await action(save, "Retain the draft when the synthetic profile save fails", () => save.click(), async () => {
      await expect(page.getByText("Could not save your agent profile. Try again.", { exact: true })).toBeVisible();
      await expect(goals).toHaveValue(original);
      await expect(preferences).toHaveValue(style);
    }, resource);
    await action(save, "Save the same private profile on retry", () => save.click(), () =>
      expect(page.getByText("Agent profile saved.", { exact: true })).toBeVisible(), resource);
    expect(writes[0]).toEqual(writes[1]);
    const firstUser = writes[1].user_id;
    expect(firstUser).toEqual(expect.any(String));
    const secondUser = "00000000-0000-4000-8000-000000000042";
    await switchProfile(secondUser);
    await profile.click();
    await expect(goals).toHaveValue("");
    await expect(preferences).toHaveValue("");
    await goals.fill("Second synthetic profile");
    await action(save, "Persist the second profile under its own identity", () => save.click(), async () => {
      await expect(page.getByText("Agent profile saved.", { exact: true })).toBeVisible();
      expect(writes.at(-1)).toMatchObject({ user_id: secondUser, payload: { goals: "Second synthetic profile" } });
    }, resource);
    await switchProfile(String(firstUser));
    await profile.click();
    await expect(goals).toHaveValue(original);
    await expect(preferences).toHaveValue(style);
  });

  test("Owner " + device + " completes synthetic brand onboarding after a recoverable error", async ({ page, baseURL }, info) => {
    test.setTimeout(58_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner");
    const path = "/onboarding";
    const rpc = "/rest/v1/rpc/create_brand_workspace";
    const writes: Record<string, unknown>[] = [];
    await page.route(origin + rpc, async (route) => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      writes.push(route.request().postDataJSON());
      if (writes.length === 1) return route.fulfill({ status: 503, headers, json: { message: "Synthetic workspace creation unavailable" } });
      await route.fulfill({ headers, json: { id: workspaceId } });
    });
    const action = recordWorkflow("overnight-brand-onboarding-" + device + "-" + info.project.name, "owner", device, path);
    const open = page.getByRole("button", { name: "Create Brand Workspace", exact: true });
    const heading = page.getByRole("heading", { name: "Tell us about your brand" });
    await page.goto(path);
    await action(open, "Open the brand onboarding form", () => open.click(), () => expect(heading).toBeVisible());
    const create = page.getByRole("button", { name: "Create workspace", exact: true });
    await expect(create).toBeDisabled();
    for (const [label, value] of [
      ["e.g. Acme Coffee", "Fixture brand"], ["Legal / display name", "Fixture Brand LLC"],
      ["https://example.com", "https://example.invalid/fixture"],
      ["e.g. Denver metro, USA, Global", "Fixture town"], ["Who are you talking to?", "Synthetic target audience"],
    ]) {
      const input = page.getByPlaceholder(label, { exact: true });
      if (label === "Legal / display name") {
        await input.click();
        await expect(input).toHaveValue("Fixture brand");
      }
      await action(input, "Set " + label + " in the fixture onboarding form", () => input.fill(value), () => expect(input).toHaveValue(value));
    }
    const language = page.getByRole("combobox", { name: "Primary language" });
    const timezone = page.getByRole("combobox", { name: "Timezone" });
    const industry = page.getByRole("combobox", { name: "Industry" });
    const sector = await industry.locator("option").nth(1).getAttribute("value");
    expect(sector).toBeTruthy();
    await action(industry, "Select a valid industry", () => industry.selectOption(sector!), () => expect(industry).toHaveValue(sector!));
    await action(timezone, "Choose the Los Angeles timezone", () => timezone.selectOption("America/Los_Angeles"), () => expect(timezone).toHaveValue("America/Los_Angeles"));
    await action(language, "Choose Spanish as the primary language", () => language.selectOption("es"), () => expect(language).toHaveValue("es"));
    const back = page.getByRole("button", { name: "Back", exact: true });
    await action(back, "Return to the welcome step", () => back.click(), () => expect(open).toBeVisible());
    await open.click();
    await expect(language).toHaveValue("es");
    await expect(timezone).toHaveValue("America/Los_Angeles");
    await action(create, "Keep the complete brand form after a failed fixture RPC", () => create.click(), async () => {
      await expect(page.getByText("Couldn't create workspace. Please try again.", { exact: true })).toBeVisible();
      await expect(language).toHaveValue("es");
    }, rpc);
    await action(create, "Complete synthetic onboarding on retry", () => create.click(), async () => {
      await expect(page.getByRole("heading", { name: "Your workspace is ready" })).toBeVisible();
      expect(writes).toHaveLength(2);
      expect(writes[0]).toEqual(writes[1]);
      expect(writes[1]).toMatchObject({
        _name: "Fixture brand", _business_name: "Fixture Brand LLC", _industry: sector,
        _timezone: "America/Los_Angeles", _primary_language: "es", _service_area: "Fixture town",
        _target_audience: "Synthetic target audience",
      });
    }, rpc);
    const settings = page.getByRole("button", { name: "Invite team", exact: true });
    await action(settings, "Open workspace settings from the onboarding finish", () => settings.click(), () => expect(page).toHaveURL(/\/settings$/));
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " shares and unshares only a synthetic expense receipt", async ({ page, baseURL }, info) => {
    test.setTimeout(58_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const resource = "/rest/v1/expense_receipts";
    const writes: { method: string; body: unknown; workspace: string | null }[] = [];
    page.on("request", (request) => {
      if (request.url().startsWith(origin + resource) && ["POST", "PATCH", "DELETE"].includes(request.method())) {
        writes.push({ method: request.method(), body: request.postDataJSON(), workspace: new URL(request.url()).searchParams.get("workspace_id") });
      }
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-expense-receipt-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const open = async () => {
      await page.getByRole("dialog").getByRole("button", { name: /^documents$/i }).click();
      await page.getByRole("button", { name: "Expense receipts", exact: true }).click();
    };
    await open();
    const add = page.getByRole("button", { name: "Add expense receipt" });
    const vendor = page.getByPlaceholder("Vendor");
    const label = "Fixture equipment hire";
    await action(add, "Open the private expense receipt editor", () => add.click(), () => expect(vendor).toBeVisible());
    const amount = page.getByPlaceholder("Amount (USD)");
    const note = page.getByPlaceholder("Note (optional)");
    const date = page.locator("form").filter({ has: vendor }).locator('input[type="date"]');
    await action(vendor, "Enter the fictional expense vendor", () => vendor.fill(label), () => expect(vendor).toHaveValue(label));
    await action(amount, "Enter the expense amount", () => amount.fill("19.75"), () => expect(amount).toHaveValue("19.75"));
    await action(date, "Set the expense date", () => date.fill("2027-02-20"), () => expect(date).toHaveValue("2027-02-20"));
    await action(note, "Save a synthetic receipt note", () => note.fill("Example shoot supplies"), () => expect(note).toHaveValue("Example shoot supplies"));
    const row = page.getByRole("listitem").filter({ hasText: label });
    const save = page.getByRole("button", { name: "Save receipt", exact: true });
    const share = row.getByRole("button", { name: "Share with client", exact: true });
    const unshare = row.getByRole("button", { name: "Stop sharing", exact: true });
    await action(save, "Save the receipt privately with exact cents and workspace", () => save.click(), async () => {
      await expect(row.getByText("private", { exact: true })).toBeVisible();
      expect(writes[0]).toMatchObject({ method: "POST", body: {
        workspace_id: workspaceId, vendor: label, amount_cents: 1975, spent_on: "2027-02-20", note: "Example shoot supplies",
      } });
    }, resource);
    await action(share, "Mark this synthetic receipt shared", () => share.click(), async () => {
      await expect(row.getByText("shared", { exact: true })).toBeVisible();
      expect(writes.at(-1)).toMatchObject({ workspace: "eq." + workspaceId, body: { shared_with_client: true, shared_at: expect.any(String) } });
    }, resource);
    await page.reload();
    await open();
    await expect(unshare).toBeVisible();
    await action(unshare, "Restore private status and clear the share date", () => unshare.click(), async () => {
      await expect(share).toBeVisible();
      expect(writes.at(-1)).toMatchObject({ workspace: "eq." + workspaceId, body: { shared_with_client: false, shared_at: null } });
    }, resource);
    const remove = row.getByRole("button", { name: "Remove receipt" });
    page.once("dialog", (dialog) => dialog.dismiss());
    await action(remove, "Keep the receipt after dismissing deletion", () => remove.click(), () => expect(row).toBeVisible());
    page.once("dialog", (dialog) => dialog.accept());
    await action(remove, "Remove only the synthetic expense receipt", () => remove.click(), async () => {
      await expect(row).toHaveCount(0);
      expect(writes.at(-1)).toMatchObject({ method: "DELETE", workspace: "eq." + workspaceId });
    }, resource);
  });

  test("Owner " + device + " edits synthetic staff details and verifies the crew route after switching view", async ({ page, baseURL }, info) => {
    test.setTimeout(67_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const calls: { rpc: string; body: Record<string, unknown> }[] = [];
    const worker = {
      user_id: "00000000-0000-4000-8000-000000000061", first_name: "Fixture", last_name: "Staff",
      email: "staff-audit@example.invalid", role: "dream_wave_team", staff_type: "sales", created_at: "2026-12-01T12:00:00Z",
    };
    const configs = ["get_staff_directory", "admin_update_staff_name", "set_staff_position"] as const;
    for (const rpc of configs) {
      await page.route(origin + "/rest/v1/rpc/" + rpc, async (route) => {
        const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        const body = route.request().postDataJSON();
        if (rpc === "get_staff_directory") return route.fulfill({ headers, json: [worker] });
        calls.push({ rpc, body });
        expect(body._target_user).toBe(worker.user_id);
        if (rpc === "admin_update_staff_name") {
          worker.first_name = body._first_name;
          worker.last_name = body._last_name;
        } else {
          worker.staff_type = body._position;
        }
        await route.fulfill({ headers, json: null });
      });
    }
    const path = "/admin";
    const action = recordWorkflow("overnight-staff-directory-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const row = page.getByRole("listitem").filter({ hasText: worker.email });
    const edit = row.getByRole("button", { name: "Edit info" });
    const first = row.getByPlaceholder("First name", { exact: true });
    const last = row.getByPlaceholder("Last name", { exact: true });
    await action(edit, "Open the synthetic staff identity form", () => edit.click(), () => expect(first).toHaveValue("Fixture"));
    await action(first, "Modify the synthetic staff member's first name", () => first.fill("Updated"), () => expect(first).toHaveValue("Updated"));
    await action(last, "Modify the synthetic staff member's last name", () => last.fill("Crew"), () => expect(last).toHaveValue("Crew"));
    const save = row.getByRole("button", { name: "Save", exact: true });
    await action(save, "Save names only for the targeted fixture member", () => save.click(), async () => {
      await expect(row.getByText("Updated Crew", { exact: true })).toBeVisible();
      expect(calls).toEqual([{ rpc: "admin_update_staff_name", body: { _target_user: worker.user_id, _first_name: "Updated", _last_name: "Crew" } }]);
    }, "/rest/v1/rpc/admin_update_staff_name");
    const position = row.getByRole("combobox", { name: "Staff position for " + worker.email });
    await expect(position).toHaveValue("sales");
    await action(position, "Set the isolated synthetic staff position to Crew", () => position.selectOption("crew"), async () => {
      await expect(position).toHaveValue("crew");
      await expect(page.getByText("Staff position updated.", { exact: true })).toBeVisible();
      expect(calls.at(-1)).toMatchObject({ rpc: "set_staff_position", body: { _target_user: worker.user_id, _position: "crew" } });
    }, "/rest/v1/rpc/set_staff_position");
    await page.reload();
    await expect(position).toHaveValue("crew");
    const view = row.getByRole("button", { name: "View", exact: true });
    await action(view, "Open the same synthetic crew member's restricted view", () => view.click(), () => expect(page).toHaveURL(/\/videographer$/));
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/videographer$/);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " keeps a discounted synthetic invoice private through a failed save", async ({ page, baseURL }, info) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const resource = "/rest/v1/client_invoices";
    const numberResource = "/rest/v1/rpc/next_invoice_number";
    const draftNumber = "INV-AUDIT-DRAFT";
    const writes: Record<string, unknown>[] = [];
    const numberCalls: unknown[] = [];
    let saved: Record<string, unknown> | null = null;
    await page.route(origin + numberResource + "**", async (route) => {
      numberCalls.push(route.request().postDataJSON());
      await route.fulfill({ json: draftNumber });
    });
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        writes.push(body);
        if (writes.length === 1) {
          await route.fulfill({ status: 503, json: { message: "Synthetic invoice unavailable" } });
          return;
        }
        saved = { ...body, id: routedInvoiceId };
        await route.fulfill({ status: 201, json: { id: routedInvoiceId } });
        return;
      }
      const params = new URL(request.url()).searchParams;
      if (params.get("workspace_id") === "eq." + workspaceId && params.get("select")?.includes("line_items")) {
        await route.fulfill({ json: saved ? [saved] : [] });
        return;
      }
      await route.fallback();
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-invoice-draft-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const dialog = page.getByRole("dialog");
    const invoices = dialog.getByRole("button", { name: "Invoices", exact: true });
    const open = dialog.getByRole("button", { name: device === "phone" ? "Create Invoice" : "Add invoice", exact: true });
    const form = dialog.locator("form").filter({ hasText: "What is the client paying for?" });
    await action(invoices, "Open the selected client's invoices", () => invoices.click(), () => expect(open).toBeVisible());
    await action(open, "Open a private invoice editor", () => open.click(), () => expect(form).toBeVisible());
    const label = "Fixture autumn photography";
    const fill = (field: Locator, description: string, value: string) => action(field, description,
      () => field.fill(value), () => expect(field).toHaveValue(value));
    const select = (field: Locator, description: string, value: string) => action(field, description,
      () => field.selectOption(value), () => expect(field).toHaveValue(value));
    const step = async (name: string, after: Locator) => {
      if (device !== "phone") return;
      const button = form.getByRole("button", { name, exact: true });
      await action(button, "Open " + name + " in the phone invoice workflow", () => button.click(), async () => {
        await expect(button).toHaveAttribute("aria-current", "step");
        await expect(after).toBeVisible();
      });
    };
    await fill(form.getByLabel("Description", { exact: true }), "Enter the synthetic invoice description", label);
    await fill(form.getByLabel("Invoice amount", { exact: true }), "Enter the agreed invoice subtotal", "240");
    await fill(form.getByLabel("Currency", { exact: true }), "Set the invoice currency", "USD");
    const discount = form.getByLabel("Discount", { exact: true });
    await step("2. Pricing", discount);
    const fee = form.getByRole("switch", { name: "Add 2.9% service fee" });
    await action(fee, "Disable the optional processing fee", () => fee.click(), () => expect(fee).toHaveAttribute("aria-checked", "false"));
    await select(discount, "Use a percentage discount", "percentage");
    await fill(form.getByRole("spinbutton", { name: "Discount percent", exact: true }), "Discount the subtotal by 12.5 percent", "12.5");
    await expect(form.getByText("USD 210.00", { exact: true })).toBeVisible();
    const deposit = form.getByRole("switch", { name: "Deposit", exact: true });
    await step("3. Payment", deposit);
    const depositAmount = form.getByRole("spinbutton", { name: "Deposit amount", exact: true });
    await action(deposit, "Offer a deposit with half the adjusted balance", () => deposit.click(), async () => {
      await expect(deposit).toHaveAttribute("aria-checked", "true");
      await expect(depositAmount).toHaveValue("105.00");
    });
    const installments = form.getByRole("switch", { name: "Installment payments", exact: true });
    await action(installments, "Switch to fixed installments without combining two payment plans", () => installments.click(), async () => {
      await expect(installments).toHaveAttribute("aria-checked", "true");
      await expect(deposit).toHaveAttribute("aria-checked", "false");
    });
    const monthly = form.getByRole("switch", { name: "Monthly retainer", exact: true });
    await action(monthly, "Switch to a monthly retainer with a billing month", () => monthly.click(), async () => {
      await expect(monthly).toHaveAttribute("aria-checked", "true");
      await expect(form.getByLabel("Billing month", { exact: true })).toBeVisible();
    });
    await action(deposit, "Return to the deposit payment plan", () => deposit.click(), () => expect(depositAmount).toHaveValue("105.00"));
    await fill(depositAmount, "Enter the desired fixed deposit", "90");
    const received = form.getByRole("spinbutton", { name: "Total received so far", exact: true });
    const half = form.getByRole("button", { name: "Set 50% received", exact: true });
    await action(half, "Calculate half the adjusted total without initiating payment", () => half.click(), () => expect(received).toHaveValue("105.00"));
    await fill(received, "Leave the private draft with no received payment", "");
    const preview = form.getByLabel("Invoice preview");
    await step("4. Preview", preview);
    if (device === "phone") {
      await expect(preview).toContainText(label);
      await expect(preview).toContainText("USD 210.00");
    }
    const status = form.getByLabel("Status", { exact: true });
    await step("5. Save", status);
    await select(status, "Keep the invoice unpublished", "draft");
    await fill(form.getByLabel("Due", { exact: true }), "Enter a due date", "2027-01-27");
    const hosted = form.getByRole("group", { name: "Hosted URL", exact: true }).locator('input[type="url"]');
    const submit = form.getByRole("button", { name: device === "phone" ? "Save invoice" : "Add invoice", exact: true });
    await action(hosted, "Reject an insecure hosted invoice URL locally", () => hosted.fill("http://invoice.fixture.invalid"), async () => {
      await expect(submit).toBeDisabled();
      expect(writes).toHaveLength(0);
    });
    await fill(hosted, "Clear the optional invoice link", "");
    await action(submit, "Keep the priced draft and payment terms after the fixture rejects the insert", () => submit.click(), async () => {
      await expect(page.getByText("Synthetic invoice unavailable", { exact: true }).first()).toBeVisible();
      await expect(status).toHaveValue("draft");
      await expect(submit).toBeEnabled();
      expect(writes).toHaveLength(1);
    }, resource);
    await action(submit, "Retry the exact private draft with no publishing or charge", () => submit.click(), async () => {
      await expect(dialog.getByText(draftNumber, { exact: true })).toBeVisible();
      expect(writes).toHaveLength(2);
      expect(writes[1]).toEqual(writes[0]);
      expect(writes[1]).toMatchObject({
        workspace_id: workspaceId, number: draftNumber, description: label, amount_cents: 21000,
        subtotal_cents: 24000, discount_type: "percentage", discount_value: 1250, service_fee_cents: 0,
        status: "draft", published_at: null, paid_at: null, amount_paid_cents: 0, payment_plan: "deposit_balance",
        checkout_payment_type: "deposit", checkout_payment_cents: 9000, hosted_url: null,
      });
      expect(numberCalls).toEqual([{ _workspace_id: workspaceId }, { _workspace_id: workspaceId }]);
    }, resource);
    await page.reload();
    await invoices.click();
    await expect(dialog.getByText(draftNumber, { exact: true })).toBeVisible();
    expect(writes).toHaveLength(2);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Sales " + device + " filters and exports CRM CSV and confirms a synthetic Bloom import", async ({ page, baseURL }, info) => {
    test.setTimeout(70_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales", { controlAuditRecords: true });
    // Capture browser-generated export bytes even where the download UI is unavailable.
    await page.addInitScript(() => {
      const csvByUrl = new Map<string, Blob>();
      const create = URL.createObjectURL;
      URL.createObjectURL = (object) => {
        const url = create(object);
        if (object instanceof Blob && object.type.startsWith("text/csv")) csvByUrl.set(url, object);
        return url;
      };
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        const blob = csvByUrl.get(this.href);
        if (blob && this.download) {
          csvByUrl.delete(this.href);
          const file = this.download;
          void blob.text().then((csv) => {
            document.body.dataset.waveosAuditCsvFile = file;
            document.body.dataset.waveosAuditCsv = csv;
          });
        }
        click.call(this);
      };
    });
    const calls: unknown[] = [];
    let accountQueries = 0;
    const resource = "/rest/v1/rpc/crm_import_bloom_leads";
    page.on("request", (request) => {
      if (request.url().startsWith(origin + "/rest/v1/crm_accounts?") && request.method() === "GET") accountQueries++;
    });
    await page.route(origin + resource, async (route) => {
      calls.push(route.request().postDataJSON());
      if (calls.length === 1) {
        await route.fulfill({ status: 503, json: { message: "Fixture import failed" } });
        return;
      }
      await route.fulfill({ json: { imported: 1, skipped: 1 } });
    });
    const path = "/crm";
    const action = recordWorkflow("overnight-crm-csv-" + device + "-" + info.project.name, "staff-sales", device, path);
    await page.goto(path);
    const search = page.getByPlaceholder("Search business, contact, email or phone");
    const exportList = page.getByRole("button", { name: /^Export \d+ CSV$/ });
    await expect(exportList).toHaveText(/Export 1 CSV/);
    await action(search, "Exclude nonmatching accounts from the export", () => search.fill("Absent audit client"), async () => {
      await expect(exportList).toHaveText(/Export 0 CSV/);
      await expect(exportList).toBeDisabled();
    });
    await action(search, "Find the synthetic account by primary contact email", () => search.fill("lead@example.invalid"),
      () => expect(exportList).toBeEnabled());
    const body = page.locator("body");
    await action(exportList, "Generate the filtered CSV with only the matching account and primary contact", () => exportList.click(), async () => {
      await expect(body).toHaveAttribute("data-waveos-audit-csv-file", /^wavecrm-\d{4}-\d{2}-\d{2}\.csv$/);
      const csv = await body.getAttribute("data-waveos-audit-csv");
      expect(csv?.trim().split("\r\n")).toHaveLength(2);
      expect(csv).toContain('"Fixture design agency","Qualified","high","Sample Lead","lead@example.invalid"');
      expect(csv).not.toContain("coordinator@example.invalid");
    });
    const account = page.getByRole("button", { name: new RegExp(auditAccountName, "i") }).filter({ visible: true }).first();
    const exportOne = page.getByRole("button", { name: "Export individual CSV" });
    await action(account, "Open the matched CRM account", () => account.click(), () => expect(exportOne).toBeVisible());
    await action(exportOne, "Generate the named individual account CSV", () => exportOne.click(), async () => {
      await expect(body).toHaveAttribute("data-waveos-audit-csv-file", "fixture-design-agency-crm.csv");
      await expect(body).toHaveAttribute("data-waveos-audit-csv", /"Sample Lead","lead@example\.invalid"/);
    });
    const close = page.getByRole("button", { name: "Close CRM record", exact: true });
    await action(close, "Close the CRM record from its header", () => close.click(), () => expect(exportOne).toHaveCount(0));
    const importButton = page.getByRole("button", { name: "Import Bloom CSV" });
    const input = page.locator('input[type="file"][accept*="text/csv"]');
    const file = { name: "synthetic-bloom.csv", mimeType: "text/csv", buffer: Buffer.from(
      "Business Name,Contact Name,Email,Services,Budget\r\n" +
      '"Fixture, Import",Alex Sample,ALEX@EXAMPLE.INVALID,"Design; Video",123.45\r\n' +
      "Fixture Duplicate,Sample Lead,lead@example.invalid,Design,100\r\n",
    ) };
    await action(importButton, "Open the Bloom CSV chooser", async () => {
      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), importButton.click()]);
      expect(await chooser.element().getAttribute("accept")).toContain("text/csv");
    }, () => expect(importButton).toBeEnabled());
    const confirmation: string[] = [];
    page.once("dialog", async (dialog) => { confirmation.push(dialog.message()); await dialog.dismiss(); });
    await action(input, "Parse two draft leads and cancel before sending them", () => input.setInputFiles(file), async () => {
      await expect.poll(() => confirmation[0]).toBe("Import 2 Bloom leads into WaveCRM?");
      await expect(importButton).toBeEnabled();
      expect(calls).toHaveLength(0);
    });
    page.once("dialog", (dialog) => dialog.accept());
    await action(input, "Show a recoverable error from the synthetic Bloom import", () => input.setInputFiles(file), async () => {
      await expect(page.getByText("Could not import the Bloom CSV.", { exact: true })).toBeVisible();
      expect(calls).toHaveLength(1);
    }, resource);
    const previousQueries = accountQueries;
    page.once("dialog", (dialog) => dialog.accept());
    await action(input, "Retry the same normalized leads and refresh the account list", () => input.setInputFiles(file), async () => {
      await expect(page.getByText("Imported 1 leads. Skipped 1 duplicate emails.", { exact: true })).toBeVisible();
      expect(calls).toHaveLength(2);
      expect(calls[0]).toEqual(calls[1]);
      expect(calls[1]).toMatchObject({ _leads: [
        { businessName: "Fixture, Import", firstName: "Alex", lastName: "Sample", email: "alex@example.invalid",
          interestedServices: ["Design", "Video"], estimatedValueCents: 12345 },
        { email: "lead@example.invalid" },
      ] });
      await expect.poll(() => accountQueries).toBeGreaterThan(previousQueries);
    }, resource);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " opens sourced Agent metrics and retries unavailable Analytics", async ({ page, baseURL }, info) => {
    test.setTimeout(70_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const range = { requestedRangeStart: "2026-11-08", requestedRangeEnd: "2026-12-08" };
    const profileMessage = "Fixture profile exists and coverage is limited by its provider.";
    let providerRequests = 0;
    let agentRequests = 0;
    await isolate(page, baseURL!, async (route) => {
      const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      const handler = Buffer.from(encoded, "base64url").toString("utf8");
      if (handler.includes("getAgentPerformanceSnapshot_createServerFn_handler")) {
        agentRequests++;
        await route.fulfill({ json: { result: {
          asOf: "2026-12-08", rangeStart: range.requestedRangeStart, rangeEnd: range.requestedRangeEnd,
          capturedAt: "2026-12-08T10:00:00Z", message: null,
          metrics: [{ key: "reach", label: "Reach", value: 1234, unit: "accounts", previousValue: null,
            changePercent: null, coverage: "partial", sourceReference: "Fixture Instagram" }],
        } } });
        return true;
      }
      if (handler.includes("getSocialIntelligenceProfile_createServerFn_handler")) {
        await route.fulfill({ json: { result: {
          schemaAvailable: true, profile: { sync_state: "available", record_count: 24,
            available_range_start: "2026-01-01", available_range_end: "2026-12-06", last_success_at: "2026-12-07T10:00:00Z" },
          snapshots: [], safeMessage: profileMessage,
        } } });
        return true;
      }
      if (!handler.includes("getZernioAnalytics_createServerFn_handler")) return false;
      providerRequests++;
      if (providerRequests === 1) {
        await route.fulfill({ status: 503, body: "Fixture provider temporarily unavailable" });
        return true;
      }
      await route.fulfill({ json: { result: {
        ...range, sources: (["organic", "external", "paid"] as const).map((key) => unavailableAnalyticsSource({
          key, ...range, availability: "not_synced", safeMessage: "No fixture period metrics are available.",
        })), sync: { state: "available", lastSuccessAt: "2026-12-07T10:00:00Z", accounts: 1 },
      } } });
      return true;
    });
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const agent = recordWorkflow("overnight-agent-performance-" + device + "-" + info.project.name, "staff-media", device, "/my-agent");
    const analytics = recordWorkflow("overnight-analytics-recovery-" + device + "-" + info.project.name, "staff-media", device, "/analytics");
    await page.goto("/my-agent");
    const shortcut = page.getByRole("button", { name: /^Performance See a live snapshot$/i });
    const openAnalytics = page.getByRole("button", { name: "Open Analytics", exact: true });
    await agent(shortcut, "Open the Agent snapshot with scoped coverage and no invented comparison", () => shortcut.click(), async () => {
      await expect(page.getByText("1,234", { exact: true })).toBeVisible();
      await expect(page.getByText("partial coverage · Fixture Instagram", { exact: true })).toBeVisible();
      await expect(page.getByText("No equal prior period", { exact: true })).toBeVisible();
      await expect(page.getByText("Show me my performance", { exact: true })).toBeVisible();
      expect(agentRequests).toBe(1);
    }, "getAgentPerformanceSnapshot");
    const collapse = page.getByRole("button", { name: "Collapse", exact: true });
    await agent(collapse, "Collapse the snapshot without losing the conversation", () => collapse.click(), async () => {
      await expect(openAnalytics).toHaveCount(0);
      await expect(page.getByText("Show me my performance", { exact: true })).toBeVisible();
    });
    const reopen = page.getByRole("button", { name: /Performance snapshot Show/i });
    await agent(reopen, "Reopen the cached snapshot from the same transcript", () => reopen.click(), async () => {
      await expect(openAnalytics).toBeVisible();
      expect(agentRequests).toBe(1);
    });
    const providerError = page.getByRole("alert").filter({ hasText: "Metrics are unavailable. No values were substituted." });
    const retry = providerError.getByRole("button", { name: "Retry", exact: true });
    const fullAnalytics = page.getByRole("button", { name: "View full analytics", exact: true });
    await agent(openAnalytics, "Follow the staff Analytics shortcut", () => openAnalytics.click(), async () => {
      await expect(page).toHaveURL(/\/analytics$/);
      await expect(fullAnalytics).toBeVisible();
    });
    await analytics(fullAnalytics, "Open full Analytics and surface the provider failure", () => fullAnalytics.click(), async () => {
      await expect(retry).toBeVisible();
      await expect(page.getByRole("button", { name: "Hide full analytics", exact: true })).toHaveAttribute("aria-expanded", "true");
    });
    await analytics(retry, "Recover the fixture provider request without substituting values", () => retry.click(), async () => {
      await expect(providerError).toHaveCount(0);
      await expect(page.getByText(/Last provider sync:\s*Dec/)).toBeVisible();
      expect(providerRequests).toBe(2);
    }, "getZernioAnalytics");
    const summary = page.locator("summary").filter({ hasText: /^Historical performance$/ });
    await analytics(summary, "Expand recorded provider history and show coverage separately", () => summary.click(), async () => {
      await expect(summary.locator("..")).toHaveAttribute("open", "");
      await expect(page.getByText(profileMessage, { exact: true })).toBeVisible();
      await expect(page.getByText("Records analyzed", { exact: true })).toBeVisible();
    }, "getSocialIntelligenceProfile");
    const refresh = page.getByRole("button", { name: "Refresh analytics", exact: true });
    await analytics(refresh, "Refresh the isolated provider snapshot and preserve the visible history", () => refresh.click(), async () => {
      await expect.poll(() => providerRequests).toBe(3);
      await expect(refresh).toBeEnabled();
      await expect(page.getByText(profileMessage, { exact: true })).toBeVisible();
    }, "getZernioAnalytics");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " saves and reopens a portrait Creative Studio design", async ({ page, baseURL }, info) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width: device === "phone" ? 360 : 1440, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const resource = "/rest/v1/creative_designs";
    const savedId = "fixture-saved-portrait-creative";
    const writes: { method: string; query: string; body: Record<string, unknown> }[] = [];
    let saved: Record<string, unknown> | null = null;
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      const query = new URL(request.url()).search;
      if (request.method() === "GET") {
        await route.fulfill({ json: saved ? [saved] : [] });
        return;
      }
      const body = request.postDataJSON();
      writes.push({ method: request.method(), query, body });
      if (writes.length === 1) {
        await route.fulfill({ status: 503, json: { message: "Fixture creative save unavailable" } });
        return;
      }
      saved = { ...saved, ...body, id: savedId, updated_at: "2026-12-08T10:00:00Z" };
      await route.fulfill({ json: { id: savedId } });
    });
    const path = "/creative-studio";
    const action = recordWorkflow("overnight-creative-save-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const templates = page.getByRole("dialog", { name: "Templates", exact: true });
    const formats = page.getByRole("group", { name: "Template format", exact: true });
    const openTemplates = async () => {
      if (device !== "phone") return;
      const graphics = button("Graphic Design");
      await action(graphics, "Open the mobile graphics template and saved design library", () => graphics.click(), () => expect(templates).toBeVisible());
    };
    await openTemplates();
    const format = formats.getByRole("button", { name: "4:5", exact: true });
    await action(format, "Show native portrait templates", () => format.click(), () => expect(button("Use Behind the scenes template")).toBeVisible());
    const template = button("Use Behind the scenes template");
    const name = "Behind the scenes";
    const undo = button("Undo").filter({ visible: true });
    await action(template, "Use the selected portrait artwork and enter the editor", () => template.click(), () => expect(undo).toBeEnabled());
    const background = page.getByLabel("Background", { exact: true }).filter({ visible: true });
    const openCanvas = async () => {
      if (device !== "phone") return;
      const more = button("More");
      const tools = page.getByRole("dialog", { name: "More", exact: true });
      await action(more, "Open focused editor actions", () => more.click(), () => expect(tools).toBeVisible());
      const canvas = tools.getByRole("button", { name: "Canvas", exact: true });
      await action(canvas, "Open canvas settings without changing artwork", () => canvas.click(), () => expect(background).toBeVisible());
    };
    const leaveCanvas = async () => {
      if (device !== "phone") return;
      await page.getByRole("dialog", { name: "Canvas", exact: true }).getByRole("button", { name: "Close", exact: true }).click();
      const done = button("Done");
      await action(done, "Finish focused editing and return to saved design actions", () => done.click(), () => expect(button("Save editable design")).toBeVisible());
    };
    await openCanvas();
    const green = button("Use #34d399 background");
    await action(green, "Set the palette color on the portrait canvas", () => green.click(), () => expect(background).toHaveValue("#34d399"));
    await leaveCanvas();
    const save = button(device === "phone" ? "Save editable design" : "Save design");
    await action(save, "Show a failed save without losing the chosen template or canvas color", () => save.click(), async () => {
      await expect(page.getByText("Design could not be saved.", { exact: true })).toBeVisible();
      await expect(save).toBeEnabled();
      expect(writes).toHaveLength(1);
    }, resource);
    await action(save, "Save the exact synthetic portrait design after retry", () => save.click(), async () => {
      await expect(page.getByText("Design saved.", { exact: true })).toBeVisible();
      expect(writes).toHaveLength(2);
      expect(writes[1]).toEqual(writes[0]);
      expect(writes[1]).toMatchObject({ method: "POST", body: { workspace_id: workspaceId, name, format: "portrait",
        document: { format: "portrait", background: "#34d399", elements: expect.arrayContaining([expect.objectContaining({ type: "text" })]) },
      } });
    }, resource);
    await page.reload();
    await openTemplates();
    const loadSaved = page.getByRole("button", { name: /Behind the scenes Portrait$/ });
    await action(loadSaved, "Reopen the same saved portrait from the design library after reload", () => loadSaved.click(), () => expect(undo).toBeDisabled());
    await openCanvas();
    await expect(background).toHaveValue("#34d399");
    const white = button("Use #ffffff background");
    await action(white, "Change the saved portrait canvas to a different color", () => white.click(), () => expect(background).toHaveValue("#ffffff"));
    await leaveCanvas();
    await action(save, "Update the original portrait design in the same workspace", () => save.click(), async () => {
      await expect(page.getByText("Design saved.", { exact: true })).toBeVisible();
      expect(writes).toHaveLength(3);
      expect(writes[2]).toMatchObject({ method: "PATCH", body: { name, format: "portrait", document: { background: "#ffffff" } } });
      expect(new URLSearchParams(writes[2].query).get("id")).toBe("eq." + savedId);
      expect(new URLSearchParams(writes[2].query).get("workspace_id")).toBe("eq." + workspaceId);
    }, resource);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Sales " + device + " logs only a synthetic communication and opens its follow-up", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales", { controlAuditRecords: true });
    const resource = "/rest/v1/rpc/crm_log_communication";
    const activityText = "Follow-up from synthetic consultation";
    const taskText = "Review fixture service options";
    const accountId = "00000000-0000-4000-8000-000000000021";
    const scheduled = "2027-01-15T14:45";
    const due = "2027-01-18T10:30";
    const calls: Record<string, unknown>[] = [];
    let recorded = false;
    await page.route(origin + resource, async (route) => {
      calls.push(route.request().postDataJSON());
      if (calls.length === 1) {
        await route.fulfill({ status: 503, json: { message: "Fixture activity unavailable" } });
        return;
      }
      recorded = true;
      await route.fulfill({ json: null });
    });
    await page.route(origin + "/rest/v1/crm_activities**", async (route) => {
      const request = route.request();
      if (!recorded || new URL(request.url()).searchParams.get("account_id") !== "eq." + accountId) return route.fallback();
      await route.fulfill({ json: [{ id: "fixture-consultation", activity_type: "meeting", summary: activityText,
        safe_metadata: {}, occurred_at: calls.at(-1)?._occurred_at }] });
    });
    await page.route(origin + "/rest/v1/crm_tasks**", async (route) => {
      const request = route.request();
      if (!recorded || new URL(request.url()).searchParams.get("account_id") !== "eq." + accountId) return route.fallback();
      await route.fulfill({ json: [{ id: "fixture-consultation-task", account_id: accountId, title: taskText,
        status: "open", priority: "normal", due_at: calls.at(-1)?._next_due_at }] });
    });
    const path = "/crm";
    const action = recordWorkflow("overnight-crm-communication-" + device + "-" + info.project.name, "staff-sales", device, path);
    await page.goto(path);
    const account = page.getByRole("button", { name: new RegExp(auditAccountName) }).filter({ visible: true }).first();
    const drawer = page.locator("main aside").filter({ has: page.getByRole("heading", { name: auditAccountName }) });
    const tab = (name: string) => drawer.getByRole("button", { name, exact: true });
    const log = tab("Log contact");
    const save = tab("Log communication");
    await account.click();
    await action(log, "Open the CRM activity log with submission disabled until a summary is provided", () => log.click(), () => expect(save).toBeDisabled());
    const type = drawer.getByRole("combobox", { name: "Type", exact: true });
    const time = drawer.getByLabel("Date and time", { exact: true });
    const summary = drawer.getByPlaceholder("What happened and what matters next?");
    const next = drawer.getByLabel("Next action", { exact: true });
    const nextDue = drawer.getByLabel("Due", { exact: true });
    await action(type, "Classify the prior communication as a meeting", () => type.selectOption("meeting"), () => expect(type).toHaveValue("meeting"));
    const fill = (field: Locator, name: string, value: string) => action(field, name, () => field.fill(value), () => expect(field).toHaveValue(value));
    await fill(time, "Set the fictional meeting time", scheduled);
    await fill(summary, "Enter the fictional meeting summary", activityText);
    await fill(next, "Enter a private follow-up task", taskText);
    await fill(nextDue, "Set the follow-up due time", due);
    const assignee = drawer.getByRole("combobox", { name: "Assign task to", exact: true });
    await action(assignee, "Use the current-staff assignment option for the follow-up", () => assignee.selectOption(""), () => expect(assignee).toHaveValue(""));
    await action(save, "Keep the communication and task inputs after the synthetic error", () => save.click(), async () => {
      await expect(page.getByText("Could not log communication.", { exact: true })).toBeVisible();
      await expect(summary).toHaveValue(activityText);
      await expect(next).toHaveValue(taskText);
      expect(calls).toHaveLength(1);
    }, resource);
    const browserDates = await page.evaluate(([first, second]) => [new Date(first).toISOString(), new Date(second).toISOString()], [scheduled, due]);
    await action(save, "Log the exact meeting and follow-up using the same workspace account", () => save.click(), async () => {
      await expect(page.getByText("Communication logged.", { exact: true })).toBeVisible();
      await expect(summary).toHaveValue("");
      await expect(next).toHaveValue("");
      expect(calls).toHaveLength(2);
      expect(calls[1]).toEqual(calls[0]);
      expect(calls[1]).toMatchObject({ _account_id: accountId, _activity_type: "meeting", _summary: activityText,
        _occurred_at: browserDates[0], _next_action: taskText, _next_due_at: browserDates[1], _assigned_to: null });
    }, resource);
    const viewActivity = tab("Activity");
    await action(viewActivity, "Show the synthetic meeting in the matching account activity", () => viewActivity.click(), () => expect(drawer.getByText(activityText, { exact: true })).toBeVisible(), "/rest/v1/crm_activities");
    const viewTasks = tab("Tasks");
    await action(viewTasks, "Show the generated follow-up under the same CRM account", () => viewTasks.click(), () => expect(drawer.getByText(taskText, { exact: true })).toBeVisible(), "/rest/v1/crm_tasks");
    await page.reload();
    await account.click();
    await viewActivity.click();
    await expect(drawer.getByText(activityText, { exact: true })).toBeVisible();
    expect(calls).toHaveLength(2);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " chooses a campaign folder and restores its exact media selection", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const folderId = "fixture-campaign-assets";
    const folderName = "Fixture fall photos";
    const assets = [
      { id: "asset-fixture-one", name: "Fixture hero photo", folder_id: folderId },
      { id: "asset-fixture-two", name: "Fixture detail photo", folder_id: folderId },
      { id: "asset-fixture-root", name: "Fixture unsorted photo", folder_id: null },
    ].map((asset) => ({ ...asset, workspace_id: workspaceId, mime_type: "image/png", source_provider: "waveos", tags: [] }));
    await page.route(origin + "/rest/v1/media_folders**", (route) => route.fulfill({ json: [
      { id: folderId, workspace_id: workspaceId, name: folderName, parent_id: null },
    ] }));
    await page.route(origin + "/rest/v1/media_assets**", async (route) => {
      const folder = new URL(route.request().url()).searchParams.get("folder_id");
      await route.fulfill({ json: assets.filter((asset) => !folder || folder === (asset.folder_id ? "eq." + asset.folder_id : "is.null")) });
    });
    const writes: unknown[] = [];
    const resource = "/rest/v1/workflow_drafts";
    page.on("request", (request) => {
      if (request.url().startsWith(origin + resource) && ["POST", "PATCH"].includes(request.method())) writes.push(request.postDataJSON());
    });
    const path = "/campaigns";
    const action = recordWorkflow("overnight-campaign-media-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const step = page.getByRole("button", { name: /^2\. Media(?: \(done\))?$/ });
    const library = page.getByRole("button", { name: /^Campaign content/ }).first();
    const all = button("All media");
    const root = button("Uncategorized");
    const folder = button(folderName);
    const hero = button("Fixture hero photo");
    const detail = button("Fixture detail photo");
    const unsorted = button("Fixture unsorted photo");
    const showLibrary = async () => {
      if (device === "phone") {
        await action(step, "Open the guided campaign media step", () => step.click(), () => expect(step).toHaveAttribute("aria-current", "step"));
      }
      if (await library.getAttribute("aria-expanded") === "false") {
        await action(library, "Open the campaign media library", () => library.click(), () => expect(all).toBeVisible());
      }
    };
    await showLibrary();
    await expect(unsorted).toBeVisible();
    await action(root, "Show only uncategorized media", () => root.click(), async () => {
      await expect(unsorted).toBeVisible();
      await expect(hero).toHaveCount(0);
    }, "/rest/v1/media_assets");
    await action(all, "Return to all campaign media", () => all.click(), async () => {
      await expect(unsorted).toBeVisible();
      await expect(hero).toBeVisible();
    });
    await action(folder, "Filter the library to only the selected synthetic folder", () => folder.click(), async () => {
      await expect(hero).toBeVisible();
      await expect(detail).toBeVisible();
      await expect(unsorted).toHaveCount(0);
    }, "/rest/v1/media_assets");
    const useFolder = button("Use this entire folder");
    await action(useFolder, "Select both folder assets and close the library", () => useFolder.click(), async () => {
      await expect(library).toHaveAttribute("aria-expanded", "false");
      await expect(page.getByText(device === "phone" ? /^2 selected · up to/ : /^2 pieces selected/)).toBeVisible();
    });
    await showLibrary();
    await action(detail, "Deselect only the detail photo and keep the hero photo selected", () => detail.click(), async () => {
      await expect(detail).toHaveAttribute("aria-pressed", "false");
      await expect(hero).toHaveAttribute("aria-pressed", "true");
    });
    const save = button("Save draft").filter({ visible: true }).first();
    await action(save, "Save only the remaining photo in the private campaign draft", () => save.click(), async () => {
      await expect(page.getByText("Private server draft saved.", { exact: true })).toBeVisible();
      expect(writes.at(-1)).toMatchObject({ payload: { builder: { selectedMediaIds: [assets[0].id] } } });
    }, resource);
    await page.reload();
    const restore = button("Restore").filter({ visible: true }).first();
    await action(restore, "Restore the same private campaign draft after reload", () => restore.click(), async () => {
      if (device === "phone") await step.click();
      await expect(page.getByText(device === "phone" ? /^1 selected · up to/ : /^1 piece selected/)).toBeVisible();
    });
    await showLibrary();
    await expect(hero).toHaveAttribute("aria-pressed", "true");
    await expect(detail).toHaveAttribute("aria-pressed", "false");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Signed-out " + device + " recovers a password only through the synthetic auth API", async ({ page, baseURL }, info) => {
    test.setTimeout(58_000);
    await page.setViewportSize({ width: device === "phone" ? 360 : 1380, height: 852 });
    await isolate(page, baseURL!);
    const credentials = { email: "reset-fixture@example.invalid", password: "fictional-password-1" };
    const recovery = "/auth/v1/recover";
    const token = "/auth/v1/token";
    const loginRequests: unknown[] = [];
    const recoverRequests: { body: unknown; redirect: string | null }[] = [];
    const supportRequests: unknown[] = [];
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
    await page.route(origin + "/auth/v1/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (request.method() !== "POST") return route.abort("blockedbyclient");
      if (url.pathname === token && url.searchParams.get("grant_type") === "password") {
        loginRequests.push(request.postDataJSON());
        return route.fulfill({ status: 400, headers, json: { message: "Invalid login credentials", code: "invalid_credentials" } });
      }
      if (url.pathname !== recovery) return route.abort("blockedbyclient");
      recoverRequests.push({ body: request.postDataJSON(), redirect: url.searchParams.get("redirect_to") });
      if (recoverRequests.length === 1) return route.fulfill({ status: 429, headers, json: { message: "Fixture reset rate limit" } });
      return route.fulfill({ headers, json: {} });
    });
    await page.route(origin + "/functions/v1/transactional-email", async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (request.method() !== "POST") return route.abort("blockedbyclient");
      supportRequests.push(request.postDataJSON());
      await route.fulfill({ headers, json: { success: true } });
    });
    const path = "/auth";
    const action = recordWorkflow("overnight-auth-reset-" + device + "-" + info.project.name, "signed-out", device, path);
    await page.goto(path);
    const email = page.getByRole("textbox", { name: "Email", exact: true });
    const password = page.getByLabel("Password", { exact: true });
    const signin = page.getByRole("button", { name: "Sign in", exact: true });
    await expect(signin).toBeEnabled();
    await action(email, "Enter a reserved synthetic email", () => email.fill(credentials.email), () => expect(email).toHaveValue(credentials.email));
    await action(password, "Enter the fixture sign-in password", () => password.fill(credentials.password), () => expect(password).toHaveValue(credentials.password));
    await action(signin, "Present the invalid-credentials response without navigating", () => signin.click(), async () => {
      await expect(page.getByText("That email or password isn't right.", { exact: true })).toBeVisible();
      await expect(page).toHaveURL(/\/auth$/);
      expect(loginRequests[0]).toMatchObject(credentials);
    }, token);
    const forgot = page.getByRole("button", { name: "Forgot?", exact: true });
    const send = page.getByRole("button", { name: "Send reset link", exact: true });
    const back = page.getByRole("button", { name: /Back to sign in/ });
    await action(forgot, "Open password recovery for the same email", () => forgot.click(), async () => {
      await expect(send).toBeVisible();
      await expect(email).toHaveValue(credentials.email);
      await expect(password).toHaveCount(0);
    });
    await action(back, "Return to the sign-in form without sending an email", () => back.click(), async () => {
      await expect(signin).toBeVisible();
      expect(recoverRequests).toHaveLength(0);
    });
    await forgot.click();
    await action(send, "Leave recovery open and keep the recipient after a synthetic rate limit", () => send.click(), async () => {
      await expect(page.getByText("Fixture reset rate limit", { exact: true })).toBeVisible();
      await expect(send).toBeEnabled();
      await expect(email).toHaveValue(credentials.email);
      expect(supportRequests).toHaveLength(0);
    }, recovery);
    await action(send, "Retry the same recovery recipient and return to sign-in", () => send.click(), async () => {
      await expect(page.getByText("Check your email for a reset link.", { exact: true })).toBeVisible();
      await expect(signin).toBeVisible();
      expect(recoverRequests).toHaveLength(2);
      for (const record of recoverRequests) {
        expect(record.body).toMatchObject({ email: credentials.email });
        expect(record.redirect).toBe(new URL("/reset-password", baseURL).href);
      }
      await expect.poll(() => supportRequests.length).toBe(1);
      expect(supportRequests[0]).toMatchObject({ type: "account_support", email: credentials.email, requestType: "password_reset" });
    }, recovery);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Sales " + device + " enables and revokes only a synthetic Vision Studio prospect link", async ({ page, baseURL, browser }, info) => {
    test.setTimeout(75_000);
    const viewport = { width: device === "phone" ? 393 : 1380, height: 852 };
    await page.setViewportSize(viewport);
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales", { controlAuditRecords: true });
    const table = "/rest/v1/vision_decks";
    const publicResource = "/rest/v1/rpc/get_public_vision_deck";
    const eventResource = "/rest/v1/rpc/record_vision_deck_event";
    const shareToken = "c".repeat(64);
    const shareUrl = new URL("/vision/" + shareToken, baseURL!).href;
    const email = "private-prospect@example.invalid";
    const headline = "Fixture vision proposal";
    let row: Record<string, unknown> | undefined;
    const publicEvents: unknown[] = [];
    const patches: Record<string, unknown>[] = [];
    await page.route(origin + table + "**", async (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        row = { ...request.postDataJSON(), id: "fixture-vision-link", status: "draft", share_enabled: false, share_token: shareToken,
          accent_color: "#14c8f2", updated_at: "2026-12-08T10:30:00Z" };
        return route.fulfill({ status: 201, json: row });
      }
      if (request.method() === "PATCH" && row && new URL(request.url()).searchParams.get("id") === "eq.fixture-vision-link") {
        const patch = request.postDataJSON();
        patches.push(patch);
        row = { ...row, ...patch };
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: row ? [row] : [] });
    });
    async function protectPublicView(check: Page) {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
      await check.context().route(origin + publicResource, async (route) => {
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        const requested = route.request().postDataJSON()._share_token;
        if (requested !== shareToken || !row?.share_enabled || row.status !== "ready") return route.fulfill({ headers, json: [] });
        const { id, title, company_name, prospect_name, accent_color, content, published_at } = row;
        return route.fulfill({ headers, json: [{ id, title, company_name, prospect_name, accent_color, content, published_at }] });
      });
      await check.context().route(origin + eventResource, async (route) => {
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        publicEvents.push(route.request().postDataJSON());
        await route.fulfill({ headers, json: null });
      });
    }
    await protectPublicView(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
        writeText: async (value: string) => { document.body.dataset.auditVisionClipboard = value; },
      } });
    });
    const path = "/vision-studio";
    const action = recordWorkflow("overnight-vision-sharing-" + device + "-" + info.project.name, "staff-sales", device, path);
    await page.goto(path);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("New vision deck").click();
    await page.getByRole("textbox", { name: "Headline", exact: true }).fill(headline);
    await page.getByRole("textbox", { name: /^Prospect email/ }).fill(email);
    const publish = button("Publish link");
    const copy = button("Copy");
    const disable = button("Disable");
    await expect(copy).toHaveCount(0);
    await action(publish, "Enable only the fictional prospect link and record its published status", () => publish.click(), async () => {
      await expect(copy).toBeVisible();
      await expect(page.getByText(shareUrl, { exact: true })).toBeVisible();
      expect(patches[0]).toMatchObject({ share_enabled: true, status: "ready", published_at: expect.any(String), prospect_email: email });
    }, table);
    await action(copy, "Put the exact isolated prospect URL on the simulated clipboard", () => copy.click(), () =>
      expect(page.locator("body")).toHaveAttribute("data-audit-vision-clipboard", shareUrl));
    const external = page.getByRole("link", { name: "Open", exact: true }).filter({ visible: true }).last();
    await action(external, "Open the prospect URL from the staff controls", async () => {
      const [popup] = await Promise.all([page.waitForEvent("popup"), external.click()]);
      await expect(popup).toHaveURL(shareUrl);
      await popup.close();
    }, () => expect(copy).toBeVisible());
    const guest = await browser.newPage({ viewport, serviceWorkers: "block" });
    try {
      await isolate(guest, baseURL!);
      await protectPublicView(guest);
      await guest.goto(shareUrl);
      await expect(guest.getByText(headline, { exact: true })).toBeVisible();
      await expect(guest.getByText(email, { exact: true })).toHaveCount(0);
      const next = guest.getByRole("button", { name: "Next slide", exact: true });
      const prospectAction = recordWorkflow("overnight-vision-prospect-" + device + "-" + info.project.name, "signed-out", device, new URL(shareUrl).pathname);
      await prospectAction(next, "Advance the prospect presentation and send only a synthetic slide event", () => next.click(), async () => {
        await expect(guest.getByRole("button", { name: "Previous slide", exact: true })).toBeEnabled();
        await expect.poll(() => publicEvents).toEqual(expect.arrayContaining([
          expect.objectContaining({ _share_token: shareToken, _event_type: "opened" }),
          expect.objectContaining({ _share_token: shareToken, _event_type: "slide_viewed" }),
        ]));
      }, eventResource);
      await action(disable, "Disable only the synthetic share link and remove the staff share controls", () => disable.click(), async () => {
        await expect(copy).toHaveCount(0);
        await expect(publish).toBeVisible();
        expect(patches.at(-1)).toEqual({ share_enabled: false });
      }, table);
      await guest.reload();
      await expect(guest.getByRole("heading", { name: "This vision is not available.", exact: true })).toBeVisible();
      await expect(guest.getByText(headline, { exact: true })).toHaveCount(0);
    } finally {
      await guest.close();
    }
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " sees Wave Assist update an already open platform caption", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const promptCaption = "Show the autumn box products";
    const primary = "Fixture primary caption from Wave Assist";
    const adapted = "Fixture Instagram adaptation";
    const secondAdapted = "Second fixture Instagram adaptation";
    let requests = 0;
    await isolate(page, baseURL!, async (route) => {
      const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      if (!Buffer.from(encoded, "base64url").toString("utf8").includes("waveAssist_createServerFn_handler")) return false;
      requests++;
      await route.fulfill({ json: { result: { suggestion: primary, primaryCaption: primary, variants: [{ platform: "instagram", caption: requests === 1 ? adapted : secondAdapted }] } } });
      return true;
    });
    await useFixture(page, "staff-media", { controlAuditRecords: true, mediaDraft: true });
    const resource = "/rest/v1/post_variants";
    const variantWrites: { id: string | null, caption?: string }[] = [];
    const statusWrites: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.origin !== origin || request.method() !== "PATCH") return;
      const body = request.postDataJSON();
      if (url.pathname === resource) variantWrites.push({ id: url.searchParams.get("id"), caption: body.caption });
      if (url.pathname === "/rest/v1/content_items" && body.status) statusWrites.push(body.status);
    });
    const path = "/create?id=" + auditDraftId;
    const action = recordWorkflow("overnight-caption-assist-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const caption = page.getByRole("textbox", { name: "Caption", exact: true });
    const assist = page.getByRole("button", { name: "Draft with Wave Assist", exact: true });
    const accounts = page.locator("summary").filter({ hasText: /^Accounts and captions/ });
    const variant = page.getByRole("textbox", { name: "Instagram caption", exact: true });
    await action(accounts, "Expose the already-saved Instagram variant", () => accounts.click(), () => expect(variant).toHaveValue("Synthetic caption"));
    await action(caption, "Enter a fictional brief for the profile’s caption generator", () => caption.fill(promptCaption), () => expect(caption).toHaveValue(promptCaption));
    await action(assist, "Draft platform copy for review and update the visible editor without reloading", () => assist.click(), async () => {
      await expect(page.getByText("Wave Assist prepared a Brand Voice draft and platform adaptations for review.", { exact: true })).toBeVisible();
      expect(requests).toBe(1);
      expect(variantWrites).toContainEqual({ id: "eq.fixture-variant", caption: adapted });
      await expect(caption).toHaveValue(primary);
      await expect(variant).toHaveValue(adapted);
    }, "waveAssist");
    const custom = "Fixture human-edited Instagram caption";
    await action(variant, "Edit just the platform-specific copy", () => variant.fill(custom), () => expect(variant).toHaveValue(custom));
    await action(assist, "Preserve unsaved text when a second generated variant arrives", () => assist.click(), async () => {
      await expect.poll(() => variantWrites.some((write) => write.caption === secondAdapted)).toBe(true);
      await expect(assist).toBeEnabled();
      await expect(variant).toHaveValue(custom);
    }, "waveAssist");
    const save = page.getByRole("button", { name: "Save caption", exact: true });
    await action(save, "Save the exact edited caption on the same Instagram variant", () => save.click(), async () => {
      await expect(save).toBeDisabled();
      expect(variantWrites).toContainEqual({ id: "eq.fixture-variant", caption: custom });
      await expect(caption).toHaveValue(primary);
    }, resource);
    await page.reload();
    await accounts.click();
    await expect(caption).toHaveValue(primary);
    await expect(variant).toHaveValue(custom);
    expect(statusWrites).toEqual([]);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Sales " + device + " stores Vision deliverable detail and reordered roadmap phases", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales", { controlAuditRecords: true });
    const table = "/rest/v1/vision_decks";
    const updates: unknown[] = [];
    page.on("request", (request) => {
      if (request.url().startsWith(origin + table + "?") && request.method() === "PATCH") updates.push(request.postDataJSON());
    });
    const path = "/vision-studio";
    const action = recordWorkflow("overnight-vision-roadmap-" + device + "-" + info.project.name, "staff-sales", device, path);
    await page.goto(path);
    await page.getByRole("button", { name: "New vision deck", exact: true }).click();
    const experience = page.getByRole("tab", { name: "Experience", exact: true });
    const addDeliverable = page.getByRole("button", { name: "Add deliverable", exact: true });
    await action(experience, "Open the prospective content system and production roadmap", () => experience.click(), () => expect(addDeliverable).toBeVisible());
    const originalDeliverables = await page.getByPlaceholder("Deliverable", { exact: true }).count();
    const title = page.getByPlaceholder("Deliverable", { exact: true }).last();
    const category = page.getByPlaceholder("Platform", { exact: true }).last();
    const details = page.getByPlaceholder("What this deliverable does…", { exact: true }).last();
    await action(addDeliverable, "Add a single new deliverable", () => addDeliverable.click(), () => expect(title).toHaveValue("New deliverable"));
    const fill = (element: Locator, name: string, value: string) => action(element, name,
      () => element.fill(value), () => expect(element).toHaveValue(value));
    const quantity = page.getByRole("spinbutton", { name: `Deliverable ${originalDeliverables + 1} quantity`, exact: true });
    const deliverableTitle = "Fixture portrait series";
    await fill(quantity, "Set the synthetic deliverable quantity", "3");
    await fill(title, "Name the added deliverable", deliverableTitle);
    await fill(category, "Assign the new deliverable to a channel", "Instagram");
    await fill(details, "Describe the expected format and coverage", "Three examples for the fixture shoot");
    const roadmap = page.getByRole("button", { name: /^Roadmap/ });
    const addPhase = page.getByRole("button", { name: "Add phase", exact: true });
    await action(roadmap, "Expand the production phases", () => roadmap.click(), () => expect(addPhase).toBeVisible());
    const phaseInputs = page.getByRole("textbox", { name: /^Phase \d+ name$/ });
    const originalPhases = await phaseInputs.count();
    await action(addPhase, "Add a fictional post-production phase", () => addPhase.click(), () => expect(phaseInputs).toHaveCount(originalPhases + 1));
    const todo = "Fixture color review";
    await fill(phaseInputs.last(), "Name the new phase", todo);
    const timing = page.getByRole("textbox", { name: `Phase ${originalPhases + 1} timing`, exact: true });
    const phaseDetails = page.getByRole("textbox", { name: `Phase ${originalPhases + 1} details`, exact: true });
    await fill(timing, "Set the fictional stage timing", "Week 4");
    await fill(phaseDetails, "Describe the editorial review", "Review the fixture grade and exports");
    const up = page.getByRole("button", { name: "Move phase up", exact: true }).last();
    await action(up, "Move the phase up one slot without changing its contents", () => up.click(), async () => {
      await expect(phaseInputs.nth(originalPhases - 1)).toHaveValue(todo);
      await expect(page.getByRole("textbox", { name: `Phase ${originalPhases} timing`, exact: true })).toHaveValue("Week 4");
    });
    await action(addPhase, "Add a second temporary phase to remove", () => addPhase.click(), () => expect(phaseInputs.last()).toHaveValue("New phase"));
    const remove = page.getByRole("button", { name: "Remove phase", exact: true }).last();
    await action(remove, "Remove only the temporary phase", () => remove.click(), async () => {
      await expect(phaseInputs).toHaveCount(originalPhases + 1);
      await expect(phaseInputs.nth(originalPhases - 1)).toHaveValue(todo);
    });
    const save = page.getByRole("button", { name: "Save", exact: true });
    await action(save, "Persist the deliverable and exact roadmap order as a private deck", () => save.click(), async () => {
      await expect(page.getByText("Vision deck saved.", { exact: true })).toBeVisible();
      expect(updates).toHaveLength(1);
      const payload = updates[0] as { content: { timeline: unknown[]; plan: { deliverables: unknown[] } } };
      expect(payload.content.timeline).toHaveLength(originalPhases + 1);
      expect(payload.content.timeline[originalPhases - 1]).toMatchObject({ phase: todo, timing: "Week 4", detail: "Review the fixture grade and exports" });
      expect(payload.content.plan.deliverables.at(-1)).toMatchObject({ title: deliverableTitle, quantity: 3, platform: "Instagram", description: "Three examples for the fixture shoot" });
    }, table);
    await page.reload();
    await experience.click();
    await expect(title).toHaveValue(deliverableTitle);
    await roadmap.click();
    await expect(phaseInputs.nth(originalPhases - 1)).toHaveValue(todo);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Client " + device + " reads and clears only workspace notifications with rollback on error", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 360 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "client", { controlAuditRecords: true });
    const resource = "/rest/v1/notifications";
    const userId = "00000000-0000-4000-8000-000000000001";
    const notifications = [
      { id: "fixture-notice-one", title: "Synthetic deliverable ready", body: "A fictional asset is ready to review", read_at: null as string | null },
      { id: "fixture-notice-two", title: "Synthetic request updated", body: "A fictional request was answered", read_at: null as string | null },
      { id: "fixture-notice-three", title: "Synthetic earlier notice", body: "An earlier fictional update", read_at: "2026-12-07T10:00:00Z" },
    ].map((row) => ({ ...row, user_id: userId, workspace_id: workspaceId, created_at: "2026-12-07T09:00:00Z" }));
    const reads: URLSearchParams[] = [];
    const patches: URLSearchParams[] = [];
    let clearRequests = 0;
    let rejectClear: () => void = () => {};
    const waitForRejection = new Promise<void>((resolve) => { rejectClear = resolve; });
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      if (request.method() === "GET") {
        reads.push(query);
        return route.fulfill({ json: notifications });
      }
      if (request.method() !== "PATCH") return route.abort("blockedbyclient");
      patches.push(query);
      const id = query.get("id");
      if (!id && ++clearRequests === 1) {
        await waitForRejection;
        return route.fulfill({ status: 503, json: { message: "Synthetic clear request unavailable" } });
      }
      for (const row of notifications) {
        if (!row.read_at && (!id || id === "eq." + row.id)) row.read_at = request.postDataJSON().read_at;
      }
      return route.fulfill({ status: 204 });
    });
    const path = "/home";
    const action = recordWorkflow("overnight-client-notices-" + device + "-" + info.project.name, "client", device, path);
    await page.goto(path);
    const bell = page.getByRole("button", { name: "Notifications", exact: true }).filter({ visible: true });
    const panel = page.getByRole("dialog", { name: "Notifications", exact: true });
    const clear = panel.getByRole("button", { name: "Clear all", exact: true });
    const first = panel.getByRole("button", { name: /^Synthetic deliverable ready/ });
    await action(bell, "Open the scoped workspace notification list within the viewport", () => bell.click(), async () => {
      await expect(first).toBeVisible();
      await expect(bell).toHaveText("2");
      const box = await panel.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
      expect(reads[0].get("user_id")).toBe("eq." + userId);
      expect(reads[0].get("workspace_id")).toBe("eq." + workspaceId);
      expect(reads[0].has("or")).toBe(false);
    });
    await action(first, "Mark only the opened notification read", () => first.click(), async () => {
      await expect(bell).toHaveText("1");
      expect(patches).toHaveLength(1);
      expect(patches[0].get("id")).toBe("eq.fixture-notice-one");
    }, resource);
    await action(clear, "Restore unread notifications when a synthetic clear fails", async () => {
      try {
        await clear.click();
        await expect(bell).toHaveText("");
        await expect.poll(() => clearRequests).toBe(1);
      } finally { rejectClear(); }
    }, async () => {
      await expect(page.getByText("Notifications could not be cleared.", { exact: true })).toBeVisible();
      await expect(bell).toHaveText("1");
      await expect(clear).toBeEnabled();
    }, resource);
    await action(clear, "Clear only the remaining unread notifications in the workspace", () => clear.click(), async () => {
      await expect(page.getByText("Notifications marked as read.", { exact: true })).toBeVisible();
      await expect(bell).toHaveText("");
      expect(patches).toHaveLength(3);
      for (const patch of patches) {
        expect(patch.get("user_id")).toBe("eq." + userId);
        expect(patch.get("workspace_id")).toBe("eq." + workspaceId);
        expect(patch.get("read_at")).toBe("is.null");
      }
    }, resource);
    await action(bell, "Dismiss the notification panel with Escape", () => page.keyboard.press("Escape"), () => expect(panel).toHaveCount(0));
    await bell.click();
    await expect(panel).toBeVisible();
    await page.mouse.click(page.viewportSize()!.width - 5, page.viewportSize()!.height - 5);
    await expect(panel).toHaveCount(0);
    await page.reload();
    await bell.click();
    await expect(first).toBeVisible();
    await expect(clear).toHaveCount(0);
    await expect(bell).toHaveText("");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " retries Trend discovery and carries a source into a private draft", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const title = "Fixture autumn production clip";
    const url = "https://www.instagram.com/reel/WaveOSFixtureOnly/";
    const excerpt = "A fictional production example with sourced framing.";
    const recorded: unknown[] = [];
    let providerAvailable = false;
    await isolate(page, baseURL!, async (route) => {
      const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      if (!Buffer.from(encoded, "base64url").toString("utf8").includes("discoverTrends_createServerFn_handler")) return false;
      recorded.push(fromJSON(route.request().postDataJSON()));
      if (!providerAvailable) {
        await route.fulfill({ status: 503, body: "Fixture source unavailable" });
        return true;
      }
      await route.fulfill({ json: { result: { trends: [
        { id: "fixture-trend", title, url, source: "Fixture public catalog", excerpt, publishedAt: "2026-12-06",
          observedAt: "2026-12-08T10:30:00Z", type: "topic", status: "unknown", licensing: "unknown" },
        { id: "unsupported-source", title: "Unrecognized fixture video URL", url: "https://source.fixture.invalid/video", source: "Fixture", excerpt },
      ], supporting: [], status: "available", message: "Fixture provider returned one supported source." } } });
      return true;
    });
    await useFixture(page, "owner", { controlAuditRecords: true });
    const path = "/trending-now";
    const action = recordWorkflow("overnight-trends-recovery-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const retry = button("Retry source check");
    const search = page.getByRole("textbox", { name: "Search trends", exact: true });
    await expect(page.getByRole("heading", { name: "Research provider unavailable", exact: true })).toBeVisible();
    const broader = button("Use broader discovery");
    await action(broader, "Fill a broader starting query after a fixture provider error", () => broader.click(), () => expect(search).toHaveValue("behind the scenes storytelling"));
    providerAvailable = true;
    await action(retry, "Retry research with the broader query and preserve source verification", () => retry.click(), async () => {
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      await expect(page.getByText("Unrecognized fixture video URL", { exact: true })).toHaveCount(0);
      expect(recorded.at(-1)).toMatchObject({ data: { workspaceId, query: "behind the scenes storytelling", filters: { days: 30 } } });
    }, "discoverTrends");
    const filters = button("Trend filters");
    const niche = page.getByLabel("Industry / niche", { exact: true });
    await action(filters, "Open public discovery filters", () => filters.click(), () => expect(niche).toBeVisible());
    await action(niche, "Set the synthetic production industry filter", () => niche.fill("Film production"), () => expect(niche).toHaveValue("Film production"));
    await action(search, "Enter a tailored discovery query", () => search.fill("autumn production"), () => expect(search).toHaveValue("autumn production"));
    const submit = button("Search videos");
    await action(submit, "Send the scoped query and industry to the synthetic research handler", () => submit.click(), async () => {
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      expect(recorded.at(-1)).toMatchObject({ data: { workspaceId, query: "autumn production", filters: { niche: "Film production" } } });
    }, "discoverTrends");
    const save = button("Save " + title);
    await action(save, "Save the source in this workspace’s current browser session", () => save.click(), async () => {
      const saved = await page.evaluate((id) => JSON.parse(sessionStorage.getItem("waveos-trends-v3-" + id) ?? "{}").saved, workspaceId);
      expect(saved).toMatchObject([{ id: "fixture-trend", url }]);
    });
    await page.reload();
    const savedTab = page.getByRole("tab", { name: "Saved Trends", exact: true });
    await action(savedTab, "Recover the saved source in the same session after reload", () => savedTab.click(), () => expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible());
    const adapt = button("Adapt for my brand");
    const sources = page.locator("summary").filter({ hasText: /^Sources & evidence$/ });
    await action(adapt, "Open the exact saved source for adaptation", () => adapt.click(), () => expect(sources).toBeVisible());
    await action(sources, "Disclose the source link, observed date, and evidence limitations", () => sources.click(), async () => {
      const evidence = sources.locator("..");
      await expect(evidence.getByText(excerpt, { exact: true })).toBeVisible();
      await expect(evidence.getByText(/commercial audio rights are unavailable/)).toBeVisible();
      await expect(evidence.locator('a[href="' + url + '"]').first()).toBeVisible();
    });
    const compose = button("Create Post");
    await action(compose, "Carry the selected source and workspace into Create Post", () => compose.click(), async () => {
      await expect(page).toHaveURL(/\/create\?/);
      const params = new URL(page.url()).searchParams;
      expect(params.get("briefWorkspace")).toBe(workspaceId);
      expect(params.get("brief")).toContain(url);
      await expect(page.getByRole("textbox", { name: "Post title", exact: true })).toBeVisible();
    });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Client " + device + " retries Frame.io media and keeps project links available", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "client", { controlAuditRecords: true });
    const resource = "/api/frameio/media";
    const label = "Fixture Frame.io delivery";
    const folder = "Fixture parent / Approved edits";
    const title = "Fixture portrait cut.mp4";
    const viewUrl = "https://frame-link.fixture.invalid/review/approved";
    const thumbnail = "https://frame-link.fixture.invalid/expired-thumbnail";
    const requests: unknown[] = [];
    await page.route(new URL(resource, baseURL).href, async (route) => {
      if (route.request().method() !== "POST") return route.abort("blockedbyclient");
      const body = route.request().postDataJSON();
      requests.push(body);
      if (body.action === "status") return route.fulfill({ json: { configured: true, connected: true, label } });
      if (body.action !== "list") return route.abort("blockedbyclient");
      if (requests.length === 2) return route.fulfill({ status: 503, json: { error: "Fixture provider unavailable" } });
      await route.fulfill({ json: { label, files: [
        { id: "fixture-clip", name: title, mediaType: "video/mp4", sizeBytes: 1024, thumbnailUrl: thumbnail,
          viewUrl, width: 1080, height: 1920, durationSeconds: 10, folderPath: folder.split(" / ") },
        { id: "fixture-no-link", name: "Fixture private attachment", mediaType: "application/pdf", sizeBytes: 512,
          thumbnailUrl: null, viewUrl: "http://frame-link.fixture.invalid/unsafe", folderPath: [] },
      ] } });
    });
    let expiredThumbRequests = 0;
    await page.route(thumbnail, (route) => { expiredThumbRequests++; return route.fulfill({ status: 410 }); });
    const path = "/deliveries";
    const action = recordWorkflow("overnight-deliveries-frameio-" + device + "-" + info.project.name, "client", device, path);
    await page.goto(path);
    const networkError = page.getByRole("alert").filter({ hasText: "Connected media is temporarily unavailable." });
    const retry = networkError.getByRole("button", { name: "Try again", exact: true });
    const links = page.locator("#delivery-links");
    const fixtureLink = links.getByText("Sample approved media", { exact: true });
    const card = page.getByRole("article").filter({ hasText: title });
    const privateCard = page.getByRole("article").filter({ hasText: "Fixture private attachment" });
    await expect(fixtureLink).toBeVisible();
    await action(retry, "Restore connected media after the isolated listing failure", () => retry.click(), async () => {
      await expect(page.getByRole("heading", { name: label, exact: true })).toBeVisible();
      await expect(card.getByText(folder, { exact: true })).toBeVisible();
      await expect(networkError).toHaveCount(0);
      await expect(fixtureLink).toBeVisible();
      expect(requests).toEqual([
        { action: "status", workspaceId }, { action: "list", workspaceId, query: "" },
        { action: "status", workspaceId }, { action: "list", workspaceId, query: "" },
      ]);
    }, resource);
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => expiredThumbRequests).toBe(1);
    await expect(card.getByRole("img", { name: title })).toHaveCount(0);
    const external = card.getByRole("link", { name: "Open in Frame.io", exact: true });
    await expect(external).toHaveAttribute("href", viewUrl);
    await expect(privateCard.getByRole("link", { name: "Open in Frame.io", exact: true })).toHaveCount(0);
    await external.evaluate((node) => node.addEventListener("click", (event) => {
      event.preventDefault();
      node.ownerDocument.body.dataset.auditFrameLink = (node as HTMLAnchorElement).href;
    }, { once: true }));
    await action(external, "Activate only the isolated HTTPS Frame.io review destination", () => external.click(), () =>
      expect(page.locator("body")).toHaveAttribute("data-audit-frame-link", viewUrl));
    await expect(page).toHaveURL(/\/deliveries$/);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " retries a workspace water accent save while preserving the palette", async ({ page, baseURL }, info) => {
    test.setTimeout(58_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const resource = "/rest/v1/workspace_branding";
    const previous = "#4DB8FF";
    const proposed = "#F43F5E";
    let row = { workspace_id: workspaceId, logo_path: null, accent_color: previous };
    const writes: unknown[] = [];
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: row });
      if (request.method() !== "POST") return route.abort("blockedbyclient");
      writes.push(request.postDataJSON());
      if (writes.length === 1) return route.fulfill({ status: 503, json: { message: "Fixture workspace save unavailable" } });
      row = request.postDataJSON();
      await route.fulfill({ status: 201 });
    });
    const path = "/settings";
    const action = recordWorkflow("overnight-workspace-accent-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const field = page.getByRole("textbox", { name: "Brand accent hex value", exact: true });
    const swatch = page.getByRole("button", { name: "Use " + proposed, exact: true });
    const preview = page.getByRole("img", { name: "Water glow preview", exact: true });
    const save = page.getByRole("button", { name: "Save workspace style", exact: true });
    const shell = page.locator(".waveos-app-shell");
    const colors = () => shell.evaluate((node) => {
      const computed = getComputedStyle(node);
      return { base: computed.backgroundColor, primary: computed.getPropertyValue("--primary").trim(),
        foreground: computed.color, water: computed.getPropertyValue("--waveos-water-flow").trim() };
    });
    await expect(field).toHaveValue(previous);
    await expect.poll(colors).toMatchObject({ water: previous });
    const original = await colors();
    const previousPreview = await preview.getAttribute("style");
    await action(swatch, "Preview the requested accent locally before saving", () => swatch.click(), async () => {
      await expect(field).toHaveValue(proposed);
      expect(await preview.getAttribute("style")).not.toBe(previousPreview);
      expect(await colors()).toEqual(original);
      expect(writes).toHaveLength(0);
    });
    await action(save, "Keep the selected preview after a synthetic save failure", () => save.click(), async () => {
      await expect(page.getByText("Fixture workspace save unavailable", { exact: true })).toBeVisible();
      await expect(field).toHaveValue(proposed);
      expect(await colors()).toEqual(original);
    }, resource);
    await action(save, "Save the exact workspace accent without changing the dashboard palette", () => save.click(), async () => {
      await expect(page.getByText("Workspace branding updated.", { exact: true })).toBeVisible();
      await expect.poll(colors).toEqual({ ...original, water: proposed });
      expect(writes).toEqual([row, row]);
      expect(row).toEqual({ workspace_id: workspaceId, logo_path: null, accent_color: proposed });
    }, resource);
    await page.reload();
    await expect(field).toHaveValue(proposed);
    await expect.poll(colors).toEqual({ ...original, water: proposed });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " keeps independent competitor evidence separate from brand research", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const urlA = "https://example.com/waveos-fixture-a";
    const urlB = "https://example.org/waveos-fixture-b";
    const story = "Film a short production timeline";
    const methodology = "Fixture evidence uses only the supplied public sources.";
    const limits = "Comparative private account metrics are unavailable.";
    const date = "2026-12-08T10:30:00Z";
    const reports = [
      { company: "Fixture North Studio", industry: "Video production", market: "New York", website: urlA, channels: [],
        sections: [{ title: "Public portfolio", findings: [{ text: "Fixture public portfolio example", sources: [urlA] }] }],
        ideas: [{ text: story, sources: [urlA] }], limitations: [limits] },
      { company: "Fixture South Studio", industry: "Video production", market: "New York", website: urlB, channels: [],
        sections: [], ideas: [], limitations: [limits] },
    ];
    const calls: Array<{ kind: "brand" | "independent"; body: unknown }> = [];
    await isolate(page, baseURL!, async (route) => {
      const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      const handler = Buffer.from(encoded, "base64url").toString("utf8");
      if (handler.includes("compareBusinessesIndependent_createServerFn_handler")) {
        calls.push({ kind: "independent", body: fromJSON(route.request().postDataJSON()) });
        await route.fulfill({ json: { result: { inputUrlA: urlA, inputUrlB: urlB, researchedAt: date, methodology,
          comparison: { businessA: reports[0], businessB: reports[1], comparison: [], opportunities: [], limitations: [limits] },
        } } });
        return true;
      }
      if (!handler.includes("researchCompetitor_createServerFn_handler")) return false;
      calls.push({ kind: "brand", body: fromJSON(route.request().postDataJSON()) });
      if (calls.length === 1) {
        await route.fulfill({ status: 503, body: "Fixture research provider unavailable" });
        return true;
      }
      await route.fulfill({ json: { result: { report: reports[0], inputUrl: urlA, portfolioUrls: [urlA], researchedAt: date, methodology } } });
      return true;
    });
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const draftResource = "/rest/v1/workflow_drafts";
    const drafts: unknown[] = [];
    page.on("request", (request) => {
      if (request.url().startsWith(origin + draftResource) && ["POST", "PATCH"].includes(request.method())) drafts.push(request.postDataJSON());
    });
    const path = "/competitive-intelligence";
    const action = recordWorkflow("overnight-competitive-research-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
    const overview = button("Competitive overview");
    const entry = button("Add first competitor");
    await action(overview, "Open Competitive Intelligence overview before starting a comparison", () => overview.click(), () => expect(entry).toBeVisible());
    const competitor = page.getByRole("textbox", { name: "Competitor website, Google listing or social profile", exact: true });
    await action(entry, "Open brand-aware competitor research", () => entry.click(), () => expect(competitor).toBeVisible());
    const analyze = button("Analyze Competitor");
    await expect(analyze).toBeDisabled();
    await action(competitor, "Enter the first reserved synthetic public URL", () => competitor.fill(urlA), () => expect(analyze).toBeEnabled());
    const error = page.getByRole("main").locator("p[role=alert]");
    await action(analyze, "Keep the source after a research provider failure", () => analyze.click(), async () => {
      await expect(error).toBeVisible();
      await expect(competitor).toHaveValue(urlA);
    }, "researchCompetitor");
    const brandHeading = page.getByRole("heading", { name: reports[0].company, exact: true }).first();
    await action(analyze, "Show the sourced company report after retry", () => analyze.click(), async () => {
      await expect(brandHeading).toBeVisible();
      await expect(error).toHaveCount(0);
      expect(calls[1]).toMatchObject({ kind: "brand", body: { data: { url: urlA, workspaceId } } });
    }, "researchCompetitor");
    const method = page.locator("summary").filter({ hasText: /^Methodology and coverage$/ });
    await action(method, "Show brand research evidence limitations beside the result", () => method.click(), () => expect(page.getByText(methodology, { exact: true })).toBeVisible());
    const neutral = button(/^Compare Two Businesses/);
    const firstUrl = page.getByRole("textbox", { name: "Business A", exact: true });
    const secondUrl = page.getByRole("textbox", { name: "Business B", exact: true });
    await action(neutral, "Switch to an independent comparison without removing the brand report", () => neutral.click(), async () => {
      await expect(firstUrl).toBeVisible();
      await expect(brandHeading).toHaveCount(0);
    });
    await action(firstUrl, "Enter independent source A", () => firstUrl.fill(urlA), () => expect(firstUrl).toHaveValue(urlA));
    await action(secondUrl, "Enter independent source B", () => secondUrl.fill(urlB), () => expect(secondUrl).toHaveValue(urlB));
    const compare = button("Compare Businesses");
    const comparison = page.getByRole("heading", { name: `${reports[0].company} vs ${reports[1].company}`, exact: true });
    await action(compare, "Render both independent sources with workspace Brand Voice excluded", () => compare.click(), async () => {
      await expect(comparison).toBeVisible();
      await expect(page.getByText(/Workspace Brand Voice excluded/)).toBeVisible();
      const request = calls.at(-1) as { kind: string; body: { data: object } };
      expect(request.kind).toBe("independent");
      expect(request.body.data).toEqual({ urlA, urlB, workspaceId });
      expect(drafts).toHaveLength(0);
    }, "compareBusinessesIndependent");
    const save = button("Save draft");
    await action(save, "Save only the explicit private draft with both research modes", () => save.click(), async () => {
      await expect(page.getByText("Private server draft saved.", { exact: true })).toBeVisible();
      expect(drafts.at(-1)).toMatchObject({ payload: { researchMode: "independent", independentUrlA: urlA, independentUrlB: urlB,
        independentResult: { methodology }, researchResults: [{ inputUrl: urlA }],
      } });
    }, draftResource);
    const brand = button(/^My Brand vs Competitor/);
    await action(brand, "Return to the existing brand report", () => brand.click(), () => expect(brandHeading).toBeVisible());
    const make = button("Create this content");
    await action(make, "Send the exact cited content idea into the matching workspace composer", () => make.click(), async () => {
      await expect(page).toHaveURL(/\/create\?/);
      const params = new URL(page.url()).searchParams;
      expect(params.get("briefWorkspace")).toBe(workspaceId);
      expect(params.get("brief")).toBe(story);
    });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " manages an invitation through the isolated client profile", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const email = "invited-fixture@example.invalid";
    const inviteId = "00000000-0000-4000-8000-000000000099";
    const token = "synthetic-invite-token-only";
    const link = new URL("/accept-invite?token=" + token, baseURL!).href;
    const invite = { invite_id: inviteId, email, first_name: "Example", last_name: "Invite", workspace_role: "editor",
      status: "pending", expires_at: "2027-01-09T10:00:00Z", created_at: "2026-12-08T10:00:00Z", resend_count: 0, account_state: "invited" };
    const calls: Array<{ name: string; data: unknown }> = [];
    const actions = ["get_client_member_directory", "get_client_invite_overview", "admin_set_client_invite_access", "revoke_invite", "resend_invite"];
    for (const name of actions) {
      await page.route(origin + "/rest/v1/rpc/" + name, async (route) => {
        const data = route.request().postDataJSON();
        calls.push({ name, data });
        switch (name) {
          case "get_client_member_directory": return route.fulfill({ json: [] });
          case "get_client_invite_overview": return route.fulfill({ json: [invite] });
          case "admin_set_client_invite_access":
            invite.workspace_role = data._access === "client_admin" ? "admin" : "editor";
            return route.fulfill({ json: null });
          case "revoke_invite":
            invite.status = "revoked";
            return route.fulfill({ json: null });
          case "resend_invite":
            invite.status = "pending";
            invite.resend_count++;
            return route.fulfill({ json: [{ raw_token: token }] });
        }
      });
    }
    const emailCalls: unknown[] = [];
    await page.route(origin + "/functions/v1/transactional-email", async (route) => {
      if (route.request().method() !== "POST") return route.abort("blockedbyclient");
      emailCalls.push(route.request().postDataJSON());
      await route.fulfill({ json: { configured: false, sent: 0 } });
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => {
        document.body.dataset.auditInviteClipboard = value;
      } } });
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-client-invite-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const open = page.getByRole("dialog").getByRole("button", { name: /^invites$/i });
    const row = page.getByRole("listitem").filter({ hasText: email });
    await action(open, "Open the selected client’s synthetic invitation list", () => open.click(), async () => {
      await expect(row.getByText("Invited", { exact: true })).toBeVisible();
      expect(calls).toContainEqual({ name: "get_client_invite_overview", data: { _workspace_id: workspaceId } });
      expect(emailCalls).toHaveLength(0);
    }, "get_client_invite_overview");
    const admin = row.getByRole("switch", { name: "Set " + email + " as Client Admin", exact: true });
    await action(admin, "Assign Client Admin only to the pending synthetic invitation", () => admin.click(), async () => {
      await expect(admin).toHaveAttribute("aria-checked", "true");
      expect(calls).toContainEqual({ name: "admin_set_client_invite_access", data: { _invite_id: inviteId, _access: "client_admin" } });
    }, "admin_set_client_invite_access");
    await action(admin, "Return the pending invitation to Client Second Account", () => admin.click(), async () => {
      await expect(admin).toHaveAttribute("aria-checked", "false");
      expect(calls).toContainEqual({ name: "admin_set_client_invite_access", data: { _invite_id: inviteId, _access: "client_second_account" } });
    }, "admin_set_client_invite_access");
    const revoke = row.getByRole("button", { name: "Revoke", exact: true });
    await action(revoke, "Revoke the test link without changing any account membership", () => revoke.click(), async () => {
      await expect(row.getByText("Revoked", { exact: true })).toBeVisible();
      await expect(admin).toHaveCount(0);
      expect(calls).toContainEqual({ name: "revoke_invite", data: { _invite_id: inviteId } });
    }, "revoke_invite");
    const resend = row.getByRole("button", { name: "Regenerate & resend", exact: true });
    const result = page.getByRole("dialog", { name: "Invite ready", exact: true });
    await action(resend, "Regenerate that same invitation and offer a private link when delivery is unavailable", () => resend.click(), async () => {
      await expect(result.getByRole("textbox")).toHaveValue(link);
      await expect(result.getByText(email, { exact: true })).toBeVisible();
      expect(calls).toContainEqual({ name: "resend_invite", data: { _invite_id: inviteId, _extend_days: 14 } });
      expect(emailCalls).toEqual([{ type: "invite", inviteId, url: link }]);
    }, "resend_invite");
    const copy = result.getByRole("button", { name: "Copy", exact: true });
    await action(copy, "Copy the fixture link without opening it or sending a real message", () => copy.click(), () =>
      expect(page.locator("body")).toHaveAttribute("data-audit-invite-clipboard", link));
    const done = result.getByRole("button", { name: "Done", exact: true });
    const profile = page.getByRole("button", { name: "Open Fixture client profile", exact: true });
    await action(done, "Return to the client list when the private link closes", () => done.click(), async () => {
      await expect(result).toHaveCount(0);
      await expect(profile).toBeVisible();
    });
    await profile.click();
    await open.click();
    await expect(row.getByText("Invited", { exact: true })).toBeVisible();
    await page.goto(path);
    await open.click();
    await expect(row.getByText("Invited", { exact: true })).toBeVisible();
    expect(emailCalls).toHaveLength(1);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Inactive subscriber " + device + " selects an annual plan and retries an isolated checkout handoff", async ({ page, baseURL }, info) => {
    test.setTimeout(58_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const checkoutUrl = new URL("/waveos-fixture-checkout", baseURL!).href;
    const calls: unknown[] = [];
    await isolate(page, baseURL!, async (route) => {
      const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      const handler = Buffer.from(encoded, "base64url").toString("utf8");
      if (handler.includes("getSocialSubscription_createServerFn_handler")) {
        await route.fulfill({ json: { result: { subscription: null, plans: {}, connectedAccounts: 0, invoices: [] } } });
        return true;
      }
      if (!handler.includes("createSocialSubscriptionCheckout_createServerFn_handler")) return false;
      calls.push(fromJSON(route.request().postDataJSON()));
      await route.fulfill({ json: { result: { url: calls.length === 1 ? null : checkoutUrl } } });
      return true;
    });
    await useFixture(page, "inactive", { controlAuditRecords: true });
    await page.route(checkoutUrl, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><h1>Isolated checkout handoff</h1>" }));
    const path = "/settings";
    const action = recordWorkflow("overnight-billing-handoff-" + device + "-" + info.project.name, "inactive", device, path);
    await page.goto(path);
    const section = page.locator("section").filter({ has: page.getByRole("heading", { name: "Plan and billing", exact: true }) });
    const interval = section.getByRole("switch");
    const annual = section.getByRole("button", { name: "$797.89 / year · save 5%", exact: true });
    await expect(interval).toHaveAttribute("aria-checked", "false");
    await action(interval, "Select annual billing and show the correct Current plan price", () => interval.click(), async () => {
      await expect(interval).toHaveAttribute("aria-checked", "true");
      await expect(annual).toBeVisible();
      await expect(section.getByRole("button", { name: "$69.99 / month", exact: true })).toHaveCount(0);
      expect(calls).toHaveLength(0);
    });
    await action(annual, "Keep selected pricing when the synthetic checkout returns no link", () => annual.click(), async () => {
      await expect(page.getByText("Stripe did not return a checkout link.", { exact: true })).toBeVisible();
      await expect(annual).toBeEnabled();
      expect(calls[0]).toMatchObject({ data: { workspaceId, plan: "full", interval: "annual" } });
    }, "createSocialSubscriptionCheckout");
    await action(annual, "Follow only the isolated URL returned for the same checkout request", () => annual.click(), async () => {
      await expect(page).toHaveURL(checkoutUrl);
      await expect(page.getByRole("heading", { name: "Isolated checkout handoff", exact: true })).toBeVisible();
      expect(calls).toEqual([calls[0], calls[0]]);
    }, "createSocialSubscriptionCheckout");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " creates and pauses a complimentary access code only in the fixture", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const code = "FIXTURE-WAIVER-NOT-USABLE";
    const codeId = "00000000-0000-4000-8000-000000000098";
    const label = "Example internal pilot";
    const writes: unknown[] = [];
    const toggles: unknown[] = [];
    let listed = false;
    let active = true;
    await isolate(page, baseURL!, async (route) => {
      const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      const handler = Buffer.from(encoded, "base64url").toString("utf8");
      if (handler.includes("listComplimentaryAccessCodes_createServerFn_handler")) {
        await route.fulfill({ json: { result: listed ? [{ id: codeId, label, code_hint: "ABLE", plan: "full",
          max_redemptions: 2, redemption_count: 0, is_active: active, grants: [] }] : [] } });
        return true;
      }
      if (handler.includes("createComplimentaryAccessCode_createServerFn_handler")) {
        writes.push(fromJSON(route.request().postDataJSON()));
        if (writes.length === 1) await route.fulfill({ status: 503, body: "Fixture code service unavailable" });
        else {
          listed = true;
          await route.fulfill({ json: { result: { code } } });
        }
        return true;
      }
      if (handler.includes("setComplimentaryAccessCodeActive_createServerFn_handler")) {
        const body = fromJSON(route.request().postDataJSON());
        toggles.push(body);
        active = body.data.active;
        await route.fulfill({ json: { result: { active } } });
        return true;
      }
      return false;
    });
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
        writeText: async (value: string) => { document.body.dataset.auditCodeClipboard = value; },
      } });
    });
    const path = "/os-data";
    const action = recordWorkflow("overnight-complimentary-code-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const open = page.getByRole("button", { name: /^Complimentary WaveOS access/ });
    const create = button("Create code");
    await action(open, "Expand owner-only complimentary access controls", () => open.click(), () => expect(create).toBeDisabled());
    const tier = page.getByRole("combobox", { name: "WaveOS tier", exact: true });
    await action(tier, "Select the Current entitlement for the fixture code", () => tier.selectOption("full"), () => expect(tier).toHaveValue("full"));
    const field = page.getByRole("textbox", { name: "Internal label", exact: true });
    const max = page.getByRole("spinbutton", { name: "Maximum redemptions", exact: true });
    await action(field, "Give the fixture code its internal label", () => field.fill(label), () => expect(field).toHaveValue(label));
    await action(max, "Set the maximum to two redemptions", () => max.fill("2"), () => expect(max).toHaveValue("2"));
    await action(create, "Preserve the code form through a simulated creation failure", () => create.click(), async () => {
      await expect.poll(() => writes.length).toBe(1);
      await expect(create).toBeEnabled();
      await expect(field).toHaveValue(label);
      await expect(page.getByText(code, { exact: true })).toHaveCount(0);
    }, "createComplimentaryAccessCode");
    await action(create, "Create one fixture code and show its full value only once", () => create.click(), async () => {
      await expect(page.getByText(code, { exact: true })).toBeVisible();
      expect(writes).toEqual([writes[0], writes[0]]);
      expect(writes[0]).toMatchObject({ data: { label, plan: "full", maxRedemptions: 2, eligibleEmail: null, eligibleEmailDomain: null } });
    }, "createComplimentaryAccessCode");
    const copy = button("Copy");
    await action(copy, "Copy exactly the isolated fixture value", () => copy.click(), () => expect(page.locator("body")).toHaveAttribute("data-audit-code-clipboard", code));
    const close = button("Done");
    await action(close, "Dismiss the one-time value and leave only the hint in the code list", () => close.click(), async () => {
      await expect(page.getByText(code, { exact: true })).toHaveCount(0);
      await expect(page.getByText(/ends in …ABLE/)).toBeVisible();
    });
    const pause = button("Pause future use");
    const resume = button("Resume code");
    await action(pause, "Pause the synthetic code without revoking any grants", () => pause.click(), async () => {
      await expect(resume).toBeVisible();
      expect(toggles[0]).toMatchObject({ data: { codeId, active: false } });
    }, "setComplimentaryAccessCodeActive");
    await page.reload();
    await open.click();
    await expect(resume).toBeVisible();
    await action(resume, "Resume the same fixture code after reload", () => resume.click(), async () => {
      await expect(pause).toBeVisible();
      expect(toggles[1]).toMatchObject({ data: { codeId, active: true } });
    }, "setComplimentaryAccessCodeActive");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " searches OS users and exports only the selected fixture results", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const east = { id: "fixture-os-east", workspaceId, firstName: "=Fixture", lastName: "East", email: "fixture-east@example.invalid",
      paymentsEnabled: false, plan: "full", planStatus: "active", createdAt: "2026-11-10T00:00:00Z", accountLimit: 4,
      connectedAccounts: 0, remainingAccounts: 4, internalTestAccess: true };
    const west = { ...east, id: "fixture-os-west", firstName: "Fixture", lastName: "West", email: "fixture-west@example.invalid" };
    const requests: Array<{ search: string; page: number; pageSize: number }> = [];
    await isolate(page, baseURL!, async (route) => {
      const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      if (!Buffer.from(encoded, "base64url").toString("utf8").includes("listOsAccounts_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      requests.push(data);
      const result = data.search ? [east, west].filter((account) => account.email.includes(data.search)) : [data.page === 2 ? west : east];
      await route.fulfill({ json: { result: { accounts: result, total: data.search ? result.length : 31 } } });
      return true;
    });
    await useFixture(page, "owner", { controlAuditRecords: true });
    const path = "/os-data";
    const action = recordWorkflow("overnight-os-data-filter-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const search = page.getByRole("searchbox", { name: "Search OS users", exact: true });
    const eastRow = page.getByText(east.email, { exact: true });
    const westRow = page.getByText(west.email, { exact: true });
    const next = page.getByRole("button", { name: "Next", exact: true });
    const previous = page.getByRole("button", { name: "Previous", exact: true });
    await expect(eastRow).toBeVisible();
    await expect(previous).toBeDisabled();
    await action(next, "Open the second page of synthetic WaveOS users", () => next.click(), async () => {
      await expect(westRow).toBeVisible();
      await expect(eastRow).toHaveCount(0);
      expect(requests).toContainEqual({ search: "", page: 2, pageSize: 30 });
    }, "listOsAccounts");
    const empty = page.getByText("No OS accounts found", { exact: true });
    await action(search, "Show a real empty result for a nonmatching search", () => search.fill("no-fixture-result"), async () => {
      await expect(empty).toBeVisible();
      await expect(previous).toBeDisabled();
      expect(requests).toContainEqual({ search: "no-fixture-result", page: 1, pageSize: 30 });
    }, "listOsAccounts");
    const clear = page.getByRole("button", { name: "Clear OS user search", exact: true });
    await action(clear, "Clear the filter and return to the first page", () => clear.click(), async () => {
      await expect(search).toHaveValue("");
      await expect(eastRow).toBeVisible();
      await expect(westRow).toHaveCount(0);
    });
    await action(search, "Filter to the exact synthetic email for export", () => search.fill(east.email), async () => {
      await expect(eastRow).toBeVisible();
      await expect(next).toBeDisabled();
      expect(requests).toContainEqual({ search: east.email, page: 1, pageSize: 30 });
    }, "listOsAccounts");
    const exportButton = page.getByRole("button", { name: "Export CSV", exact: true });
    await action(exportButton, "Download an export of only the filtered synthetic account", async () => {
      const [download] = await Promise.all([page.waitForEvent("download"), exportButton.click()]);
      const csv = readFileSync((await download.path())!, "utf8");
      expect(download.suggestedFilename()).toMatch(/^waveos-os-users-\d{4}-\d{2}-\d{2}\.csv$/);
      expect(csv.trim().split("\r\n")).toHaveLength(2);
      expect(csv).toContain(east.email);
      expect(csv).not.toContain(west.email);
      expect(csv).toContain("'=Fixture");
    }, () => expect(requests).toContainEqual({ search: east.email, page: 1, pageSize: 1000 }), "listOsAccounts");
    await expect(search).toHaveValue(east.email);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Client " + device + " retries a request attachment without sending another request", async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "client", { controlAuditRecords: true });
    const requestId = "00000000-0000-4000-8000-000000000089";
    const title = "Synthetic launch Reel";
    const description = "Synthetic creative direction for the launch";
    const reference = "https://example.invalid/fixture-reference";
    const storagePath = `${workspaceId}/${requestId}/fixture-brief.pdf`;
    const rows: Record<string, unknown>[] = [];
    const signedPath = "/object/sign/client-request-attachments/" + storagePath + "?token=fixture";
    await page.addInitScript(() => {
      window.open = (url) => {
        document.documentElement.dataset.auditOpenedAttachment = String(url);
        return null;
      };
    });
    const creates: unknown[] = [];
    const uploads: string[] = [];
    const links: unknown[] = [];
    await page.route(origin + "/rest/v1/client_requests**", (route) => route.fulfill({ json: rows }));
    await page.route(origin + "/rest/v1/rpc/create_client_service_request", async (route) => {
      const payload = route.request().postDataJSON();
      creates.push(payload);
      rows.push({ id: requestId, title: payload._title, description: payload._description,
        request_type: payload._request_type, preferred_at: payload._preferred_at, reference_url: payload._reference_url,
        status: "submitted", attachment_path: null, created_at: "2026-12-01T12:00:00Z" });
      await route.fulfill({ json: requestId });
    });
    await page.route(origin + "/storage/v1/object/sign/client-request-attachments/**", async (route) => {
      expect(new URL(route.request().url()).pathname).toBe("/storage/v1/object/sign/client-request-attachments/" + storagePath);
      expect(route.request().postDataJSON()).toEqual({ expiresIn: 60 });
      await route.fulfill({ json: { signedURL: signedPath } });
    });
    await page.route(origin + "/storage/v1/object/client-request-attachments/**", async (route) => {
      uploads.push(new URL(route.request().url()).pathname);
      expect(route.request().method()).toBe("POST");
      if (uploads.length === 1) {
        await route.fulfill({ status: 503, json: { message: "Synthetic storage failure" } });
        return;
      }
      await route.fulfill({ json: { Key: "client-request-attachments/" + storagePath } });
    });
    await page.route(origin + "/rest/v1/rpc/attach_client_request_file", async (route) => {
      const payload = route.request().postDataJSON();
      links.push(payload);
      if (links.length === 1) {
        await route.fulfill({ status: 503, json: { message: "Synthetic attachment linking failure" } });
        return;
      }
      rows[0].attachment_path = payload._attachment_path;
      await route.fulfill({ status: 204 });
    });
    const path = "/feedback";
    const action = recordWorkflow("overnight-request-attachment-" + device + "-" + info.project.name, "client", device, path);
    await page.goto(path);
    const type = page.getByRole("button", { name: "Reel", exact: true });
    const formTitle = page.getByLabel("Request title");
    const formDescription = page.getByLabel("What should we know?");
    const formDate = page.getByLabel(/Preferred date/);
    const formReference = page.getByLabel(/Reference link/);
    const file = page.locator('input[type="file"]');
    const submit = page.getByRole("button", { name: "Send request", exact: true });
    const retry = page.getByRole("button", { name: /^(Retry attachment|Send request)$/ });
    const saved = page.getByRole("article").filter({ hasText: title });
    const failure = page.getByText("Request saved. The attachment couldn’t be added.", { exact: true });
    await expect(submit).toBeDisabled();
    await action(type, "Choose the Reel request type", () => type.click(), () => expect(type).toHaveClass(/border-primary/));
    await action(formTitle, "Fill the synthetic request title", () => formTitle.fill(title), () => expect(formTitle).toHaveValue(title));
    await action(formDescription, "Fill the synthetic request description", () => formDescription.fill(description), () => expect(formDescription).toHaveValue(description));
    await action(formDate, "Set the requested date", () => formDate.fill("2026-12-22"), () => expect(formDate).toHaveValue("2026-12-22"));
    await action(formReference, "Set a reference link", () => formReference.fill(reference), () => expect(formReference).toHaveValue(reference));
    await action(file, "Select a synthetic PDF", () => file.setInputFiles({ name: "fixture-brief.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 fixture") }), () => expect(page.getByText("fixture-brief.pdf", { exact: true })).toBeVisible());
    await action(submit, "Save the request even if the first upload fails", () => submit.click(), async () => {
      await expect(retry).toBeEnabled();
      expect(creates).toHaveLength(1);
      expect(uploads).toHaveLength(1);
      expect(links).toHaveLength(0);
    }, "create_client_service_request");
    await action(retry, "Retry upload and keep the existing request when attachment linking fails", () => retry.click(), async () => {
      await expect(retry).toBeEnabled();
      expect(creates).toHaveLength(1);
      expect(uploads).toHaveLength(2);
      expect(links).toHaveLength(1);
      await expect(failure).toBeVisible();
      await expect(formTitle).toBeDisabled();
      await expect(saved).toHaveCount(1);
    }, "attach_client_request_file");
    await action(retry, "Retry only attachment linking and complete the existing request", () => retry.click(), async () => {
      await expect(saved.getByRole("button", { name: "Attachment", exact: true })).toBeVisible();
      await expect(failure).toHaveCount(0);
      expect(creates).toEqual([{ _workspace_id: workspaceId, _title: title, _description: description, _request_type: "reel",
        _preferred_at: expect.stringContaining("2026-12-22"), _reference_url: reference }]);
      expect(uploads).toEqual(Array(2).fill("/storage/v1/object/client-request-attachments/" + storagePath));
      expect(links).toEqual(Array(2).fill({ _request_id: requestId, _attachment_path: storagePath }));
    }, "attach_client_request_file");
    await expect(file).toHaveValue("");
    await page.reload();
    await expect(saved).toHaveCount(1);
    await expect(saved.getByRole("link", { name: "Reference", exact: true })).toHaveAttribute("href", reference);
    const openAttachment = saved.getByRole("button", { name: "Attachment", exact: true });
    await action(openAttachment, "Open the saved attachment using its authorized synthetic URL", () => openAttachment.click(), () =>
      expect(page.locator("html")).toHaveAttribute("data-audit-opened-attachment", origin + "/storage/v1" + signedPath), "client-request-attachments");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " manages a synthetic client member and exits client preview", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const member = { user_id: "00000000-0000-4000-8000-000000000029", email: "member@example.invalid",
      first_name: "Fixture", last_name: "Member", workspace_role: "editor" };
    const scope = { _workspace_id: workspaceId, _user_id: member.user_id };
    const mutations: Array<{ request: string; data: unknown }> = [];
    for (const request of ["get_client_member_directory", "admin_set_client_member_name", "admin_account_health", "admin_set_workspace_member_role"]) {
      await page.route(origin + "/rest/v1/rpc/" + request, async (route) => {
        const data = route.request().postDataJSON();
        if (request === "get_client_member_directory") {
          expect(data).toEqual({ _workspace_id: workspaceId });
          return route.fulfill({ json: [member] });
        }
        mutations.push({ request, data });
        if (request === "admin_account_health") {
          return route.fulfill({ json: {
            auth: { ok: true, detail: "Synthetic login active", reason: null },
            access: { ok: false, detail: null, reason: "Synthetic access requires review" },
          } });
        }
        if (request === "admin_set_workspace_member_role") member.workspace_role = data._role;
        else {
          member.first_name = data._first_name;
          member.last_name = data._last_name;
        }
        return route.fulfill({ status: 204 });
      });
    }
    const invoiceReads: string[] = [];
    await page.route(origin + "/rest/v1/client_invoices**", async (route) => {
      if (route.request().method() === "GET") invoiceReads.push(route.request().url());
      await route.fallback();
    });
    const resetCalls: Array<{ email: string }> = [];
    await page.route(origin + "/auth/v1/recover**", async (route) => {
      resetCalls.push(route.request().postDataJSON());
      expect(new URL(route.request().url()).searchParams.get("redirect_to")).toBe(new URL("/reset-password", baseURL).href);
      return route.fulfill({ json: {} });
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-client-member-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const invites = page.getByRole("dialog").getByRole("button", { name: /^invites$/i });
    const row = page.getByRole("listitem").filter({ hasText: member.email }).filter({ has: page.getByRole("button", { name: "Account health", exact: true }) });
    await expect(invites).toBeVisible();
    await invites.click();
    await expect(row).toBeVisible();
    const name = row.getByRole("button", { name: "Edit name", exact: true });
    const first = row.getByLabel("First name", { exact: true });
    const last = row.getByLabel("Last name", { exact: true });
    const cancel = row.getByRole("button", { name: "Cancel", exact: true });
    const save = row.getByRole("button", { name: "Save name", exact: true });
    await action(name, "Open the selected member’s name editor", () => name.click(), async () => {
      await expect(first).toHaveValue("Fixture");
      await expect(last).toHaveValue("Member");
    });
    await action(cancel, "Close name editing without changing any member record", () => cancel.click(), async () => {
      await expect(first).toHaveCount(0);
      expect(mutations).toHaveLength(0);
    });
    await name.click();
    await action(first, "Set the new fictional first name", () => first.fill("Updated"), () => expect(first).toHaveValue("Updated"));
    await action(last, "Set the new fictional last name", () => last.fill("Example"), () => expect(last).toHaveValue("Example"));
    await action(save, "Persist the name for only the selected synthetic workspace member", () => save.click(), async () => {
      await expect(row.getByText("Updated Example", { exact: true })).toBeVisible();
      expect(mutations).toContainEqual({ request: "admin_set_client_member_name", data: { ...scope, _first_name: "Updated", _last_name: "Example" } });
    }, "admin_set_client_member_name");
    const role = row.getByRole("switch", { name: "Set " + member.email + " as Client Admin", exact: true });
    await expect(role).not.toBeChecked();
    await action(role, "Grant Client Admin only to the selected synthetic identity", () => role.click(), async () => {
      await expect(role).toBeChecked();
      expect(mutations).toContainEqual({ request: "admin_set_workspace_member_role", data: { ...scope, _role: "admin" } });
    }, "admin_set_workspace_member_role");
    const navigation = device === "phone" ? page.getByRole("dialog") : page.locator("aside");
    const view = row.getByRole("link", { name: "View as this account", exact: true });
    const exit = navigation.getByRole("button", { name: "Exit client view", exact: true });
    const invoiceLink = navigation.getByRole("link", { name: "Invoices & Payments", exact: true });
    async function openPreviewMenu() {
      await expect(page).toHaveURL(/\/home(?:[?#]|$)/);
      if (device === "phone") await page.getByRole("button", { name: "Open menu", exact: true }).click();
      await expect(navigation.getByText("Client preview", { exact: true })).toBeVisible();
    }
    await action(view, "Keep the invoice destination for the selected synthetic Client Admin", () => view.click(), async () => {
      await openPreviewMenu();
      await expect(invoiceLink).toBeVisible();
      await expect(invoiceLink).toHaveAttribute("href", "/home#invoices");
    });
    await exit.click();
    await expect(page).toHaveURL(/\/clients$/);
    await page.goto(path);
    await invites.click();
    await action(role, "Return the synthetic identity to Client Second Account", () => role.click(), async () => {
      await expect(role).not.toBeChecked();
      expect(mutations).toContainEqual({ request: "admin_set_workspace_member_role", data: { ...scope, _role: "editor" } });
    }, "admin_set_workspace_member_role");
    const health = row.getByRole("button", { name: "Account health", exact: true });
    await action(health, "Display both passed and actionable synthetic account checks", () => health.click(), async () => {
      await expect(row.getByText("Synthetic login active", { exact: true })).toBeVisible();
      await expect(row.getByText("Synthetic access requires review", { exact: true })).toBeVisible();
      expect(mutations).toContainEqual({ request: "admin_account_health", data: scope });
    }, "admin_account_health");
    const reset = row.getByRole("button", { name: "Send password reset", exact: true });
    await action(reset, "Hand off password recovery for only the synthetic email", () => reset.click(), async () => {
      await expect(page.getByText("Password reset sent to " + member.email + ".", { exact: true })).toBeVisible();
      expect(resetCalls).toHaveLength(1);
      expect(resetCalls[0].email).toBe(member.email);
    }, "recover");
    const invoiceReadsBeforePreview = invoiceReads.length;
    await action(view, "Enter preview for the selected synthetic second account", () => view.click(), async () => {
      await openPreviewMenu();
      await expect(navigation.getByRole("link", { name: "Clients", exact: true })).toHaveCount(0);
      await expect(invoiceLink).toHaveCount(0);
      await expect(page.locator("#invoices")).toHaveCount(0);
      expect(invoiceReads).toHaveLength(invoiceReadsBeforePreview);
    });
    await action(exit, "Exit the local preview and return to the staff Clients list", () => exit.click(), async () => {
      await expect(page).toHaveURL(/\/clients$/);
      if (device === "phone") await expect(page.getByRole("button", { name: "Close menu", exact: true })).toHaveCount(0);
    });
    await page.goto(path);
    await invites.click();
    await expect(row.getByText("Updated Example", { exact: true })).toBeVisible();
    await expect(role).not.toBeChecked();
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " saves a synthetic wedding access profile and toggles its portal", async ({ page, baseURL }, info) => {
    test.setTimeout(70_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const changes: Record<string, unknown>[] = [];
    await page.route(origin + "/rest/v1/workspaces**", async (route) => {
      if (route.request().method() === "PATCH") {
        expect(new URL(route.request().url()).searchParams.get("id")).toBe("eq." + workspaceId);
        changes.push(route.request().postDataJSON());
      }
      await route.fallback();
    });
    let storedNotes = "";
    await page.route(origin + "/rest/v1/workspace_internal_notes**", async (route) => {
      if (route.request().method() === "POST") {
        const data = route.request().postDataJSON();
        expect(data.workspace_id).toBe(workspaceId);
        storedNotes = data.notes;
        return route.fulfill({ status: 201, json: [] });
      }
      expect(new URL(route.request().url()).searchParams.get("workspace_id")).toBe("eq." + workspaceId);
      return route.fulfill({ json: { notes: storedNotes } });
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-wedding-access-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const drawer = page.getByRole("dialog");
    const access = drawer.getByRole("button", { name: /^access$/i });
    await access.click();
    const tier = drawer.getByLabel("Access tier", { exact: true });
    const status = drawer.getByLabel("Account status", { exact: true });
    const theme = drawer.getByLabel("Wedding theme", { exact: true });
    await action(tier, "Reveal wedding portal settings for the synthetic client tier", () => tier.selectOption("wedding_client"), () => expect(theme).toBeVisible());
    await action(status, "Set the synthetic portal to pending until deposit approval", () => status.selectOption("pending"), () =>
      expect(drawer.getByText(/Awaiting activation/)).toBeVisible());
    await action(theme, "Select the olive palette", () => theme.selectOption("olive"), () => expect(theme).toHaveValue("olive"));
    await action(theme, "Choose the gold palette for this fixture", () => theme.selectOption("gold"), () => expect(theme).toHaveValue("gold"));
    const stage = drawer.getByLabel("Wedding stage", { exact: true });
    await action(stage, "Choose planning as the current stage", () => stage.selectOption("planning"), () => expect(stage).toHaveValue("planning"));
    await action(stage, "Clear the stage using its explicit empty option", () => stage.selectOption(""), () => expect(stage).toHaveValue(""));
    await action(stage, "Restore planning before saving", () => stage.selectOption("planning"), () => expect(stage).toHaveValue("planning"));
    const business = drawer.getByRole("checkbox", { name: /Show the business name/ });
    await action(business, "Preview the fixture portal under its business name", () => business.check(), () => expect(business).toBeChecked());
    const fields = [
      ["Couple / client display name", "Synthetic Couple", "wedding_display_name"],
      ["Wedding date", "2027-01-24", "wedding_date"],
      ["Venue name", "Fixture venue", "wedding_venue"],
      ["City", "Fixture city", "wedding_city"],
      ["State", "Fixture state", "wedding_state"],
      ["Creative Strategy Meeting date & time (optional)", "2027-01-15T12:30", "wedding_meeting_at"],
      ["Full location or address (optional)", "Synthetic venue address", "wedding_location"],
      ["Short welcome message (optional)", "Welcome to this synthetic portal.", "wedding_welcome_message"],
      ["Creative strategy scheduling link (https)", "https://example.invalid/fixture-strategy", "wedding_scheduling_url"],
      ["Internal notes (staff only)", "Private fixture note", null],
    ] as const;
    for (const [label, value] of fields) {
      const field = drawer.getByLabel(label, { exact: true });
      await action(field, "Set " + label.toLowerCase() + " on the fixture", () => field.fill(value), () => expect(field).toHaveValue(value));
    }
    const save = drawer.getByRole("button", { name: "Save access", exact: true });
    await action(save, "Save the synthetic portal details without activating access", () => save.click(), async () => {
      await expect(page.getByText("Access updated.", { exact: true })).toBeVisible();
      expect(changes).toHaveLength(1);
      expect(changes[0]).toMatchObject({ access_tier: "wedding_client", account_status: "pending", wedding_theme: "gold", wedding_stage: "planning",
        feature_overrides: expect.objectContaining({ business_name_only: true }) });
      for (const [, value, key] of fields) {
        if (key === "wedding_meeting_at") expect(changes[0][key]).toBe(new Date(value).toISOString());
        else if (key) expect(changes[0][key]).toBe(value);
        else expect(storedNotes).toBe(value);
      }
    }, "workspaces");
    await page.reload();
    await access.click();
    await expect(theme).toHaveValue("gold");
    await expect(stage).toHaveValue("planning");
    await expect(business).toBeChecked();
    for (const [label, value] of fields) await expect(drawer.getByLabel(label, { exact: true })).toHaveValue(value);
    const activate = drawer.getByRole("button", { name: "Accept deposit & activate portal", exact: true });
    const deactivate = drawer.getByRole("button", { name: "Deactivate wedding portal", exact: true });
    await action(activate, "Activate the synthetic portal after the deposit is confirmed locally", () => activate.click(), async () => {
      await expect(deactivate).toBeVisible();
      expect(changes[1]).toMatchObject({ account_status: "active", activated_at: expect.any(String), wedding_theme: "gold" });
    }, "workspaces");
    await action(deactivate, "Suspend the synthetic portal and preserve saved details", () => deactivate.click(), async () => {
      await expect(activate).toBeVisible();
      expect(changes[2]).toMatchObject({ account_status: "suspended", activated_at: null });
    }, "workspaces");
    await page.reload();
    await access.click();
    await expect(status).toHaveValue("suspended");
    await expect(theme).toHaveValue("gold");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " persists Creative Studio typography, shape styling and layer order", async ({ page, baseURL }, info) => {
    test.setTimeout(80_000);
    await page.setViewportSize({ width: device === "phone" ? 360 : 1440, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const path = "/creative-studio";
    const action = recordWorkflow("overnight-studio-inspector-" + device + "-" + info.project.name, "staff-media", device, path);
    const designs = "/rest/v1/creative_designs";
    const savedId = "fixture-styled-creative";
    let saved: Record<string, unknown> | null = null;
    await page.route(origin + designs + "**", async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: saved ? [saved] : [] });
      saved = { ...route.request().postDataJSON(), id: savedId, updated_at: "2026-12-08T10:00:00Z" };
      return route.fulfill({ json: { id: savedId } });
    });
    await page.goto(path);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const dialog = (name: string) => page.getByRole("dialog", { name, exact: true });
    const close = async (name: string) => {
      if (device === "phone") await dialog(name).getByRole("button", { name: "Close", exact: true }).click();
    };
    const show = async (name: string) => {
      if (device === "phone") await button(name).filter({ visible: true }).click({ timeout: 10_000 });
    };
    if (device === "phone") {
      await show("Graphic Design");
      await close("Templates");
      await show("Add");
    }
    const text = button("Text");
    const heading = (name: string) => page.getByRole("heading", { name, exact: true });
    const inspector = (name: string) => page.locator("section").filter({ has: heading(name) }).filter({ visible: true }).last();
    await action(text, "Create a typography layer in this synthetic design", () => text.click(), async () => {
      await close("Add");
      await expect(button("Undo").filter({ visible: true })).toBeEnabled();
    });
    await show("More");
    const textLayer = inspector("Text 1");
    const change = async (group: Locator, label: string, value: string, select = false) => {
      const field = select ? group.getByRole("combobox", { name: label, exact: true }) : group.getByLabel(label, { exact: true });
      await expect(field).toBeVisible();
      await action(field, "Set " + label.toLowerCase() + " to " + value, () => select ? field.selectOption(value) : field.fill(value),
        () => expect(field).toHaveValue(value));
    };
    await change(textLayer, "Font", "Manrope", true);
    await change(textLayer, "Letter spacing", "5");
    await change(textLayer, "Size", "62");
    for (const weight of ["400", "700", "600"]) await change(textLayer, "Weight", weight, true);
    for (const alignment of ["right", "center", "left"]) await change(textLayer, "Alignment", alignment, true);
    await change(textLayer, "Color", "#f6a122");
    await close("More");
    if (device === "phone") {
      const tools = button("Tools");
      await action(tools, "Return to the primary editing tools before adding a shape", () => tools.click(), () => expect(button("Add")).toBeVisible());
    }
    await show("Add");
    const rectangle = button("Rectangle");
    await action(rectangle, "Create a rectangle above the typography layer", () => rectangle.click(), async () => {
      await close("Add");
      await expect(button("Undo").filter({ visible: true })).toBeEnabled();
    });
    await show("More");
    const rectangleLayer = inspector("Rectangle");
    await change(rectangleLayer, "Width", "382");
    await change(rectangleLayer, "Height", "211");
    await change(rectangleLayer, "Color", "#3882c9");
    await change(rectangleLayer, "Border color", "#ff0000");
    await change(rectangleLayer, "Border width", "8");
    await change(rectangleLayer, "Opacity", "0.55");
    await change(rectangleLayer, "Rotation", "27");
    for (const [axis, key, value] of [["X position", "End", "1"], ["Y position", "Home", "0"]] as const) {
      const range = rectangleLayer.getByLabel(axis, { exact: true });
      await action(range, "Move the rectangle on its " + axis.at(0) + " axis", () => range.press(key), () => expect(range).toHaveValue(value));
    }
    const back = rectangleLayer.getByRole("button", { name: "Back", exact: true });
    const front = rectangleLayer.getByRole("button", { name: "Front", exact: true });
    await expect(front).toBeDisabled();
    await action(back, "Send the rectangle behind the typography layer", () => back.click(), () => expect(front).toBeEnabled());
    await action(front, "Bring the rectangle to the front", () => front.click(), () => expect(back).toBeEnabled());
    await action(back, "Keep the rectangle behind the typography in the saved layout", () => back.click(), () => expect(back).toBeDisabled());
    await close("More");
    if (device === "phone") await show("Done");
    const save = button(device === "phone" ? "Save editable design" : "Save design");
    const expectedLayers = [
      expect.objectContaining({ type: "shape", shape: "rectangle", width: 382, height: 211, color: "#3882c9",
        borderColor: "#ff0000", borderWidth: 8, opacity: 0.55, rotation: 27, x: 1, y: 0 }),
      expect.objectContaining({ type: "text", fontFamily: "Manrope", fontSize: 62, fontWeight: 600,
        align: "left", color: "#f6a122", letterSpacing: 5 }),
    ];
    await action(save, "Save the styled layers and exact back-to-front order", () => save.click(), async () => {
      await expect(page.getByText("Design saved.", { exact: true })).toBeVisible();
      expect(saved).toMatchObject({ id: savedId, workspace_id: workspaceId,
        document: { elements: expectedLayers } });
    }, designs);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " keeps a saved delivery when the access check is unavailable", async ({ page, baseURL }, info) => {
    test.setTimeout(70_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const resource = "/rest/v1/client_deliveries";
    const rows: Record<string, unknown>[] = [];
    const accessChecks: string[] = [];
    const notifications: unknown[] = [];
    await page.route(origin + resource + "**", async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: rows });
      expect(route.request().method()).toBe("POST");
      const data = route.request().postDataJSON();
      expect(data.workspace_id).toBe(workspaceId);
      const id = "fixture-delivery-" + (rows.length + 1);
      rows.push({ ...data, id, delivered_at: "2026-12-08T12:00:00Z" });
      return route.fulfill({ json: { id } });
    });
    await page.route(origin + "/rest/v1/rpc/delivery_access_unlocked", async (route) => {
      const id = route.request().postDataJSON()._delivery_id;
      accessChecks.push(id);
      if (id === "fixture-delivery-1") return route.fulfill({ status: 503, json: { message: "Synthetic access check unavailable" } });
      return route.fulfill({ json: id === "fixture-delivery-3" });
    });
    await page.route(origin + "/functions/v1/transactional-email", async (route) => {
      notifications.push(route.request().postDataJSON());
      return route.fulfill({ json: { sent: 0 } });
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-delivery-access-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const drawer = page.getByRole("dialog");
    const deliveries = drawer.getByRole("button", { name: "Deliverables", exact: true });
    await deliveries.click();
    const add = drawer.getByRole("button", { name: "Add delivery", exact: true });
    const title = drawer.getByPlaceholder("July Photo Shoot");
    const url = drawer.getByPlaceholder("https://drive.google.com/…");
    const kind = drawer.getByLabel("Kind", { exact: true });
    const details = drawer.getByLabel("Description (optional)", { exact: true });
    const save = drawer.getByRole("button", { name: "Save", exact: true });
    const cancel = drawer.getByRole("button", { name: "Cancel", exact: true });
    await add.click();
    await action(cancel, "Cancel the form without creating a delivery", () => cancel.click(), async () => {
      await expect(title).toHaveCount(0);
      expect(rows).toHaveLength(0);
    });
    await add.click();
    await title.fill("Synthetic photo delivery");
    await action(url, "Reject an insecure delivery URL", () => url.fill("http://example.invalid/photos"), () => expect(save).toBeDisabled());
    const photoUrl = "https://example.invalid/photos";
    await action(url, "Accept a valid HTTPS fixture URL", () => url.fill(photoUrl), () => expect(save).toBeEnabled());
    for (const option of ["photos", "videos", "reels", "graphics", "documents", "other", "link", "photos"]) {
      await action(kind, "Select the " + option + " delivery kind", () => kind.selectOption(option), () => expect(kind).toHaveValue(option));
    }
    await action(details, "Keep the selected delivery description", () => details.fill("Synthetic photo handoff"), () => expect(details).toHaveValue("Synthetic photo handoff"));
    await action(save, "Show the saved delivery even when the post-save access check fails", () => save.click(), async () => {
      await expect(drawer.getByText("Synthetic photo delivery", { exact: true })).toBeVisible({ timeout: 6_000 });
      await expect(page.getByText("Delivery added. Access could not be confirmed, so no email was sent.", { exact: true })).toBeVisible();
      await expect(save).toHaveCount(0);
      expect(rows).toEqual([expect.objectContaining({ kind: "photos", title: "Synthetic photo delivery", url: photoUrl, description: "Synthetic photo handoff" })]);
      expect(accessChecks).toEqual(["fixture-delivery-1"]);
      expect(notifications).toHaveLength(0);
    }, "delivery_access_unlocked");
    for (const [name, notice] of [
      ["Synthetic locked delivery", "Delivery added and locked until the invoice is paid."],
      ["Synthetic unlocked delivery", "Delivery added."],
    ]) {
      await add.click();
      await title.fill(name);
      await url.fill("https://example.invalid/" + (rows.length + 1));
      await action(save, "Save " + name.toLowerCase() + " using its confirmed access status", () => save.click(), async () => {
        await expect(drawer.getByText(name, { exact: true })).toBeVisible();
        await expect(page.getByText(notice, { exact: true })).toBeVisible();
      }, "delivery_access_unlocked");
    }
    expect(accessChecks).toEqual(["fixture-delivery-1", "fixture-delivery-2", "fixture-delivery-3"]);
    expect(notifications).toEqual([expect.objectContaining({ workspaceId, event: "content_added", title: "Synthetic unlocked delivery" })]);
    await page.reload();
    await deliveries.click();
    await expect(drawer.getByText("Synthetic photo delivery", { exact: true })).toHaveCount(1);
    expect(rows).toHaveLength(3);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " creates, opens and removes a synthetic external contract", async ({ page, baseURL }, info) => {
    test.setTimeout(70_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const contractId = "fixture-external-contract-lifecycle";
    const title = "Synthetic post-production agreement";
    const link = "https://example.invalid/fixture-contract";
    const note = "Synthetic client note for contract review";
    const attempts: Record<string, unknown>[] = [];
    const notifications: unknown[] = [];
    let persisted: Record<string, unknown> | null = null;
    let deletes = 0;
    const resource = "/rest/v1/client_contracts";
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      switch (request.method()) {
        case "GET":
          return route.fulfill({ json: persisted ? [persisted] : [] });
        case "POST": {
          const data = request.postDataJSON();
          attempts.push(data);
          if (attempts.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic contract store unavailable" } });
          expect(data.workspace_id).toBe(workspaceId);
          persisted = { ...data, id: contractId, created_at: "2026-12-08T12:00:00Z" };
          return route.fulfill({ json: { id: contractId } });
        }
        case "DELETE":
          expect(params.get("id")).toBe("eq." + contractId);
          expect(params.get("workspace_id")).toBe("eq." + workspaceId);
          deletes++;
          persisted = null;
          return route.fulfill({ status: 204 });
        default:
          return route.abort("blockedbyclient");
      }
    });
    await page.route(origin + "/functions/v1/transactional-email", async (route) => {
      notifications.push(route.request().postDataJSON());
      return route.fulfill({ json: { sent: 0 } });
    });
    await page.context().route(link, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Synthetic contract destination</h1>" }));
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-contract-lifecycle-" + device + "-" + info.project.name, "owner", device, path);
    const drawer = page.getByRole("dialog");
    await page.goto(path);
    const contracts = drawer.getByRole("button", { name: /^contracts$/i });
    await contracts.click();
    const external = drawer.getByRole("button", { name: "External signing link", exact: true });
    const template = drawer.getByRole("button", { name: "Contract template", exact: true });
    const titleField = drawer.getByLabel("Contract title", { exact: true });
    await external.click();
    await action(template, "Return from external-link entry to the template builder", () => template.click(), () => expect(drawer.getByRole("heading", { name: "Choose a contract template to begin", exact: true })).toBeVisible());
    await action(external, "Switch back to external-link entry", () => external.click(), () => expect(titleField).toBeVisible());
    const save = drawer.getByRole("button", { name: "Add contract link", exact: true });
    await expect(save).toBeDisabled();
    await titleField.fill(title);
    const url = drawer.getByPlaceholder("bloom.io/your-contract");
    await action(url, "Normalize a bare fictional destination to HTTPS on blur", async () => {
      await url.fill("example.invalid/fixture-contract");
      await url.press("Tab");
    }, () => expect(url).toHaveValue(link));
    const description = drawer.getByPlaceholder("Optional client note");
    await action(description, "Set the synthetic contract description", () => description.fill(note), () => expect(description).toHaveValue(note));
    const expires = drawer.getByLabel("Expires", { exact: true });
    await action(expires, "Set the fictional signing deadline", () => expires.fill("2027-02-02"), () => expect(expires).toHaveValue("2027-02-02"));
    await action(save, "Keep the same contract fields through a failed save", () => save.click(), async () => {
      await expect(page.getByText("Synthetic contract store unavailable", { exact: true })).toBeVisible();
      await expect(url).toHaveValue(link);
      await expect(titleField).toHaveValue(title);
      expect(attempts).toHaveLength(1);
      expect(notifications).toHaveLength(0);
    }, resource);
    const row = drawer.getByRole("listitem").filter({ hasText: title });
    await action(save, "Save and locally notify about only the resulting fictional contract", () => save.click(), async () => {
      await expect(row).toBeVisible();
      expect(attempts[1]).toMatchObject({ workspace_id: workspaceId, title, description: note, hosted_url: link,
        provider: "other", status: "sent", expires_at: expect.stringContaining("2027-02-02") });
      expect(notifications).toEqual([expect.objectContaining({ workspaceId, event: "contract_ready", title, url: link })]);
    }, resource);
    await page.reload();
    await contracts.click();
    await expect(row).toHaveCount(1);
    const open = row.getByRole("link", { name: "Open contract", exact: true });
    await action(open, "Open the persisted signing link in a separate isolated tab", async () => {
      const [popup] = await Promise.all([page.waitForEvent("popup"), open.click()]);
      await expect(popup).toHaveURL(link);
      await expect(popup.getByRole("heading", { name: "Synthetic contract destination", exact: true })).toBeVisible();
      await popup.close();
    }, () => expect(row).toBeVisible());
    const remove = row.getByRole("button", { name: "Remove contract " + title, exact: true });
    page.once("dialog", (confirmation) => confirmation.dismiss());
    await action(remove, "Dismiss the removal confirmation and keep the contract", () => remove.click(), async () => {
      await expect(row).toBeVisible();
      expect(deletes).toBe(0);
    });
    page.once("dialog", (confirmation) => confirmation.accept());
    await action(remove, "Remove only the selected fictional contract", () => remove.click(), async () => {
      await expect(row).toHaveCount(0);
      expect(deletes).toBe(1);
    }, resource);
    await page.reload();
    await contracts.click();
    await expect(row).toHaveCount(0);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " adjusts a synthetic photo and saves only the selected edits", async ({ page, baseURL }, info) => {
    test.setTimeout(80_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1440, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const designs = "/rest/v1/creative_designs";
    const designId = "fixture-photo-design";
    const path = "/creative-studio";
    const photo = { id: "fixture-photo-layer", name: "Fixture photo layer", type: "image", sourceType: "media",
      templateUrl: "/src/assets/templates/filmmaker.jpg", assetId: null, width: 600, height: 400, x: .5, y: .5, opacity: 1, rotation: 0 };
    let saved = { id: designId, workspace_id: workspaceId, name: "Synthetic photo edit", format: "square",
      document: { version: 1, format: "square", background: "#111111", elements: [photo] },
      updated_at: "2026-12-08T12:00:00Z" };
    const edits: unknown[] = [];
    await page.route(origin + designs + "**", async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [saved] });
      expect(route.request().method()).toBe("PATCH");
      const params = new URL(route.request().url()).searchParams;
      expect(params.get("id")).toBe("eq." + designId);
      expect(params.get("workspace_id")).toBe("eq." + workspaceId);
      const payload = route.request().postDataJSON();
      edits.push(payload);
      saved = { ...saved, ...payload };
      return route.fulfill({ json: { id: designId } });
    });
    const action = recordWorkflow("overnight-studio-photo-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const button = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
    const dialog = (name: string) => page.getByRole("dialog", { name, exact: true });
    if (device === "phone") await button("Graphic Design").click({ timeout: 10_000 });
    const existing = page.getByRole("button", { name: /Synthetic photo edit Square/ }).filter({ visible: true });
    await action(existing, "Open the synthetic photo as an editable local design", () => existing.click(), () =>
      expect(page.locator('canvas[aria-label="Synthetic photo edit design preview"]')).toBeVisible());
    const slider = (name: string) => page.getByRole("slider", { name, exact: true }).filter({ visible: true });
    const adjustment = async (name: string) => {
      const tab = button(name);
      await action(tab, "Open the " + name.toLowerCase() + " adjustment", () => tab.click(), () => expect(slider(name)).toBeVisible());
    };
    if (device === "phone") {
      const looks = button("Looks");
      await action(looks, "Open photo looks on mobile", () => looks.click(), () => expect(dialog("Looks")).toBeVisible());
      const clean = dialog("Looks").getByRole("button", { name: /^Clean(?: Clean)?$/ });
      await action(clean, "Apply the manual Clean look to the synthetic photo", () => clean.click(), () =>
        expect(clean).toBeVisible());
      await dialog("Looks").getByRole("button", { name: "Close", exact: true }).click();
    }
    async function openAdjustments() {
      if (device === "phone") await button("Adjust").click({ timeout: 10_000 });
    }
    async function closeAdjustments() {
      if (device === "phone") await dialog("Adjust").getByRole("button", { name: "Close", exact: true }).click();
    }
    await openAdjustments();
    await adjustment("Exposure");
    const exposure = slider("Exposure");
    await action(exposure, "Commit a keyboard exposure change", () => exposure.press("ArrowRight"), () =>
      expect(exposure).toHaveAttribute("aria-valuenow", "1"));
    const resetExposure = button("Reset Exposure");
    await action(resetExposure, "Reset only the current exposure", () => resetExposure.click(), () =>
      expect(exposure).toHaveAttribute("aria-valuenow", "0"));
    await adjustment("Highlights");
    const highlights = slider("Highlights");
    await action(highlights, "Commit a highlights adjustment", () => highlights.press("ArrowLeft"), () =>
      expect(highlights).toHaveAttribute("aria-valuenow", "-1"));
    const reset = button("Reset photo");
    await action(reset, "Reset all photo controls to neutral", () => reset.click(), () =>
      expect(highlights).toHaveAttribute("aria-valuenow", "0"));
    await adjustment("Brightness");
    const brightness = slider("Brightness");
    await expect(brightness).toHaveAttribute("aria-valuenow", "0");
    await action(brightness, "Store a new brightness change on the synthetic photo", () => brightness.press("ArrowRight"), () =>
      expect(brightness).toHaveAttribute("aria-valuenow", "1"));
    await closeAdjustments();
    if (device === "phone") {
      const auto = button("Auto");
      await action(auto, "Open manual preset options when image analysis is unavailable", () => auto.click(), () =>
        expect(dialog("Auto").getByText(/AI image analysis is temporarily unavailable/)).toBeVisible());
      const presetBrightness = dialog("Auto").getByRole("checkbox", { name: "Slight brightness", exact: true });
      await expect(presetBrightness).toBeChecked();
      await action(presetBrightness, "Keep the hand-edited brightness out of the manual presets", () => presetBrightness.uncheck(), () => expect(presetBrightness).not.toBeChecked());
      const contrast = dialog("Auto").getByRole("checkbox", { name: "Gentle contrast", exact: true });
      await contrast.uncheck();
      await action(contrast, "Choose only the manual contrast preset", () => contrast.check(), () => expect(contrast).toBeChecked());
      const apply = dialog("Auto").getByRole("button", { name: "Apply selected presets", exact: true });
      await action(apply, "Apply the chosen preset without calling an AI provider", () => apply.click(), () => expect(contrast).toBeChecked());
      await dialog("Auto").getByRole("button", { name: "Close", exact: true }).click();
      await openAdjustments();
      await adjustment("Contrast");
      await expect(slider("Contrast")).toHaveAttribute("aria-valuenow", "5");
      await closeAdjustments();
      const crop = button("Crop");
      await crop.click({ timeout: 10_000 });
      const portrait = dialog("Crop").getByRole("button", { name: "4:5", exact: true });
      await action(portrait, "Change the photo to the portrait crop", () => portrait.click(), () => expect(button("Done cropping")).toBeVisible());
      const doneCropping = button("Done cropping");
      await action(doneCropping, "Finish cropping and return to the canvas", () => doneCropping.click(), () => expect(doneCropping).toHaveCount(0));
      await button("Done").click({ timeout: 10_000 });
    }
    const save = button(device === "phone" ? "Save editable design" : "Save design");
    await action(save, "Save the confirmed edits in the existing synthetic design", () => save.click(), async () => {
      await expect(page.getByText("Design saved.", { exact: true })).toBeVisible();
      const expectedPhoto = { id: photo.id, brightness: 101, exposure: 0, highlights: 0,
        contrast: device === "phone" ? 105 : 100,
        ...(device === "phone" ? { height: 750, crop: expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) }) } : {}) };
      expect(edits).toEqual([expect.objectContaining({ document: expect.objectContaining({ elements: [expect.objectContaining(expectedPhoto)] }) })]);
    }, designs);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " retries documenting a comparison without duplicating the competitor", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1440, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const competitorId = "fixture-documented-competitor";
    const competitorName = "Synthetic competitor studio";
    const title = "Synthetic sourced comparison";
    const competitorCalls: Record<string, unknown>[] = [];
    const reportCalls: Record<string, unknown>[] = [];
    const records: Record<string, unknown>[] = [];
    const reports: Record<string, unknown>[] = [];
    await page.route(origin + "/rest/v1/competitors**", async (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: records });
      if (request.method() === "POST") {
        const payload = request.postDataJSON();
        expect(payload.workspace_id).toBe(workspaceId);
        competitorCalls.push(payload);
        const id = competitorCalls.length === 1 ? competitorId : "duplicate-fixture-competitor";
        records.push({ ...payload, id, created_at: "2026-12-01T12:00:00Z" });
        return route.fulfill({ json: { id } });
      }
      expect(request.method()).toBe("PATCH");
      const params = new URL(request.url()).searchParams;
      expect(params.get("id")).toBe("eq." + competitorId);
      expect(params.get("workspace_id")).toBe("eq." + workspaceId);
      Object.assign(records[0], request.postDataJSON());
      return route.fulfill({ status: 204 });
    });
    await page.route(origin + "/rest/v1/competitive_reports**", async (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: reports });
      const payload = request.postDataJSON();
      reportCalls.push(payload);
      if (reportCalls.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic report store unavailable" } });
      expect(payload.workspace_id).toBe(workspaceId);
      reports.push({ ...payload, id: "fixture-documented-comparison", created_at: "2026-12-08T12:00:00Z" });
      return route.fulfill({ status: 201, json: [] });
    });
    const path = "/competitive-intelligence";
    const action = recordWorkflow("overnight-competitive-manual-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const button = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
    const manual = button("Add details manually");
    await expect(manual).toBeVisible();
    const name = page.getByLabel("Competitor name", { exact: true });
    await action(manual, "Open the manual comparison without contacting a research provider", () => manual.click(), () => expect(name).toBeVisible());
    const fields = [
      ["Competitor name", competitorName],
      ["Public website (optional)", "https://example.invalid/competitor"],
      ["Observation links or public handles", "https://example.invalid/observations"],
      ["Context and caveats", "Figures represent only this synthetic week."],
      ["Report title", title],
    ];
    for (const [label, value] of fields) {
      const field = page.getByLabel(label);
      await expect(field).toBeVisible();
      await action(field, "Set " + label.toLowerCase(), () => field.fill(value), () => expect(field).toHaveValue(value));
    }
    const save = button("Save documented report");
    await expect(save).toBeDisabled();
    const addMetric = button("Add metric");
    const labels = page.getByLabel("Metric", { exact: true });
    await action(addMetric, "Add a fourth metric to the synthetic report", () => addMetric.click(), () => expect(labels).toHaveCount(4));
    const remove = button("Remove metric").last();
    await action(remove, "Remove only the empty extra metric", () => remove.click(), () => expect(labels).toHaveCount(3));
    const comparisons = [
      { label: "Documented post cadence", ours: "12", theirs: "8", direction: "higher", unit: "posts", date: "2026-11-10" },
      { label: "Documented response time", ours: "4", theirs: "6", direction: "lower", unit: "hours", date: "2026-11-12" },
    ];
    for (const [index, comparison] of comparisons.entries()) {
      const your = page.getByLabel("Your value", { exact: true }).nth(index);
      const their = page.getByLabel("Competitor", { exact: true }).nth(index);
      const direction = page.getByRole("combobox", { name: "Better when", exact: true }).nth(index);
      await action(labels.nth(index), "Name the measured quantity", () => labels.nth(index).fill(comparison.label), () => expect(labels.nth(index)).toHaveValue(comparison.label));
      await action(your, "Record the workspace observation", () => your.fill(comparison.ours), () => expect(your).toHaveValue(comparison.ours));
      await action(their, "Record the fictional competitor observation", () => their.fill(comparison.theirs), () => expect(their).toHaveValue(comparison.theirs));
      const alternate = comparison.direction === "higher" ? "lower" : "higher";
      await direction.selectOption(alternate);
      await action(direction, "Set the matching scoring direction", () => direction.selectOption(comparison.direction),
        () => expect(direction).toHaveValue(comparison.direction));
      const unit = page.getByLabel("Unit", { exact: true }).nth(index);
      if (device === "phone") {
        const disclose = page.getByRole("button", { name: "Source, unit & date", exact: true }).first();
        await action(disclose, "Reveal source and observed date fields for a metric", () => disclose.click(), () => expect(unit).toBeVisible());
      }
      const source = page.getByLabel("Source note", { exact: true }).nth(index);
      const date = page.getByLabel("Observed", { exact: true }).nth(index);
      await action(unit, "Record the unit of the comparison", () => unit.fill(comparison.unit), () => expect(unit).toHaveValue(comparison.unit));
      await action(source, "Record the synthetic source caveat", () => source.fill("Synthetic fixture observation " + index), () => expect(source).toHaveValue("Synthetic fixture observation " + index));
      await action(date, "Record the observation date", () => date.fill(comparison.date), () => expect(date).toHaveValue(comparison.date));
    }
    await expect(save).toBeEnabled();
    await action(save, "Keep the filled comparison when the report save fails after creating its competitor", () => save.click(), async () => {
      await expect(page.getByText("Competitor saved. The report couldn’t be saved. Try again to finish.", { exact: true })).toBeVisible();
      expect(competitorCalls).toHaveLength(1);
      expect(reportCalls).toHaveLength(1);
      await expect(name).toHaveValue(competitorName);
    }, "competitive_reports");
    await action(save, "Retry against the already-created synthetic competitor", () => save.click(), async () => {
      await expect(page.getByText("Manual comparison saved with its source notes.", { exact: true })).toBeVisible();
      expect(competitorCalls).toHaveLength(1);
      expect(reportCalls).toHaveLength(2);
      expect(reports).toHaveLength(1);
      expect(reportCalls[1]).toMatchObject({ competitor_id: competitorId, workspace_id: workspaceId, title, score: 60,
        metrics: expect.arrayContaining(comparisons.map((x, i) => expect.objectContaining({ label: x.label, yourValue: Number(x.ours),
          competitorValue: Number(x.theirs), unit: x.unit, direction: x.direction, observedAt: x.date, sourceNote: "Synthetic fixture observation " + i }))) });
    }, "competitive_reports");
    const open = button(title);
    await action(open, "Read the saved report with its two sourced numerical comparisons", () => open.click(), async () => {
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      await expect(page.getByText("Your value: 12 · Competitor: 8 posts", { exact: true })).toBeVisible();
    });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " creates, moves, edits and removes a synthetic monthly plan item", async ({ page, baseURL }, info) => {
    test.setTimeout(85_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true, currentCalendar: true });
    const id = "fixture-monthly-strategy-item";
    const title = "Synthetic winter launch";
    const resource = "/rest/v1/social_strategy_items";
    const reads: string[] = [];
    const creates: Record<string, unknown>[] = [];
    const updates: Record<string, unknown>[] = [];
    let saved: Record<string, unknown> | null = null;
    let deleted = 0;
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      switch (request.method()) {
        case "GET":
          expect(params.get("workspace_id")).toBe("eq." + workspaceId);
          reads.push(params.get("start_date") ?? "");
          return route.fulfill({ json: saved ? [saved] : [] });
        case "POST": {
          const data = request.postDataJSON();
          expect(data.workspace_id).toBe(workspaceId);
          creates.push(data);
          if (creates.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic strategy save unavailable" } });
          saved = { ...data, id, created_at: "2026-12-08T12:00:00Z" };
          return route.fulfill({ json: saved });
        }
        case "PATCH": {
          expect(params.get("workspace_id")).toBe("eq." + workspaceId);
          expect(params.get("id")).toBe("eq." + id);
          const data = request.postDataJSON();
          updates.push(data);
          saved = { ...saved, ...data };
          return route.fulfill({ json: saved });
        }
        case "DELETE":
          expect(params.get("workspace_id")).toBe("eq." + workspaceId);
          expect(params.get("id")).toBe("eq." + id);
          deleted++;
          saved = null;
          return route.fulfill({ status: 204 });
        default:
          return route.abort("blockedbyclient");
      }
    });
    const path = "/calendar";
    const action = recordWorkflow("overnight-calendar-strategy-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const ideas = page.getByRole("button", { name: "Ideas & strategy", exact: true });
    await ideas.click();
    const add = page.getByRole("button", { name: "Add to Planned", exact: true });
    const editor = page.getByRole("dialog", { name: "Add plan item", exact: true });
    const edit = page.getByRole("dialog", { name: "Edit plan item", exact: true });
    const label = editor.getByRole("textbox", { name: "Title", exact: true });
    const save = editor.getByRole("button", { name: "Save item", exact: true });
    const status = editor.getByRole("combobox", { name: "Status", exact: true });
    await action(add, "Open a new plan item directly in Planned", () => add.click(), () => expect(status).toHaveValue("planned"));
    await action(save, "Require a title before creating a plan item", () => save.click(), async () => {
      await expect(page.getByText("Give this plan item a title.", { exact: true })).toBeVisible();
      expect(creates).toHaveLength(0);
    });
    await action(label, "Set a fictional plan title", () => label.fill(title), () => expect(label).toHaveValue(title));
    async function choose(name: string, values: string[]) {
      const menu = editor.getByRole("combobox", { name, exact: true });
      for (const value of values) {
        await action(menu, "Choose " + value + " for " + name.toLowerCase(), () => menu.selectOption(value), () => expect(menu).toHaveValue(value));
      }
    }
    await choose("Type", ["product", "promotion", "campaign", "announcement", "idea", "launch"]);
    await choose("Status", ["awaiting_approval", "planned"]);
    await choose("Priority", ["low", "normal", "high"]);
    const start = editor.getByLabel("Start date", { exact: true });
    const end = editor.getByLabel("End date (optional)", { exact: true });
    const month = (await start.inputValue()).slice(0, 7);
    await action(start, "Set the launch start in the selected month", () => start.fill(month + "-08"), () => expect(start).toHaveValue(month + "-08"));
    await action(end, "Set a later launch end", () => end.fill(month + "-12"), () => expect(end).toHaveValue(month + "-12"));
    const instagram = editor.getByRole("button", { name: "Instagram", exact: true });
    const facebook = editor.getByRole("button", { name: "Facebook", exact: true });
    await action(instagram, "Select Instagram for the synthetic launch", () => instagram.click(), () => expect(instagram).toHaveAttribute("aria-pressed", "true"));
    await action(facebook, "Select and then remove Facebook from the plan", async () => {
      await facebook.click();
      await expect(facebook).toHaveAttribute("aria-pressed", "true");
      await facebook.click();
    }, () => expect(facebook).toHaveAttribute("aria-pressed", "false"));
    const description = editor.getByPlaceholder(/Product details, offer terms/);
    await action(description, "Set a fictional client and staff note", () => description.fill("Review the synthetic offer."), () => expect(description).toHaveValue("Review the synthetic offer."));
    await action(save, "Keep contents through the first failed mock write", () => save.click(), async () => {
      await expect(page.getByText("Could not save this plan item.", { exact: true })).toBeVisible();
      await expect(label).toHaveValue(title);
      expect(creates).toHaveLength(1);
    }, resource);
    const card = page.getByRole("article").filter({ has: page.getByRole("button", { name: /^Synthetic winter launch\b/ }) });
    await action(save, "Retry the same scoped plan item and display it in the board", () => save.click(), async () => {
      await expect(editor).toHaveCount(0);
      await expect(card).toBeVisible();
      expect(creates[1]).toEqual(creates[0]);
      expect(creates[1]).toMatchObject({ workspace_id: workspaceId, title, status: "planned", item_kind: "launch",
        priority: "high", start_date: month + "-08", end_date: month + "-12", platforms: ["instagram"], details: "Review the synthetic offer." });
    }, resource);
    const move = card.getByRole("combobox", { name: "Move " + title, exact: true });
    for (const value of ["in_progress", "awaiting_approval", "scheduled", "idea", "planned", "completed"]) {
      await action(move, "Persist the new board column " + value, () => move.selectOption(value), async () => {
        await expect(move).toHaveValue(value);
        expect(updates.at(-1)).toEqual({ status: value });
      }, resource);
    }
    await page.reload();
    await ideas.click();
    await expect(move).toHaveValue("completed");
    const open = card.getByRole("button", { name: /^Synthetic winter launch\b/ });
    await action(open, "Open the saved title to resume editing the existing item", () => open.click(), () => expect(edit).toBeVisible());
    await expect(edit.getByRole("button", { name: "Instagram", exact: true })).toHaveAttribute("aria-pressed", "true");
    const newNote = edit.getByPlaceholder(/Product details, offer terms/);
    await newNote.fill("Updated fixture note.");
    const editSave = edit.getByRole("button", { name: "Save item", exact: true });
    await action(editSave, "Update notes on the existing plan item", () => editSave.click(), async () => {
      await expect(edit).toHaveCount(0);
      expect(updates.at(-1)).toMatchObject({ title, status: "completed", details: "Updated fixture note." });
    }, resource);
    const openEdit = card.getByRole("button", { name: "Edit " + title, exact: true });
    await action(openEdit, "Open the same item from its edit action", () => openEdit.click(), () => expect(newNote).toHaveValue("Updated fixture note."));
    const remove = edit.getByRole("button", { name: "Delete", exact: true });
    page.once("dialog", (dialog) => dialog.dismiss());
    await action(remove, "Cancel removal and keep the synthetic item", () => remove.click(), async () => {
      await expect(edit).toBeVisible();
      expect(deleted).toBe(0);
    });
    page.once("dialog", (dialog) => dialog.accept());
    await action(remove, "Remove only the selected synthetic plan item", () => remove.click(), async () => {
      await expect(edit).toHaveCount(0);
      await expect(card).toHaveCount(0);
      expect(deleted).toBe(1);
    }, resource);
    await page.reload();
    await ideas.click();
    await expect(card).toHaveCount(0);
    expect(reads).toContainEqual(expect.stringContaining("lte." + month + "-"));
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " edits and resolves synthetic Create Post reviews without publishing", async ({ page, baseURL }, info) => {
    test.setTimeout(85_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const changeId = "00000000-0000-4000-8000-000000000035";
    const scheduleId = "00000000-0000-4000-8000-000000000036";
    const original = "2026-12-08T12:00:00.000Z";
    const updated = "2026-12-08T12:05:00.000Z";
    const future = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    const records = [auditDraftId, changeId, scheduleId].map((id, index) => ({
      id, workspace_id: workspaceId, status: "in_review", title: "Synthetic review " + index,
      primary_caption: "Fixture caption awaiting review", media_asset_ids: [], metadata: {},
      created_at: original, updated_at: original, scheduled_at: index === 2 ? future : null as string | null,
    }));
    const writes: { contentId: string; caption: string; expectedUpdatedAt: string }[] = [];
    const decisions: { contentId: string; expectedUpdatedAt: string; action: string; note?: string }[] = [];
    await isolate(page, baseURL!, async (route) => {
      const rawHandler = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      const handler = Buffer.from(rawHandler, "base64url").toString("utf8");
      const { data } = fromJSON(route.request().postDataJSON());
      if (handler.includes("getContentReviewAccess_createServerFn_handler")) {
        expect(data).toEqual({ workspaceId });
        await route.fulfill({ json: { result: { canManage: true } } });
        return true;
      }
      if (handler.includes("saveContentReview_createServerFn_handler")) {
        writes.push(data);
        const item = records.find((record) => record.id === data.contentId)!;
        expect(item).toBeDefined();
        expect(item.status).toBe("in_review");
        expect(data.expectedUpdatedAt).toBe(item.updated_at);
        item.primary_caption = data.caption;
        item.updated_at = updated;
        await route.fulfill({ json: { result: { status: "in_review" } } });
        return true;
      }
      if (!handler.includes("decideContentReview_createServerFn_handler")) return false;
      decisions.push(data);
      const item = records.find((record) => record.id === data.contentId)!;
      expect(item).toBeDefined();
      expect(data.expectedUpdatedAt).toBe(item.updated_at);
      expect(data.action).not.toBe("publish_now");
      item.status = { approve: "approved", changes_requested: "changes_requested", schedule: "scheduled" }[data.action as "approve" | "changes_requested" | "schedule"];
      item.updated_at = updated;
      await route.fulfill({ json: { result: { status: item.status } } });
      return true;
    });
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.route(origin + "/rest/v1/content_items**", async (route) => {
      expect(route.request().method()).toBe("GET");
      const itemFilter = new URL(route.request().url()).searchParams.get("id");
      const item = records.find((record) => itemFilter === "eq." + record.id);
      return route.fulfill({ json: item ?? records });
    });
    await page.route(origin + "/rest/v1/post_variants**", async (route) => {
      expect(route.request().method()).toBe("GET");
      const id = new URL(route.request().url()).searchParams.get("content_item_id")?.slice(3);
      const item = records.find((row) => row.id === id);
      return route.fulfill({ json: item ? [{ id: "fixture-variant-" + id, content_item_id: id, platform: "instagram", enabled: true,
        platform_options: {}, caption: item.primary_caption }] : [] });
    });
    const path = "/create?id=" + auditDraftId;
    const action = recordWorkflow("overnight-post-review-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const panel = page.getByRole("region", { name: "Admin review", exact: true });
    const caption = page.getByRole("textbox", { name: "Caption", exact: true });
    const edit = panel.getByRole("button", { name: "Edit review", exact: true });
    const approve = panel.getByRole("button", { name: "Approve", exact: true });
    const changes = panel.getByRole("button", { name: "Request changes", exact: true });
    const save = panel.getByRole("button", { name: "Save changes", exact: true });
    await expect(edit).toBeVisible();
    await expect(caption).toBeDisabled();
    await action(edit, "Unlock only the selected synthetic review for editing", () => edit.click(), async () => {
      await expect(caption).toBeEnabled();
      await expect(approve).toBeDisabled();
      await expect(changes).toBeDisabled();
    });
    const revised = "Updated fictional caption for review";
    await action(caption, "Edit the selected review caption", () => caption.fill(revised), () => expect(caption).toHaveValue(revised));
    await action(save, "Save the same post and keep it in review", () => save.click(), async () => {
      await expect(edit).toBeVisible();
      await expect(caption).toBeDisabled();
      expect(writes).toEqual([expect.objectContaining({ contentId: auditDraftId, expectedUpdatedAt: original, caption: revised })]);
      expect(decisions).toHaveLength(0);
    }, "saveContentReview");
    const publish = panel.getByRole("button", { name: "Approve & publish now", exact: true });
    page.once("dialog", (confirmation) => confirmation.dismiss());
    await action(publish, "Dismiss immediate publishing without invoking a decision or provider", () => publish.click(), async () => {
      await expect(panel).toBeVisible();
      expect(decisions).toHaveLength(0);
    });
    await action(approve, "Approve the refreshed review with no scheduling or publishing", () => approve.click(), async () => {
      await expect(panel).toHaveCount(0);
      expect(decisions[0]).toMatchObject({ expectedUpdatedAt: updated, action: "approve", contentId: auditDraftId });
    }, "decideContentReview");
    await page.reload();
    await expect(caption).toHaveValue(revised);
    await expect(panel).toHaveCount(0);
    await page.goto("/create?id=" + changeId);
    const note = panel.getByRole("textbox", { name: "Review note", exact: true });
    await action(note, "Write a synthetic review note", () => note.fill("Update the synthetic reference."), () => expect(note).toHaveValue("Update the synthetic reference."));
    await action(changes, "Request changes to the second fixture and retain the exact note", () => changes.click(), async () => {
      await expect(panel).toHaveCount(0);
      expect(decisions[1]).toEqual({ contentId: changeId, expectedUpdatedAt: original, action: "changes_requested", note: "Update the synthetic reference." });
    }, "decideContentReview");
    await page.goto("/create?id=" + scheduleId);
    const schedule = panel.getByRole("button", { name: "Approve & schedule", exact: true });
    await action(schedule, "Schedule only the third synthetic review for its stored future time", () => schedule.click(), async () => {
      await expect(panel).toHaveCount(0);
      expect(decisions[2]).toMatchObject({ contentId: scheduleId, expectedUpdatedAt: original, action: "schedule" });
      expect(records[2]).toMatchObject({ status: "scheduled", scheduled_at: future });
    }, "decideContentReview");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Client " + device + " cannot activate synthetic admin post-review controls", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    let checkedAccess = false;
    await isolate(page, baseURL!, async (route) => {
      const rawHandler = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      const handler = Buffer.from(rawHandler, "base64url").toString("utf8");
      if (!handler.includes("getContentReviewAccess_createServerFn_handler")) return false;
      checkedAccess = true;
      await route.fulfill({ json: { result: { canManage: true } } });
      return true;
    });
    await useFixture(page, "client", { controlAuditRecords: true });
    await page.route(origin + "/rest/v1/workspace_members**", (route) => route.fulfill({
      json: [{ workspace_id: workspaceId, role: "editor" }],
    }));
    await page.route(origin + "/rest/v1/content_items**", (route) => route.fulfill({ json: {
      id: auditDraftId, workspace_id: workspaceId, status: "in_review", title: "Synthetic read-only review",
      primary_caption: "Synthetic caption awaiting approval", media_asset_ids: [], metadata: {},
      created_at: "2026-12-08T12:00:00Z", updated_at: "2026-12-08T12:00:00Z", scheduled_at: null,
    } }));
    await page.goto("/create?id=" + auditDraftId);
    const caption = page.getByRole("textbox", { name: "Caption", exact: true });
    await expect(caption).toHaveValue("Synthetic caption awaiting approval");
    await expect.poll(() => checkedAccess).toBe(true);
    await expect(caption).toBeDisabled();
    await expect(page.getByRole("region", { name: "Admin review", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Approve & publish now", exact: true })).toHaveCount(0);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " retries a manual payment ledger write on the same synthetic invoice", async ({ page, baseURL }, info) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const invoiceNumber = "INV-AUDIT-MANUAL";
    const description = "Synthetic previously received bank transfer";
    const resource = "/rest/v1/client_invoices";
    const ledger: unknown[] = [];
    const inserts: Record<string, unknown>[] = [];
    const updates: Record<string, unknown>[] = [];
    const rows: Record<string, unknown>[] = [];
    let numbers = 0;
    await isolate(page, baseURL!, async (route) => {
      const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      if (!Buffer.from(encoded, "base64url").toString("utf8").includes("recordManualInvoicePayment_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      ledger.push(data);
      if (ledger.length === 1) {
        await route.fulfill({ status: 503, body: "Synthetic payment ledger unavailable" });
      } else {
        await route.fulfill({ json: { result: { recorded: true } } });
      }
      return true;
    });
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.route(origin + "/rest/v1/rpc/next_invoice_number", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ _workspace_id: workspaceId });
      numbers++;
      await route.fulfill({ json: numbers === 1 ? invoiceNumber : "INV-AUDIT-DUPLICATE" });
    });
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      if (request.method() === "POST") {
        const data = request.postDataJSON();
        expect(data.workspace_id).toBe(workspaceId);
        inserts.push(data);
        const id = inserts.length === 1 ? routedInvoiceId : "fixture-duplicate-invoice";
        rows.push({ ...data, id });
        return route.fulfill({ status: 201, json: { id } });
      }
      if (request.method() === "PATCH") {
        expect(params.get("id")).toBe("eq." + routedInvoiceId);
        expect(params.get("workspace_id")).toBe("eq." + workspaceId);
        const data = request.postDataJSON();
        updates.push(data);
        Object.assign(rows[0], data);
        return route.fulfill({ json: { id: routedInvoiceId } });
      }
      if (params.get("workspace_id") === "eq." + workspaceId && params.get("select")?.includes("line_items")) {
        return route.fulfill({ json: rows });
      }
      return route.fallback();
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-manual-invoice-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const drawer = page.getByRole("dialog");
    const invoices = drawer.getByRole("button", { name: "Invoices", exact: true });
    await invoices.click();
    const add = drawer.getByRole("button", { name: device === "phone" ? "Create Invoice" : "Add invoice", exact: true });
    await add.click();
    const form = drawer.locator("form").filter({ hasText: "What is the client paying for?" });
    await form.getByLabel("Description", { exact: true }).fill(description);
    await form.getByLabel("Invoice amount", { exact: true }).fill("125");
    if (device === "phone") await form.getByRole("button", { name: "5. Save", exact: true }).click();
    const status = form.getByRole("combobox", { name: "Status", exact: true });
    const method = form.getByRole("combobox", { name: "How was this paid?", exact: true });
    await action(status, "Open methods for recording an already received synthetic payment", () => status.selectOption("paid"), () => expect(method).toBeVisible());
    for (const value of ["cash", "check", "zelle", "venmo_cashapp", "card_other", "other", "ach"]) {
      await action(method, "Choose the fictional manual payment method " + value, () => method.selectOption(value), () => expect(method).toHaveValue(value));
    }
    const paidDate = form.getByLabel("Payment date", { exact: true });
    const reference = form.getByPlaceholder(/Check #, Zelle name, confirmation/);
    const issued = form.getByLabel("Issued", { exact: true });
    await action(issued, "Set the date of the fictional invoice", () => issued.fill("2026-11-20"), () => expect(issued).toHaveValue("2026-11-20"));
    await action(paidDate, "Set when the synthetic bank transfer was received", () => paidDate.fill("2026-12-01"), () => expect(paidDate).toHaveValue("2026-12-01"));
    await action(reference, "Preserve a fictional payment reference", () => reference.fill("Synthetic-ACH-001"), () => expect(reference).toHaveValue("Synthetic-ACH-001"));
    const save = form.getByRole("button", { name: device === "phone" ? "Save invoice" : "Add invoice", exact: true });
    await action(save, "Keep the editor usable when recording to the ledger fails after the invoice save", () => save.click(), async () => {
      await expect.poll(() => ledger.length).toBe(1);
      await expect(page.getByText("Invoice saved. The payment ledger couldn’t be updated. Save again to retry.", { exact: true })).toBeVisible();
      await expect(save).toBeEnabled();
      expect(inserts).toHaveLength(1);
      expect(numbers).toBe(1);
      await expect(method).toHaveValue("ach");
      await expect(reference).toHaveValue("Synthetic-ACH-001");
    }, "recordManualInvoicePayment");
    await action(save, "Retry ledger recording against the already saved invoice number", () => save.click(), async () => {
      await expect(form).toHaveCount(0);
      expect(inserts).toHaveLength(1);
      expect(numbers).toBe(1);
      expect(rows).toHaveLength(1);
      expect(inserts[0]).toMatchObject({ number: invoiceNumber, status: "paid", payment_provider: "manual_ach",
        paid_at: "2026-12-01T12:00:00.000Z", amount_paid_cents: 12500, provider_payment_id: "Synthetic-ACH-001" });
      expect(ledger).toEqual(Array(2).fill({ invoiceId: routedInvoiceId, method: "ach", paidAt: "2026-12-01T12:00:00.000Z", reference: "Synthetic-ACH-001" }));
      expect(updates).toHaveLength(1);
      expect(updates[0]).toMatchObject({ number: invoiceNumber, published_at: inserts[0].published_at });
    }, "recordManualInvoicePayment");
    await page.reload();
    await invoices.click();
    await expect(drawer.getByText(invoiceNumber, { exact: true })).toHaveCount(1);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " continues the same agent-built post when platform details fail to save", async ({ page, baseURL }, info) => {
    test.setTimeout(85_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const idea = "Create a fictional spring workshop announcement";
    const rewritten = "Updated synthetic caption from Wave Assist";
    const manual = "Fictional workshop opens soon. Join the first session.";
    const generations: Record<string, unknown>[] = [];
    const agentWrites: Record<string, unknown>[] = [];
    const manualVariants: Record<string, unknown>[] = [];
    const variantRows: Record<string, unknown>[] = [];
    let post: Record<string, unknown> | null = null;
    await isolate(page, baseURL!, async (route) => {
      const encoded = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      const handler = Buffer.from(encoded, "base64url").toString("utf8");
      if (handler.includes("getAgentConversation_createServerFn_handler") || handler.includes("syncAgentConversation_createServerFn_handler")) {
        await route.fulfill({ json: { result: { threadId: null, messages: [] } } });
        return true;
      }
      if (handler.includes("waveAssist_createServerFn_handler")) {
        const { data } = fromJSON(route.request().postDataJSON());
        generations.push(data);
        const primaryCaption = generations.length === 1 ? "Synthetic Wave Assist caption" : rewritten;
        await route.fulfill({ json: { result: { primaryCaption, variants: [
          { platform: "instagram", caption: "Synthetic Instagram-specific caption" },
          { platform: "facebook", caption: "Synthetic Facebook-specific caption" },
        ] } } });
        return true;
      }
      if (!handler.includes("createAgentPostDraft_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      agentWrites.push(data);
      if (agentWrites.length === 1) {
        await route.fulfill({ status: 503, body: "Synthetic draft writer unavailable" });
        return true;
      }
      post = { id: auditDraftId, workspace_id: workspaceId, status: "draft", title: idea,
        primary_caption: data.caption, media_asset_ids: [], scheduled_at: data.scheduledAt,
        metadata: { source: "my_agent", platforms: data.platforms, placement: data.placement, timing: data.timing },
        created_at: "2026-12-08T12:00:00Z", updated_at: "2026-12-08T12:00:00Z" };
      await route.fulfill({ json: { result: { id: auditDraftId, title: idea, variantsSaved: false } } });
      return true;
    });
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    await page.route(origin + "/rest/v1/content_items**", async (route) => {
      if (route.request().method() === "PATCH") {
        Object.assign(post!, route.request().postDataJSON());
        return route.fulfill({ json: post });
      }
      const params = new URL(route.request().url()).searchParams;
      if (params.get("id") === "eq." + auditDraftId) return route.fulfill({ json: post });
      return route.fallback();
    });
    await page.route(origin + "/rest/v1/post_variants**", async (route) => {
      if (route.request().method() === "POST") {
        for (const data of route.request().postDataJSON()) {
          manualVariants.push(data);
          variantRows.push({ ...data, id: "synthetic-recovered-" + data.platform });
        }
        return route.fulfill({ status: 201, json: [] });
      }
      if (route.request().method() === "PATCH") return route.fulfill({ status: 204 });
      return route.fulfill({ json: variantRows });
    });
    const path = "/my-agent";
    const action = recordWorkflow("overnight-agent-post-handoff-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter({ visible: true });
    const start = button("Create a post");
    const prompt = page.getByPlaceholder(/Example: Announce our new service/);
    await action(start, "Start a guided post inside the active synthetic agent profile", () => start.click(), () => expect(prompt).toBeVisible());
    const next = button("Continue");
    await expect(next).toBeDisabled();
    await action(prompt, "Set the fictional post brief", () => prompt.fill(idea), () => expect(prompt).toHaveValue(idea));
    await action(next, "Advance from brief to platform selection", () => next.click(), () => expect(button(/^facebook$/i)).toBeVisible());
    const facebook = button(/^facebook$/i);
    await action(facebook, "Add a second selected destination", () => facebook.click(), () => expect(facebook).toHaveAttribute("aria-pressed", "true"));
    const destinations = button("Continue with 2 platforms");
    await action(destinations, "Keep both selected platforms when choosing the format", () => destinations.click(), () => expect(button(/^story$/i)).toBeVisible());
    const story = button(/^story$/i);
    const caption = page.getByRole("textbox", { name: "Caption preview", exact: true });
    await action(story, "Generate synthetic Story copy for the two selected platforms", () => story.click(), async () => {
      await expect(caption).toHaveValue("Synthetic Wave Assist caption");
      expect(generations[0]).toMatchObject({ workspaceId, mode: "caption_suite", input: "Format: story\nPost brief: " + idea, platforms: ["instagram", "facebook"] });
    }, "waveAssist");
    const rewrite = button("Rewrite");
    await action(rewrite, "Request revised fictional copy while keeping the format", () => rewrite.click(), async () => {
      await expect(caption).toHaveValue(rewritten);
      expect(generations).toHaveLength(2);
    }, "waveAssist");
    await action(caption, "Prefer the manual caption over both generated adaptations", () => caption.fill(manual), () =>
      expect(page.getByText("This caption will be used for all selected platforms.", { exact: true })).toBeVisible());
    await action(next, "Advance to the timing choice", () => next.click(), () => expect(button("Schedule")).toBeVisible());
    const schedule = button("Schedule");
    const when = page.getByLabel(/Date and time/);
    const prepare = button("Prepare reviewable post");
    await action(schedule, "Require a time before preparing a scheduled draft", () => schedule.click(), async () => {
      await expect(when).toBeVisible();
      await expect(prepare).toBeDisabled();
    });
    await action(when, "Set the proposed local posting time without scheduling it", () => when.fill("2027-03-22T14:30"), () => expect(prepare).toBeEnabled());
    await action(prepare, "Keep the agent draft through the first rejected mock save", () => prepare.click(), async () => {
      await expect.poll(() => agentWrites.length).toBe(1);
      await expect(prepare).toBeEnabled();
      await expect(when).toHaveValue("2027-03-22T14:30");
      expect(post).toBeNull();
    }, "createAgentPostDraft");
    await action(prepare, "Create only a draft for manual review after retry", () => prepare.click(), async () => {
      await expect(button("Open draft")).toBeVisible();
      await expect(page.getByText("Platform details couldn’t be saved. Open the draft to review and save them.", { exact: true })).toBeVisible();
      expect(agentWrites[0]).toEqual(agentWrites[1]);
      expect(agentWrites[1]).toMatchObject({ workspaceId, idea, caption: manual, platforms: ["instagram", "facebook"], placement: "story",
        timing: "schedule", scheduledAt: "2027-03-22T18:30:00.000Z", variants: [] });
      expect(post).toMatchObject({ id: auditDraftId, status: "draft" });
    }, "createAgentPostDraft");
    const open = button("Open draft");
    const platforms = page.getByText("Accounts and captions · 2 selected", { exact: true });
    await action(open, "Open the same draft and recover the intended platforms from its saved plan", () => open.click(), async () => {
      await expect(page).toHaveURL(/\/create\?id=/);
      await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(manual);
      await expect(platforms).toBeVisible({ timeout: 6_000 });
      await expect(page.getByText("Review the recovered platforms and save this draft to restore their details.", { exact: true })).toBeVisible();
    });
    const save = device === "phone"
      ? page.locator('[aria-label="Post actions"]').getByRole("button", { name: "Save draft", exact: true })
      : button("Save draft").first();
    await action(save, "Restore the two Story destinations without opening any publishing provider", () => save.click(), async () => {
      await expect.poll(() => manualVariants.length).toBe(2);
      for (const platform of ["instagram", "facebook"]) {
        expect(manualVariants).toContainEqual(expect.objectContaining({ platform, content_item_id: auditDraftId, workspace_id: workspaceId,
          caption: manual, platform_options: { contentType: "story" } }));
      }
      expect(post).toMatchObject({ status: "draft", scheduled_at: "2027-03-22T18:30:00.000Z" });
    }, "post_variants");
    await page.reload();
    await expect(platforms).toBeVisible();
    await platforms.click();
    await expect(page.getByRole("textbox", { name: "Instagram caption", exact: true })).toHaveValue(manual);
  });
}

for (const device of ["desktop", "phone"] as const) {
  for (const role of ["owner", "staff-media", "client"] as const) {
    test(role + " " + device + " follows the role-scoped My Agent shortcuts", async ({ page, baseURL }, info) => {
      test.setTimeout(95_000);
      await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
      await isolate(page, baseURL!, async (route) => {
        const raw = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
        const handler = Buffer.from(raw, "base64url").toString("utf8");
        if (!["getAgentConversation", "syncAgentConversation"].some((name) => handler.includes(name + "_createServerFn_handler"))) return false;
        await route.fulfill({ json: { result: { threadId: null, cloudAvailable: false, messages: [] } } });
        return true;
      });
      await useFixture(page, role, { controlAuditRecords: true });
      const home = "/my-agent";
      const action = recordWorkflow("overnight-agent-shortcuts-" + role + "-" + device + "-" + info.project.name, role, device, home);
      const composer = page.getByPlaceholder("Message My Agent…");
      const send = page.getByRole("button", { name: "Send message", exact: true });
      const operation = "Open client projects";
      const byIntent = new Map([
        [operation, "Workspace Operations"],
        ["Open the posting calendar", "Schedule & Publish Review"],
        ["Browse media files", "Media"],
      ]);
      async function panelFor(intent: string) {
        await page.goto(home);
        const title = byIntent.get(intent)!;
        const panel = page.locator("section").filter({ has: page.getByText(title, { exact: true }) }).last();
        await expect(composer).toBeVisible();
        await composer.fill(intent);
        await expect(send).toBeEnabled();
        await action(send, "Open the " + title + " panel through the conversation composer", () => send.click(), async () => {
          await expect(panel).toBeVisible();
          await expect(composer).toHaveValue("");
          await expect(page.getByRole("article").getByText(intent, { exact: true }).last()).toBeVisible();
        });
        return panel;
      }
      async function follow(intent: string, label: string, expected: string) {
        const panel = await panelFor(intent);
        const shortcut = panel.getByRole("button", { name: label, exact: true });
        await expect(shortcut).toBeEnabled();
        const headings: Record<string, string> = {
          "/clients": "Clients", "/projects": "Projects", "/my-projects": "Your Projects", "/deliveries": "Your Content",
          "/content": "Content library", "/creative-studio": "Creative Studio", "/video-maker": "Video Maker",
          "/calendar": "Calendar & strategy", "/approvals": "Approvals",
        };
        await action(shortcut, "Open the " + label + " destination for " + role, () => shortcut.click(), async () => {
          await expect(page).toHaveURL((url) => url.pathname === expected);
          await expect(page.getByRole("heading", { name: headings[expected], exact: true, level: 1 })).toBeVisible();
        });
      }
      if (role === "owner") {
        await follow(operation, "Clients, invoices & contracts", "/clients");
        await follow(operation, "Projects", "/projects");
      } else if (role === "client") {
        const panel = await panelFor(operation);
        await expect(panel.getByRole("button", { name: "Clients, invoices & contracts", exact: true })).toHaveCount(0);
        await follow(operation, "Projects", "/my-projects");
        await follow(operation, "Deliveries & Frame.io", "/deliveries");
      } else {
        await follow("Browse media files", "Browse library", "/content");
        await follow("Browse media files", "Graphic", "/creative-studio");
        await follow("Browse media files", "Video", "/video-maker");
        await follow("Open the posting calendar", "Review drafts", "/content");
        await follow("Open the posting calendar", "Open calendar", "/calendar");
        await follow("Open the posting calendar", "Approvals", "/approvals");
        const panel = await panelFor("Open the posting calendar");
        const create = panel.getByRole("button", { name: "Create next post", exact: true });
        await action(create, "Start a draft without scheduling or publishing", () => create.click(), () =>
          expect(page.getByPlaceholder(/Example: Announce our new service/)).toBeVisible());
      }
    });
  }
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " edits the linked posts for the selected synthetic campaign", async ({ page, baseURL }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1440, height: 852 });
    const selectedId = "00000000-0000-4000-8000-000000000043";
    const secondaryId = "00000000-0000-4000-8000-000000000044";
    const selectedName = "Synthetic campaign with two posts";
    const secondaryName = "Other synthetic campaign";
    const secondPost = "Synthetic story post";
    const firstPost = "Synthetic lead post";
    const manual = "Synthetic manual edit stays with this story.";
    const generated = "Generated fixture caption for the lead post.";
    const platformGenerated = "Generated fixture caption tailored to Instagram.";
    const today = "2026-12-08T12:00:00Z";
    const campaign = { id: selectedId, workspace_id: workspaceId, name: selectedName, goal: "leads", start_date: "2026-12-01", end_date: "2026-12-21",
      platforms: ["instagram", "facebook"], max_posts: 2, posting_hours: ["09:00", "15:00"], excluded_days: [],
      approval_required: true, optimization_mode: "approval_required", status: "draft", created_at: today };
    const knownContent = [
      { id: auditDraftId, title: firstPost, status: "draft", primary_caption: "", metadata: { source: "campaign_manager", campaignPlanId: selectedId, platform: "instagram", contentFormat: "feed", campaignBrief: "Fixture feed brief" } },
      { id: contentId, title: secondPost, status: "draft", primary_caption: "Previously saved story caption", metadata: { source: "campaign_manager", campaignPlanId: selectedId, platform: "facebook", contentFormat: "story", campaignBrief: "Fixture Story brief" } },
    ].map((value) => ({ ...value, workspace_id: workspaceId, media_asset_ids: [], scheduled_at: null, created_at: today, updated_at: today }));
    const calls: Record<string, unknown>[] = [];
    const variants: Record<string, unknown>[] = [];
    await isolate(page, baseURL!, async (route) => {
      const raw = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      if (!Buffer.from(raw, "base64url").toString("utf8").includes("waveAssist_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      calls.push(data);
      await route.fulfill({ json: { result: { primaryCaption: generated, variants: [{ platform: "instagram", caption: platformGenerated }] } } });
      return true;
    });
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    await page.route(origin + "/rest/v1/campaign_plans**", async (route) => {
      expect(route.request().method()).toBe("GET");
      expect(new URL(route.request().url()).searchParams.get("workspace_id")).toBe("eq." + workspaceId);
      return route.fulfill({ json: [campaign, { ...campaign, id: secondaryId, name: secondaryName }] });
    });
    await page.route(origin + "/rest/v1/content_items**", async (route) => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      if (request.method() === "PATCH") {
        const item = knownContent.find((row) => params.get("id") === "eq." + row.id);
        expect(item).toBeDefined();
        expect(params.get("workspace_id")).toBe("eq." + workspaceId);
        Object.assign(item!, request.postDataJSON());
        return route.fulfill({ status: 204 });
      }
      const id = params.get("id");
      if (id) return route.fulfill({ json: knownContent.find((row) => id === "eq." + row.id) ?? null });
      return route.fulfill({ json: knownContent });
    });
    await page.route(origin + "/rest/v1/post_variants**", async (route) => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      if (request.method() === "POST") {
        const data = request.postDataJSON();
        variants.push({ ...data, id: "fixture-campaign-variant-" + data.platform });
        return route.fulfill({ status: 201, json: [] });
      }
      if (request.method() === "PATCH") {
        const variant = variants.find((row) => params.get("id") === "eq." + row.id);
        expect(variant).toBeDefined();
        Object.assign(variant!, request.postDataJSON());
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: variants.filter((row) => params.get("content_item_id") === "eq." + row.content_item_id) });
    });
    const path = "/campaigns";
    const action = recordWorkflow("overnight-campaign-command-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const command = page.locator("#campaign-command-detail").filter({ visible: true });
    const card = (title: string) => command.locator("article").filter({ hasText: title });
    const area = (title: string) => card(title).getByPlaceholder("Generate a Brand Voice caption or write one here…");
    const bulk = command.getByRole("button", { name: "Generate missing captions", exact: true });
    const second = page.getByRole("button", { name: /^Other synthetic campaign\b/ }).filter({ visible: true });
    await expect(area(firstPost)).toBeVisible();
    await action(second, "Select a different fictional campaign without showing the previous campaign posts", () => second.click(), async () => {
      await expect(command.getByText(secondaryName, { exact: true })).toBeVisible();
      await expect(area(firstPost)).toHaveCount(0);
      await expect(bulk).toBeDisabled();
    });
    const select = page.getByRole("button", { name: /^Synthetic campaign with two posts\b/ }).filter({ visible: true });
    await action(select, "Return to the selected campaign and display only its two linked drafts", () => select.click(), async () => {
      await expect(area(firstPost)).toHaveValue("");
      await expect(area(secondPost)).toHaveValue("Previously saved story caption");
    });
    await action(bulk, "Generate a caption only for the missing linked draft", () => bulk.click(), async () => {
      await expect(area(firstPost)).toHaveValue(generated);
      await expect(area(secondPost)).toHaveValue("Previously saved story caption");
      await expect(bulk).toBeDisabled();
      expect(calls).toEqual([expect.objectContaining({ workspaceId, platforms: ["instagram"], mode: "caption_suite" })]);
      expect(variants).toEqual([expect.objectContaining({ workspace_id: workspaceId, content_item_id: auditDraftId,
        platform: "instagram", enabled: true, caption: platformGenerated })]);
    }, "waveAssist");
    const storyCaption = area(secondPost);
    await action(storyCaption, "Edit only the second post’s caption", () => storyCaption.fill(manual), () => expect(storyCaption).toHaveValue(manual));
    const save = card(secondPost).getByRole("button", { name: "Save caption", exact: true });
    await action(save, "Save the manual caption and recover its planned Story variant", () => save.click(), async () => {
      await expect(page.getByText("Campaign caption saved.", { exact: true })).toBeVisible();
      await expect(save).toBeDisabled();
      expect(knownContent[0]).toMatchObject({ status: "draft", primary_caption: generated });
      expect(knownContent[1]).toMatchObject({ status: "draft", primary_caption: manual, metadata: { captionState: "ready_for_review" } });
      expect(variants[1]).toMatchObject({ platform: "facebook", caption: manual, platform_options: { contentType: "story" }, content_item_id: contentId });
    }, "post_variants");
    const open = card(secondPost).getByRole("link", { name: "Open full post", exact: true });
    await action(open, "Open only the linked Story draft in the full editor", () => open.click(), async () => {
      await expect(page).toHaveURL((url) => url.pathname === "/create" && url.searchParams.get("id") === contentId);
      await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(manual);
    });
    await page.goto(path);
    await expect(area(secondPost)).toHaveValue(manual);
    const resume = command.getByRole("button", { name: "Continue building", exact: true });
    await action(resume, "Resume the stored campaign as a manual plan", () => resume.click(), async () => {
      if (device === "phone") await expect(page.getByText(/Continuing from “Synthetic campaign with two posts”/)).toBeVisible();
      else await expect(page.getByLabel("Campaign name", { exact: true })).toHaveValue(selectedName);
    });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Subscriber " + device + " confirms and reverses synthetic billing cancellation", async ({ page, baseURL }, info) => {
    test.setTimeout(70_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const portal = "https://example.invalid/fixture-billing-portal";
    const invoice = "https://example.invalid/fixture-subscription-invoice";
    const changes: Record<string, unknown>[] = [];
    const billingRequests: Record<string, unknown>[] = [];
    let scheduled = false;
    await isolate(page, baseURL!, async (route) => {
      const raw = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      const handler = Buffer.from(raw, "base64url").toString("utf8");
      if (handler.includes("getSocialSubscription_createServerFn_handler")) {
        await route.fulfill({ json: { result: {
          subscription: { plan: "full", status: "active", account_limit: 6, stripe_customer_id: "synthetic-stripe-customer",
            entitlement_source: "stripe", internal_test_access: false, cancel_at_period_end: scheduled, current_period_end: "2027-12-31T12:00:00Z" },
          plans: { full: { name: "Current" } }, connectedAccounts: 2, invoices: [
            { stripe_invoice_id: "synthetic-stripe-invoice", invoice_number: "SYNTHETIC-2026-12", amount_paid_cents: 6999,
              currency: "usd", created_at: "2026-12-01T12:00:00Z", status: "paid", hosted_invoice_url: invoice },
          ],
        } } });
        return true;
      }
      if (handler.includes("createSocialBillingPortal_createServerFn_handler")) {
        const { data } = fromJSON(route.request().postDataJSON());
        billingRequests.push(data);
        await route.fulfill({ json: { result: { url: portal } } });
        return true;
      }
      if (!handler.includes("updateSocialSubscriptionCancellation_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      changes.push(data);
      if (changes.length === 1) {
        await route.fulfill({ status: 503, body: "Synthetic cancellation update unavailable" });
        return true;
      }
      scheduled = data.cancelAtPeriodEnd;
      await route.fulfill({ json: { result: { cancelAtPeriodEnd: scheduled } } });
      return true;
    });
    await useFixture(page, "subscriber", { controlAuditRecords: true });
    await page.context().route(invoice, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Isolated subscription invoice</h1>" }));
    await page.context().route(portal, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Isolated billing portal</h1>" }));
    const path = "/settings";
    const action = recordWorkflow("overnight-billing-lifecycle-" + device + "-" + info.project.name, "subscriber", device, path);
    await page.goto(path);
    const billing = page.locator("section").filter({ has: page.getByRole("heading", { name: "Plan and billing", exact: true }) });
    const button = (name: string) => billing.getByRole("button", { name, exact: true });
    const cancel = button("Cancel at period end");
    const keep = button("Keep subscription");
    const confirm = button("Schedule cancellation");
    const resume = button("Keep subscription active");
    const refresh = async (expected: boolean) => {
      await expect(expected ? resume : cancel).toBeVisible();
      expect(scheduled).toBe(expected);
    };
    await expect(billing.getByText("Current · 2/6 accounts", { exact: true })).toBeVisible();
    await action(cancel, "Review a future cancellation without queuing a request", () => cancel.click(), async () => {
      await expect(confirm).toBeVisible();
      expect(changes).toHaveLength(0);
    });
    await action(keep, "Close confirmation with the synthetic subscription active", () => keep.click(), async () => {
      await expect(confirm).toHaveCount(0);
      expect(changes).toHaveLength(0);
      await refresh(false);
    });
    await cancel.click();
    await action(confirm, "Keep confirmation available after the mock billing service rejects the update", () => confirm.click(), async () => {
      await expect.poll(() => changes.length).toBe(1);
      await expect(confirm).toBeEnabled();
      await refresh(false);
    }, "updateSocialSubscriptionCancellation");
    await action(confirm, "Schedule cancellation on the isolated active subscription only", () => confirm.click(), async () => {
      await refresh(true);
      expect(changes).toEqual(Array(2).fill({ workspaceId, cancelAtPeriodEnd: true }));
    }, "updateSocialSubscriptionCancellation");
    await page.reload();
    await refresh(true);
    await action(resume, "Reverse the scheduled cancellation and retain access", () => resume.click(), async () => {
      await refresh(false);
      expect(changes[2]).toEqual({ workspaceId, cancelAtPeriodEnd: false });
    }, "updateSocialSubscriptionCancellation");
    await page.reload();
    await refresh(false);
    const history = billing.locator("summary").filter({ hasText: "Billing history" });
    const view = billing.getByRole("link", { name: "View invoice", exact: true });
    await action(history, "Open only the synthetic subscription billing history", () => history.click(), () => expect(view).toHaveAttribute("href", invoice));
    await action(view, "Open the fictional provider invoice destination in an isolated tab", async () => {
      const [popup] = await Promise.all([page.waitForEvent("popup"), view.click()]);
      await expect(popup.getByRole("heading", { name: "Isolated subscription invoice", exact: true })).toBeVisible();
      await popup.close();
    }, () => expect(view).toBeVisible());
    const manage = button("Manage payment method in Stripe");
    await action(manage, "Follow only the isolated billing portal location", () => manage.click(), async () => {
      await expect(page).toHaveURL(portal);
      await expect(page.getByRole("heading", { name: "Isolated billing portal", exact: true })).toBeVisible();
      expect(billingRequests).toEqual([{ workspaceId }]);
    }, "createSocialBillingPortal");
  });
}

test.describe("isolated HTTPS Drive handoff", () => {
  test.use({ ignoreHTTPSErrors: true });
  for (const mode of ["standalone", "browser"] as const) {
    test("Media Manager phone preserves the same draft through the " + mode + " Drive handoff", async ({ page, baseURL }, info) => {
      test.skip(process.env.WAVEOS_DRIVE_HTTPS !== "1", "requires the isolated HTTPS loopback fixture");
      test.setTimeout(60_000);
      expect(new URL(baseURL!).protocol).toBe("https:");
      await page.setViewportSize({ width: 393, height: 852 });
      await isolate(page, baseURL!);
      await useFixture(page, "staff-media", { controlAuditRecords: true, mediaDraft: true });
      await page.addInitScript(({ standalone }) => {
        Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1" });
        Object.defineProperty(navigator, "standalone", { configurable: true, value: standalone });
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
          writeText: async (value: string) => { document.documentElement.dataset.auditDriveClipboard = value; },
        } });
      }, { standalone: mode === "standalone" });
      const newCaption = "Synthetic saved work before opening Drive";
      const path = "/create?id=" + auditDraftId;
      let saved = { id: auditDraftId, workspace_id: workspaceId, status: "draft", title: "Synthetic Drive draft",
        primary_caption: "Old synthetic caption", media_asset_ids: [], metadata: {}, scheduled_at: null,
        created_at: "2026-12-08T12:00:00Z", updated_at: "2026-12-08T12:00:00Z" };
      const writes: Record<string, unknown>[] = [];
      const driveRequests: Record<string, unknown>[] = [];
      await page.route(origin + "/rest/v1/content_items**", async (route) => {
        const req = route.request();
        if (req.method() === "PATCH") {
          expect(new URL(req.url()).searchParams.get("id")).toBe("eq." + auditDraftId);
          const payload = req.postDataJSON();
          writes.push(payload);
          saved = { ...saved, ...payload };
        }
        return route.fulfill({ json: saved });
      });
      await page.route(new URL("/api/external-media/google_drive", baseURL).href, async (route) => {
        const payload = route.request().postDataJSON();
        driveRequests.push(payload);
        if (payload.action === "mobile_picker") {
          expect(payload).toEqual({ workspaceId, action: "mobile_picker", returnPath: path });
          return route.fulfill({ status: 503, json: { error: "oauth_state_failed" } });
        }
        return route.fulfill({ json: { configured: true, connected: true, reconnectRequired: false,
          accessMode: "selected_files", account: null } });
      });
      const action = recordWorkflow("overnight-drive-" + mode + "-" + info.project.name, "staff-media", "phone", path);
      await page.goto(path);
      const caption = page.getByRole("textbox", { name: "Caption", exact: true });
      await expect(caption).toHaveValue(saved.primary_caption);
      await action(caption, "Enter the fictional caption that must survive Drive handoff", () => caption.fill(newCaption), () => expect(caption).toHaveValue(newCaption));
      const picker = page.getByRole("dialog", { name: "Pick from library", exact: true });
      const add = page.getByRole("button", { name: "Add media", exact: true });
      await action(add, "Open the media picker with the same editable draft", () => add.click(), () => expect(picker).toBeVisible());
      const drive = picker.getByRole("button", { name: "Google Drive", exact: true });
      const openInSafari = picker.getByRole("button", { name: "Open in Safari", exact: true });
      const continueSafari = picker.getByRole("button", { name: "Continue in Safari", exact: true });
      await action(drive, "Offer the correct Drive path for the simulated browser mode", () => drive.click(), () =>
        expect(mode === "standalone" ? continueSafari : openInSafari).toBeVisible());
      if (mode === "standalone") {
        await action(continueSafari, "Save the same post before a failed synthetic Safari handoff", () => continueSafari.click(), async () => {
          await expect(picker.getByRole("alert")).toHaveText("Google Drive could not start. Please try again.");
          await expect(continueSafari).toBeEnabled();
          expect(writes.at(-1)).toMatchObject({ primary_caption: newCaption });
          expect(driveRequests).toContainEqual({ workspaceId, action: "mobile_picker", returnPath: path });
        }, "google_drive mobile_picker");
      } else {
        const save = picker.getByRole("button", { name: "Save draft for Safari", exact: true });
        await action(openInSafari, "Show the browser’s manual Safari handoff option", () => openInSafari.click(), () => expect(save).toBeVisible());
        const field = picker.getByRole("textbox", { name: "Saved-draft Safari link", exact: true });
        const link = new URL(path, baseURL).href;
        await action(save, "Save the same draft before showing its secure link", () => save.click(), async () => {
          await expect(field).toHaveValue(link);
          await expect(picker.getByRole("link", { name: "Open saved draft in Safari", exact: true })).toHaveAttribute("href", "x-safari-" + link);
          expect(writes.at(-1)).toMatchObject({ primary_caption: newCaption });
          expect(driveRequests.filter((request) => request.action === "mobile_picker")).toHaveLength(0);
        }, "client draft storage");
        const copy = picker.getByRole("button", { name: "Copy saved-draft link", exact: true });
        await action(copy, "Copy a link containing the saved draft ID and no caption", () => copy.click(), () =>
          expect(page.locator("html")).toHaveAttribute("data-audit-drive-clipboard", link));
      }
      await page.goto(path + "&drive_error=google_account_mismatch");
      await expect(caption).toHaveValue(newCaption);
      await expect(page.getByText("Google Drive used a different account than the one connected to this workspace. No files were added.", { exact: false })).toBeVisible();
      const again = page.getByRole("button", { name: "Choose media again", exact: true });
      await action(again, "Return to the library from the rejected synthetic account callback", () => again.click(), () => expect(picker).toBeVisible());
      expect(saved.status).toBe("draft");
    });
  }
});

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " retries the approval queue and attachments and resolves a fictional decision", async ({ page, baseURL }, info) => {
    test.setTimeout(85_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const title = "Synthetic approval recovery item";
    const other = "Second synthetic approval";
    const today = "2026-12-08T12:00:00Z";
    const list = [
      { id: auditDraftId, title, status: "in_review", media_asset_ids: [auditVideoId], primary_caption: "Synthetic first review caption" },
      { id: contentId, title: other, status: "in_review", media_asset_ids: [], primary_caption: "Synthetic second review caption" },
    ].map((item) => ({ ...item, workspace_id: workspaceId, updated_at: today, created_at: today, metadata: {} }));
    let available = false;
    let mediaAvailable = false;
    const decisions: Record<string, unknown>[] = [];
    await page.route(origin + "/rest/v1/content_items**", async (route) => {
      expect(route.request().method()).toBe("GET");
      const filters = new URL(route.request().url()).searchParams;
      if (filters.has("id")) return route.fulfill({ json: list.find((item) => "eq." + item.id === filters.get("id")) ?? null });
      if (filters.has("status") && !available) return route.fulfill({ status: 400, json: { message: "Synthetic approval queue error" } });
      const status = filters.get("status");
      return route.fulfill({ json: status ? list.filter((item) => status.includes(item.status)) : list });
    });
    await page.route(origin + "/rest/v1/media_assets**", async (route) => {
      const filters = new URL(route.request().url()).searchParams;
      if (!filters.get("id")?.includes(auditVideoId)) return route.fallback();
      if (!mediaAvailable) return route.fulfill({ status: 400, json: { message: "Synthetic approval attachment error" } });
      return route.fulfill({ json: [{ id: auditVideoId, workspace_id: workspaceId, name: "Synthetic approval image",
        mime_type: "image/png", size_bytes: 70, source_provider: "waveos",
        source_web_url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPqEAAAAASUVORK5CYII=" }] });
    });
    await page.route(origin + "/rest/v1/rpc/decide_content_approval", async (route) => {
      const payload = route.request().postDataJSON();
      decisions.push(payload);
      if (decisions.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic decision save failed" } });
      const selected = list.find((item) => item.id === payload._content_id)!;
      expect(selected).toBeDefined();
      selected.status = payload._decision;
      return route.fulfill({ json: selected.status });
    });
    const path = "/approvals";
    const action = recordWorkflow("overnight-approvals-recovery-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter({ visible: true });
    const retry = button("Try again");
    const first = button(/^Synthetic approval recovery item/);
    const second = button(/^Second synthetic approval/);
    const queue = page.getByRole("heading", { name: "Approval queue", exact: true });
    await expect(page.getByRole("alert").filter({ hasText: "The approval queue couldn’t load." })).toBeVisible({ timeout: 18_000 });
    await action(retry, "Reload the same approval queue after a synthetic read error", async () => {
      available = true;
      await retry.click();
    }, async () => {
      await expect(first).toBeVisible();
      await expect(second).toBeVisible();
    }, "content_items");
    const heading = page.getByRole("heading", { name: title, exact: true });
    await action(first, "Open the selected review and focus its heading", () => first.click(), () => expect(heading).toBeFocused());
    const attachRetry = button("Attachments couldn’t load. Try again");
    await expect(attachRetry).toBeVisible({ timeout: 18_000 });
    await action(attachRetry, "Retry only the failed fixture attachment query", async () => {
      mediaAvailable = true;
      await attachRetry.click();
    }, () => expect(page.getByRole("img", { name: "Synthetic approval image", exact: true })).toBeVisible(), "media_assets");
    if (device === "phone") {
      const back = button("Back to approvals");
      await action(back, "Return focus to the mobile queue without losing its records", () => back.click(), async () => {
        await expect(queue).toBeFocused();
        await expect(first).toBeVisible();
        await expect(heading).toHaveCount(0);
      });
      await first.click();
    }
    const open = page.getByRole("link", { name: "Open in editor", exact: true });
    await action(open, "Open the same scoped post in its editor", () => open.click(), async () => {
      await expect(page).toHaveURL((url) => url.pathname === "/create" && url.searchParams.get("id") === auditDraftId);
      await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue("Synthetic first review caption");
    });
    await page.goto(path);
    await first.click();
    const note = page.getByRole("textbox", { name: "Decision note (optional)", exact: true });
    const revise = button("Request changes");
    await action(note, "Keep a fictional note with the approval decision", () => note.fill("Replace the synthetic closing line."), () => expect(note).toHaveValue("Replace the synthetic closing line."));
    await action(revise, "Keep the selected item and note after an isolated save failure", () => revise.click(), async () => {
      await expect(page.getByText("The decision couldn’t be saved. Try again.", { exact: true })).toBeVisible();
      await expect(note).toHaveValue("Replace the synthetic closing line.");
      expect(list[0].status).toBe("in_review");
    }, "decide_content_approval");
    await action(revise, "Request changes with the same selected post and exact note", () => revise.click(), async () => {
      await expect(page.getByText("Changes requested", { exact: true }).filter({ visible: true }).last()).toBeVisible();
      expect(decisions).toEqual(Array(2).fill({ _content_id: auditDraftId, _decision: "changes_requested", _note: "Replace the synthetic closing line." }));
      expect(list[0].status).toBe("changes_requested");
    }, "decide_content_approval");
    if (device === "phone") await button("Back to approvals").click();
    await second.click();
    const reject = button("Reject");
    await action(reject, "Reject only the second fictional post without publishing", () => reject.click(), async () => {
      await expect(second).toHaveCount(0);
      expect(list[1].status).toBe("rejected");
    }, "decide_content_approval");
    const all = button("All posts");
    await action(all, "Show the rejected record in All posts without returning it to pending", () => all.click(), () => expect(second).toBeVisible());
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " rechecks duplicate Feed and Story destinations before a simulated publish", async ({ page, baseURL }, info) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const duplicateUrl = "https://example.invalid/fictional-story";
    const decisionCalls: Record<string, unknown>[] = [];
    const publishCalls: Record<string, unknown>[] = [];
    await isolate(page, baseURL!, async (route) => {
      const raw = new URL(route.request().url()).pathname.slice("/_serverFn/".length);
      if (!Buffer.from(raw, "base64url").toString("utf8").includes("publishContentItem_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      publishCalls.push(data);
      const result = data.allowDuplicate
        ? { success: 1, failed: 1, pending: 0 }
        : { success: 0, failed: 0, pending: 0, duplicateGuard: [{
            existingAttemptId: "synthetic-prior-publish",
            platform: "instagram",
            requestKey: "fixture:story",
            postUrl: duplicateUrl,
            attemptedAt: "2026-12-08T12:00:00Z",
          }] };
      await route.fulfill({ json: { result } });
      return true;
    });
    await useFixture(page, "owner", { controlAuditRecords: true, mediaDraft: true, videoSource: "/waveos-icon-192.png" });
    await page.route(origin + "/rest/v1/rpc/submit_content_for_approval", async (route) => {
      decisionCalls.push(route.request().postDataJSON());
      await route.fulfill({ json: "approved" });
    });
    await page.context().route(duplicateUrl, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Previously published fictional story</h1>" }));
    const path = "/create?id=" + auditDraftId;
    const action = recordWorkflow("overnight-publish-duplicates-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const story = page.getByRole("checkbox", { name: /Also publish to Story/ });
    await expect(story).toBeEnabled();
    await action(story, "Include an additional Story destination in the fictional post", () => story.check(), () => expect(story).toBeChecked());
    const now = page.getByRole("button", { name: "Post now", exact: true }).filter({ visible: true });
    const duplicate = page.getByRole("dialog", { name: "This was already published", exact: true });
    async function initialConfirmation() {
      page.once("dialog", async (confirmation) => {
        expect(confirmation.message()).toContain("Instagram Story");
        expect(confirmation.message()).toContain("Publish right now?");
        await confirmation.accept();
      });
      await now.click();
    }
    await action(now, "Stop both destinations at the duplicate check after confirmation", initialConfirmation, async () => {
      await expect(duplicate).toBeVisible();
      await expect(duplicate.getByText("Instagram Story", { exact: true })).toBeVisible();
      expect(publishCalls).toEqual([{ contentId: auditDraftId, expectedPlatforms: ["instagram"], expectedAlsoStory: true, allowDuplicate: false }]);
    }, "publishContentItem");
    const existing = duplicate.getByRole("link", { name: "Open existing post", exact: true });
    await action(existing, "Inspect the previously recorded fictional Story without another publish", async () => {
      const [popup] = await Promise.all([page.waitForEvent("popup"), existing.click()]);
      await expect(popup.getByRole("heading", { name: "Previously published fictional story", exact: true })).toBeVisible();
      await popup.close();
    }, () => expect(duplicate).toBeVisible());
    const cancel = duplicate.getByRole("button", { name: "Don't publish", exact: true });
    await action(cancel, "Dismiss the duplicate and leave both destinations unsent", () => cancel.click(), async () => {
      await expect(duplicate).toHaveCount(0);
      expect(publishCalls).toHaveLength(1);
      await expect(story).toBeChecked();
    });
    await initialConfirmation();
    await expect(duplicate).toBeVisible();
    const publish = duplicate.getByRole("button", { name: "Publish another copy", exact: true });
    await action(publish, "Override the duplicate guard only for the same two simulated destinations", () => publish.click(), async () => {
      await expect(page).toHaveURL((url) => url.pathname === "/social" && url.searchParams.get("view") === "posts");
      await expect(page.getByText(/Published to 1, 1 failed/)).toBeVisible();
      expect(publishCalls).toEqual([
        { contentId: auditDraftId, expectedPlatforms: ["instagram"], expectedAlsoStory: true, allowDuplicate: false },
        { contentId: auditDraftId, expectedPlatforms: ["instagram"], expectedAlsoStory: true, allowDuplicate: false },
        { contentId: auditDraftId, expectedPlatforms: ["instagram"], expectedAlsoStory: true, allowDuplicate: true },
      ]);
      expect(decisionCalls).toEqual(Array(2).fill({ _content_id: auditDraftId, _requested_action: "publish_now" }));
    }, "publishContentItem");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " creates a synthetic wedding client and issues a second-account invite", async ({ page, baseURL }, info) => {
    test.setTimeout(80_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const brand = "Synthetic wedding studio";
    const email = "synthetic-wedding@example.invalid";
    const token = "synthetic-invite-token";
    const calls: { _workspace_id: string; _workspace: Record<string, unknown>; _contact: Record<string, unknown>; _match_id: null }[] = [];
    const invites: unknown[] = [];
    const messages: unknown[] = [];
    let created: Record<string, unknown> | null = null;
    await page.route(origin + "/rest/v1/rpc/create_client_with_crm", async (route) => {
      const payload = route.request().postDataJSON();
      calls.push(payload);
      created = { ...payload._workspace, id: payload._workspace_id, created_at: "2026-12-08T12:00:00Z",
        data_source: "client_data", status: "active", client_work_active: true };
      await route.fulfill({ json: { id: payload._workspace_id, name: brand, crm: "created" } });
    });
    await page.route(origin + "/rest/v1/rpc/create_invite", async (route) => {
      invites.push(route.request().postDataJSON());
      await route.fulfill({ json: [{ invite_id: "synthetic-wedding-invite", raw_token: token }] });
    });
    await page.route(origin + "/functions/v1/transactional-email", async (route) => {
      messages.push(route.request().postDataJSON());
      await route.fulfill({ json: { configured: false, sent: 0 } });
    });
    await page.route(origin + "/rest/v1/workspaces**", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (created && route.request().method() === "GET" && params.get("select")?.includes("wedding_display_name")) {
        await route.fulfill({ json: [created] });
      } else await route.fallback();
    });
    const path = "/clients";
    const action = recordWorkflow("overnight-client-intake-invite-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    await page.getByRole("button", { name: "New client", exact: true }).click();
    const form = page.getByRole("dialog", { name: "Onboard a new client", exact: true });
    const send = form.getByRole("button", { name: "Create & send invite", exact: true });
    await expect(send).toBeDisabled();
    await form.getByLabel("Client / brand name", { exact: true }).fill(brand);
    await form.getByLabel("Contact first name", { exact: true }).fill("Sample");
    await form.getByLabel("Contact last name", { exact: true }).fill("Partner");
    await form.getByLabel("Phone", { exact: true }).fill("+12025550139");
    const slug = form.getByLabel("URL slug (optional)", { exact: true });
    await action(slug, "Set an explicit slug to normalize on save", () => slug.fill("Synthetic-Wedding_Workspace"), () => expect(slug).toHaveValue("Synthetic-Wedding_Workspace"));
    const tier = form.getByRole("combobox", { name: "Access tier", exact: true });
    const display = form.getByLabel("Couple / client display name", { exact: true });
    await action(tier, "Reveal the wedding tier details for the new fixture", () => tier.selectOption("wedding_client"), () => expect(display).toBeVisible());
    await display.fill("Synthetic Partners");
    const theme = form.getByRole("combobox", { name: "Wedding theme", exact: true });
    await action(theme, "Choose the gold fixture palette", () => theme.selectOption("gold"), () => expect(theme).toHaveValue("gold"));
    await action(theme, "Choose the olive fixture palette", () => theme.selectOption("olive"), () => expect(theme).toHaveValue("olive"));
    await action(theme, "Set gold as the saved preference", () => theme.selectOption("gold"), () => expect(theme).toHaveValue("gold"));
    const expires = form.getByLabel("Access expires (optional)", { exact: true });
    await action(expires, "Set the synthetic workspace access expiry", () => expires.fill("2027-06-12"), () => expect(expires).toHaveValue("2027-06-12"));
    const contact = form.getByPlaceholder("owner@acmecoffee.com");
    await action(contact, "Prevent an invite to a malformed email", () => contact.fill("bad-email"), () => expect(send).toBeDisabled());
    await action(contact, "Accept the reserved synthetic contact email", () => contact.fill(email), () => expect(send).toBeEnabled());
    const details = form.locator("summary").filter({ hasText: "CRM details" });
    const services = form.getByLabel("Interested services", { exact: true });
    await action(details, "Reveal supplemental CRM intake fields", () => details.click(), () => expect(services).toBeVisible());
    await action(services, "Keep both synthetic services in the CRM intake", () => services.fill("Photography, Video"), () => expect(services).toHaveValue("Photography, Video"));
    const lead = form.getByLabel("Lead source", { exact: true });
    await action(lead, "Set the fictional lead source", () => lead.fill("Synthetic referral"), () => expect(lead).toHaveValue("Synthetic referral"));
    const value = form.getByLabel("Estimated value ($)", { exact: true });
    await action(value, "Enter the estimated value for the synthetic lead", () => value.fill("4321.50"), () => expect(value).toHaveValue("4321.50"));
    const priority = form.getByRole("combobox", { name: "Priority", exact: true });
    for (const option of ["low", "normal", "high", "urgent"]) {
      await action(priority, "Set the fixture lead priority to " + option, () => priority.selectOption(option), () => expect(priority).toHaveValue(option));
    }
    const admin = form.getByRole("switch", { name: "Invite as Client Admin", exact: true });
    await action(admin, "Invite with second-account access for the synthetic contact", () => admin.click(), () => expect(admin).not.toBeChecked());
    const result = page.getByRole("dialog", { name: "Invite ready", exact: true });
    await action(send, "Create the CRM record and return a private synthetic invitation", () => send.click(), async () => {
      const link = new URL("/accept-invite?token=" + token, baseURL).href;
      await expect(result.getByRole("textbox")).toHaveValue(link);
      await expect(result.getByText(email, { exact: true })).toBeVisible();
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ _match_id: null, _workspace: { name: brand, slug: "synthetic-wedding-workspace",
        access_tier: "wedding_client", wedding_display_name: "Synthetic Partners", wedding_theme: "gold", access_expires_at: "2027-06-12T00:00:00.000Z" },
        _contact: { first: "Sample", last: "Partner", email, phone: "+12025550139", services: ["Photography", "Video"],
          lead_source: "Synthetic referral", priority: "urgent", value_cents: 432150 } });
      expect(invites).toEqual([{ _email: email, _workspace_id: calls[0]._workspace_id, _workspace_role: "editor", _app_role: "client_viewer", _expires_days: 14 }]);
      expect(messages).toEqual([{ type: "invite", inviteId: "synthetic-wedding-invite", url: link }]);
    }, "create_client_with_crm");
    await result.getByRole("button", { name: "Done", exact: true }).click();
    await page.reload();
    await expect(page.getByRole("button", { name: "Open " + brand + " profile", exact: true })).toHaveCount(1);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " opens separate synthetic production, campaign and strategy Calendar items", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true, currentCalendar: true });
    const now = new Date();
    const month = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    const productionTitle = "Synthetic assigned production";
    const plannedTitle = "Synthetic planned campaign post";
    const strategyTitle = "Synthetic strategy release";
    const planned = { id: auditDraftId, workspace_id: workspaceId, title: plannedTitle, status: "draft",
      primary_caption: "Fixture campaign calendar caption", media_asset_ids: [], scheduled_at: null,
      created_at: month + "-02T15:30:00Z", updated_at: month + "-02T15:30:00Z",
      metadata: { source: "campaign_manager", platform: "instagram", plannedDate: month + "-08", plannedTime: "13:15" } };
    await page.route(origin + "/rest/v1/production_projects**", async (route) => {
      const request = route.request();
      if (new URL(request.url()).searchParams.get("select") !== "id,title,scheduled_at,location,status") return route.fallback();
      expect(request.method()).toBe("GET");
      expect(new URL(request.url()).searchParams.get("workspace_id")).toBe("eq." + workspaceId);
      await route.fulfill({ json: [{
        id: "synthetic-assigned-production", title: productionTitle, scheduled_at: month + "-08T21:30:00Z",
        location: "Fictional studio B", status: "crew_assigned",
      }] });
    });
    await page.route(origin + "/rest/v1/content_items**", async (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      if (query.get("id") === "eq." + auditDraftId) return route.fulfill({ json: planned });
      if (query.get("workspace_id") === "eq." + workspaceId && request.method() === "GET") return route.fulfill({ json: [planned] });
      return route.fallback();
    });
    const strategyReads: string[] = [];
    await page.route(origin + "/rest/v1/social_strategy_items**", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      expect(route.request().method()).toBe("GET");
      expect(params.get("workspace_id")).toBe("eq." + workspaceId);
      strategyReads.push(params.get("start_date") ?? "");
      await route.fulfill({ json: [{ id: "synthetic-calendar-strategy", workspace_id: workspaceId, title: strategyTitle,
        details: "Synthetic strategy outline", status: "planned", item_kind: "launch", priority: "normal",
        start_date: month + "-08", end_date: null, platforms: ["instagram"], created_at: month + "-03T15:30:00Z" }] });
    });
    const path = "/calendar";
    const action = recordWorkflow("overnight-calendar-events-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const production = page.getByRole("button", { name: new RegExp(productionTitle) }).filter({ visible: true });
    const detail = page.getByRole("dialog", { name: "Assigned production details", exact: true });
    await action(production, "Open assigned production without opening a social post", () => production.click(), async () => {
      await expect(detail.getByRole("heading", { name: productionTitle, exact: true })).toBeVisible();
      await expect(detail.getByText("Location: Fictional studio B", { exact: true })).toBeVisible();
      await expect(detail.getByText("Status: crew assigned", { exact: true })).toBeVisible();
      await expect(detail.getByText("Timezone: America/New_York", { exact: true })).toBeVisible();
    });
    const close = detail.getByRole("button", { name: "Close", exact: true });
    await action(close, "Close production details and remain in Calendar", () => close.click(), () => expect(detail).toHaveCount(0));
    await production.click();
    const closeIcon = detail.getByRole("button", { name: "Close details", exact: true });
    await action(closeIcon, "Dismiss the same production details with the close button", () => closeIcon.click(), () => expect(detail).toHaveCount(0));
    const strategy = page.getByRole("button", { name: new RegExp(strategyTitle) }).filter({ visible: true });
    await action(strategy, "Open the monthly strategy board for the clicked Calendar idea", () => strategy.click(), async () => {
      await expect(page.getByRole("heading", { name: "Ideas & strategy", exact: true })).toBeVisible();
      await expect(page.getByRole("article").getByText(strategyTitle, { exact: true })).toBeVisible();
      expect(strategyReads).toContainEqual(expect.stringContaining("lte." + month));
    });
    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    const draft = page.getByRole("link", { name: new RegExp(plannedTitle) }).filter({ visible: true });
    await action(draft, "Open the planned draft without scheduling it", () => draft.click(), async () => {
      await expect(page).toHaveURL((url) => url.pathname === "/create" && url.searchParams.get("id") === auditDraftId);
      await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(planned.primary_caption);
    });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " exits the synthetic Drive picker and keeps only valid imported media", async ({ page, baseURL }, info) => {
    test.setTimeout(70_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    await page.addInitScript(() => {
      type PickerResult = { action: string; docs?: Array<Record<string, unknown>> };
      let callback: ((message: PickerResult) => void) | undefined;
      function view() {
        const chain = {
          setIncludeFolders: () => chain, setSelectFolderEnabled: () => chain, setEnableDrives: () => chain,
          setMode: () => chain, setMimeTypes: () => chain, setOwnedByMe: () => chain,
        };
        return chain;
      }
      function builder() {
        const chain = {
          enableFeature: () => chain, setDeveloperKey: () => chain, setAppId: () => chain, setOAuthToken: () => chain,
          setOrigin: () => chain, addView: () => chain,
          setCallback: (next: typeof callback) => { callback = next; return chain; },
          build: () => ({ setVisible: (visible: boolean) => {
            document.documentElement.dataset.auditGooglePicker = String(visible);
          } }),
        };
        return chain;
      }
      Object.defineProperty(window, "google", { configurable: true, value: { picker: {
        DocsView: view, PickerBuilder: builder, ViewId: { DOCS: "docs" }, DocsViewMode: { GRID: "grid" },
        Feature: { MULTISELECT_ENABLED: "multi", SUPPORT_DRIVES: "shared" },
      } } });
      Object.defineProperty(window, "waveosPickerAudit", { configurable: true, value: (message: PickerResult) => callback?.(message) });
    });
    const requests: Record<string, unknown>[] = [];
    const assetId = "00000000-0000-4000-8000-000000000051";
    const assetName = "Synthetic imported photograph";
    await page.route(new URL("/api/external-media/google_drive", baseURL).href, async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({ workspaceId, action: "status" });
      await route.fulfill({ json: { configured: true, connected: true, reconnectRequired: false,
        accessMode: "selected_files", account: null } });
    });
    const provider = new URL("/api/external-media/google_drive/files", baseURL).href;
    await page.route(provider, async (route) => {
      const data = route.request().postDataJSON();
      requests.push(data);
      expect(data.workspaceId).toBe(workspaceId);
      if (requests.length === 1) return route.fulfill({ status: 409, json: { error: "google_drive_reconnect_required" } });
      if (data.action === "picker_token") return route.fulfill({ json: { accessToken: "fixture-auth-token",
        appId: "fixture-app", clientId: "fixture-client", apiKey: "fixture-api-key" } });
      expect(data.action).toBe("import");
      return route.fulfill({ json: { imported: [{ id: assetId, name: assetName }] } });
    });
    await page.route(origin + "/rest/v1/media_assets**", (route) => route.fulfill({ json: [{
      id: assetId, workspace_id: workspaceId, name: assetName, mime_type: "image/png", source_provider: "waveos",
      source_web_url: "/waveos-icon-192.png", size_bytes: 100, archived_at: null,
    }] }));
    const path = "/create";
    const action = recordWorkflow("overnight-drive-picker-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const add = page.getByRole("button", { name: "Add media", exact: true });
    await add.click();
    const picker = page.getByRole("dialog", { name: "Pick from library", exact: true });
    const drive = picker.getByRole("button", { name: "Google Drive", exact: true });
    await drive.click();
    const open = picker.getByRole("button", { name: "Browse Google Drive", exact: true });
    const retry = picker.getByRole("button", { name: "Try Google Drive again", exact: true });
    const exit = page.getByRole("button", { name: "Exit Google Drive", exact: true });
    await expect(open).toBeVisible({ timeout: 12_000 });
    await action(open, "Surface only the mocked provider status and offer retry", () => open.click(), async () => {
      await expect(picker.getByRole("alert")).toHaveText("Reconnect Google Drive, then try again.");
      await expect(retry).toBeVisible();
    }, "google_drive picker_token");
    await action(retry, "Open the simulated picker after a safe retry", () => retry.click(), async () => {
      await expect(exit).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-audit-google-picker", "true");
    }, "google_drive picker_token");
    await action(exit, "Close the picker without importing or saving anything", () => exit.click(), async () => {
      await expect(exit).toHaveCount(0);
      await expect(picker.getByRole("status")).toHaveText("Google Drive closed. No files were added.");
      expect(requests.every((request) => request.action === "picker_token")).toBe(true);
    });
    await open.click();
    await expect(exit).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(exit).toHaveCount(0);
    await open.click();
    await expect(exit).toBeVisible();
    const pickerResult = (docs: Array<Record<string, unknown>>) => page.evaluate((selected) => {
      (window as Window & { waveosPickerAudit: (payload: { action: string; docs: Array<Record<string, unknown>> }) => void })
        .waveosPickerAudit({ action: "picked", docs: selected });
    }, docs);
    await pickerResult([{ id: "fixture-checklist", name: "Unsupported.pdf", mimeType: "application/pdf" }]);
    await expect(picker.getByRole("alert")).toHaveText("Choose an image or video file to add to this post.");
    expect(requests.every((request) => request.action === "picker_token")).toBe(true);
    await retry.click();
    await expect(exit).toBeVisible();
    await pickerResult([{ id: "fixture-google-photo", name: assetName, mimeType: "image/png", sizeBytes: 100 }]);
    await expect(picker.getByRole("status")).toContainText("Confirm your selection to attach");
    expect(requests.filter((request) => request.action === "import")).toEqual([expect.objectContaining({ workspaceId, files: [
      expect.objectContaining({ id: "fixture-google-photo", name: assetName, mimeType: "image/png", sizeBytes: 100 }),
    ] })]);
    const use = picker.getByRole("button", { name: "Use 1 item", exact: true });
    await action(use, "Attach only the chosen synthetic photo to the draft", () => use.click(), async () => {
      await expect(picker).toHaveCount(0);
      await expect(page.getByRole("img", { name: assetName, exact: true })).toBeVisible();
    });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " scopes stored post history and confirms a synthetic lead only once", async ({ page, baseURL }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const baseObservation: SocialMetricObservation = {
      workspaceId, provider: "zernio", platform: "instagram", providerAccountId: "synthetic-history-ig",
      providerPostId: "synthetic-history-reel", contentType: "reel", metricKey: "reach", value: 4321,
      availability: "available", granularity: "lifetime", windowStart: "2026-09-20", windowEnd: "2026-12-08",
      capturedAt: "2026-12-08T13:00:00Z", sourceReference: "Synthetic provider history", calculationVersion: "fixture",
    };
    const observations: SocialMetricObservation[] = [baseObservation, {
      ...baseObservation, platform: "facebook", providerAccountId: "synthetic-history-fb", providerPostId: "synthetic-history-photo",
      contentType: "post", value: 1234, windowStart: "2026-12-07",
    }];
    const calls: Record<string, unknown>[] = [];
    const leadRequests: Record<string, unknown>[] = [];
    const leadName = "Fictional Analytics Lead";
    const leadEmail = "analytics-lead@example.invalid";
    let confirmed = false;
    await isolate(page, baseURL!, async (route) => {
      const handler = Buffer.from(new URL(route.request().url()).pathname.slice("/_serverFn/".length), "base64url").toString("utf8");
      if (handler.includes("getSocialPerformance_createServerFn_handler")) {
        const { data } = fromJSON(route.request().postDataJSON());
        expect(data).toMatchObject({ workspaceId, includePrevious: true, campaignPlanId: null });
        calls.push(data);
        const current = buildSocialPerformance({ observations, days: data.days, endDate: "2026-12-08",
          filters: data, backfillRuns: [], leads: confirmed ? [{
            workspaceId, dedupeKey: "fixture-analytics-lead", source: "manual", confirmedAt: "2026-12-08T14:00:00Z",
          }] : [] });
        await route.fulfill({ json: { result: { current, storageReady: true } } });
        return true;
      }
      if (handler.includes("listSocialLeads_createServerFn_handler")) {
        expect(fromJSON(route.request().postDataJSON()).data).toEqual({ workspaceId });
        await route.fulfill({ json: { result: { storageReady: true, leads: confirmed ? [{
          id: "synthetic-lead", source: "manual", platform: null, metadata: { name: leadName }, confirmed_at: "2026-12-08T14:00:00Z",
        }] : [] } } });
        return true;
      }
      if (!handler.includes("confirmSocialLead_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      leadRequests.push(data);
      const duplicate = confirmed;
      confirmed = true;
      await route.fulfill({ json: { result: { created: !duplicate, duplicate } } });
      return true;
    });
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.route(origin + "/rest/v1/social_connections**", (route) => route.fulfill({ json: [
      { id: "fixture-ig", provider: "zernio", workspace_id: workspaceId, platform: "instagram",
        display_name: "Fictional Instagram", provider_account_id: "synthetic-history-ig", status: "connected" },
      { id: "fixture-fb", provider: "zernio", workspace_id: workspaceId, platform: "facebook",
        display_name: "Fictional Facebook", provider_account_id: "synthetic-history-fb", status: "connected" },
    ] }));
    const action = recordWorkflow("overnight-analytics-range-" + device + "-" + info.project.name, "owner", device, "/analytics");
    await page.goto("/analytics");
    const expand = page.getByRole("button", { name: "View full analytics", exact: true });
    await expand.click();
    const panel = page.locator("#full-social-analytics");
    const range = panel.getByRole("group", { name: "Time range" });
    const copies = (count: number) => panel.getByText(new RegExp("Synthetic provider history.*" + count + " post copies"));
    const noData = panel.getByText("No stored post history for this period yet.", { exact: true });
    await expect(copies(1)).toBeVisible({ timeout: 12_000 });
    for (const [name, days, count] of [["Day", 1, 0], ["Week", 7, 1], ["3 months", 90, 2],
      ["6 months", 180, 2], ["12 months", 365, 2], ["Month", 30, 1], ["3 months", 90, 2]] as const) {
      const button = range.getByRole("button", { name, exact: true });
      await action(button, "Show the expected stored copies in the " + name + " window", () => button.click(), async () => {
        await expect(button).toHaveAttribute("aria-pressed", "true");
        await expect(count ? copies(count) : noData).toBeVisible();
        expect(calls).toContainEqual(expect.objectContaining({ days, platform: null, accountId: null, contentType: null }));
      }, "getSocialPerformance");
    }
    const filter = async (label: string, option: string, expected: Record<string, unknown>, count: number) => {
      const trigger = panel.getByRole("combobox", { name: new RegExp("^" + label + "(?: |$)") });
      const choice = page.getByRole("option", { name: option, exact: true });
      await action(trigger, "Open stored history filter " + label, () => trigger.click(), () => expect(choice).toBeVisible());
      await action(choice, "Apply " + option + " to stored post history", () => choice.click(), async () => {
        await expect(trigger).toContainText(option);
        await expect(count ? copies(count) : noData).toBeVisible();
        expect(calls).toContainEqual(expect.objectContaining({ days: 90, ...expected }));
      }, "getSocialPerformance");
    };
    await filter("Connected account", "Instagram · Fictional Instagram", { accountId: "synthetic-history-ig", platform: "instagram" }, 1);
    await filter("Content type", "Posts", { accountId: "synthetic-history-ig", contentType: "post" }, 0);
    await filter("Content type", "Reels", { accountId: "synthetic-history-ig", contentType: "reel" }, 1);
    await filter("Platform", "Facebook", { platform: "facebook", accountId: null, contentType: "reel" }, 0);
    await filter("Content type", "All content", { platform: "facebook", contentType: null }, 1);
    await filter("Platform", "All platforms", { platform: null, accountId: null, contentType: null }, 2);
    const health = panel.locator("summary").filter({ hasText: "History & sync health" });
    await action(health, "Open the sync health disclosure for this workspace", () => health.click(), () =>
      expect(panel.getByText("No history has been loaded yet.", { exact: true })).toBeVisible());
    const leads = panel.locator("summary").filter({ hasText: "Confirmed leads" });
    const name = panel.getByRole("textbox", { name: "Lead name", exact: true });
    const email = panel.getByRole("textbox", { name: "Lead email", exact: true });
    const phone = panel.getByRole("textbox", { name: "Lead phone", exact: true });
    const submit = panel.getByRole("button", { name: "Confirm lead", exact: true });
    await action(leads, "Show where authorized managers can add one confirmed lead", () => leads.click(), () => expect(submit).toBeDisabled());
    await action(name, "Retain the fictional name", () => name.fill(leadName), () => expect(name).toHaveValue(leadName));
    await action(email, "Retain the fictional email and enable confirmation", () => email.fill(leadEmail), () => expect(submit).toBeEnabled());
    await action(phone, "Retain the fictional phone", () => phone.fill("212-555-0108"), () => expect(phone).toHaveValue("212-555-0108"));
    await action(submit, "Reconcile one confirmed lead into the period and clear the form", () => submit.click(), async () => {
      await expect(leads).toContainText("1 in this period");
      await expect(panel.getByText(leadName, { exact: true })).toHaveCount(1);
      await expect(submit).toBeDisabled();
      expect(leadRequests[0]).toEqual({ workspaceId, name: leadName, email: leadEmail, phone: "212-555-0108" });
    }, "confirmSocialLead");
    await email.fill(leadEmail);
    await action(submit, "Count a repeated synthetic lead exactly once", () => submit.click(), async () => {
      await expect(page.getByText("This person was already confirmed — counted once.")).toBeVisible();
      await expect(leads).toContainText("1 in this period");
      expect(leadRequests).toHaveLength(2);
    }, "confirmSocialLead");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Inactive subscriber " + device + " redeems a synthetic access code without Stripe", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const validCode = "WAVE-FIXTURE-ONLY";
    let granted = false;
    const attempts: Record<string, unknown>[] = [];
    const paymentCalls: string[] = [];
    await isolate(page, baseURL!, async (route) => {
      const handler = Buffer.from(new URL(route.request().url()).pathname.slice("/_serverFn/".length), "base64url").toString("utf8");
      if (/createSocialSubscriptionCheckout|createSocialBillingPortal/.test(handler)) paymentCalls.push(handler);
      if (handler.includes("getSocialSubscription_createServerFn_handler")) {
        await route.fulfill({ json: { result: {
          subscription: granted ? { plan: "full", status: "active", account_limit: 6, stripe_customer_id: null,
            entitlement_source: "complimentary_code", internal_test_access: false, complimentary_access_ends_at: "2028-12-31T12:00:00Z" } : null,
          plans: { full: { name: "Current" } }, connectedAccounts: 0, invoices: [],
          complimentaryGrant: granted ? { granted_at: "2026-12-08T14:00:00Z", access_ends_at: "2028-12-31T12:00:00Z" } : null,
        } } });
        return true;
      }
      if (!handler.includes("redeemComplimentaryAccessCode_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      attempts.push(data);
      expect(data.workspaceId).toBe(workspaceId);
      if (data.code !== validCode) {
        await route.fulfill({ status: 422, body: "Synthetic code unavailable" });
        return true;
      }
      granted = true;
      await route.fulfill({ json: { result: { plan: "full" } } });
      return true;
    });
    await useFixture(page, "inactive", { controlAuditRecords: true });
    const path = "/settings";
    const action = recordWorkflow("overnight-complimentary-redemption-" + device + "-" + info.project.name, "inactive", device, path);
    await page.goto(path);
    const billing = page.locator("section").filter({ has: page.getByRole("heading", { name: "Plan and billing", exact: true }) });
    const code = billing.getByRole("textbox", { name: "Complimentary access code", exact: true });
    const apply = billing.getByRole("button", { name: "Apply code", exact: true });
    const grant = billing.getByText("Complimentary WaveOS access", { exact: true });
    await expect(apply).toBeDisabled();
    await code.fill("    ");
    await expect(apply).toBeDisabled();
    await action(code, "Normalize the fictional access code locally", () => code.fill("wave-invalid"), () => expect(code).toHaveValue("WAVE-INVALID"));
    await action(apply, "Preserve the form after an isolated rejection", () => apply.click(), async () => {
      await expect.poll(() => attempts.length).toBe(1);
      await expect(apply).toBeEnabled();
      await expect(code).toHaveValue("WAVE-INVALID");
      await expect(grant).toHaveCount(0);
    }, "redeemComplimentaryAccessCode");
    await code.fill(validCode);
    await action(apply, "Apply the isolated access grant with no checkout", () => apply.click(), async () => {
      await expect(grant).toBeVisible();
      await expect(billing.getByText(/No Stripe subscription, payment method, or trial is attached/)).toBeVisible();
      await expect(code).toHaveCount(0);
      expect(paymentCalls).toHaveLength(0);
      expect(attempts).toEqual([{ workspaceId, code: "WAVE-INVALID" }, { workspaceId, code: validCode }]);
    }, "redeemComplimentaryAccessCode");
    await page.reload();
    await expect(grant).toBeVisible();
    await expect(apply).toHaveCount(0);
    expect(paymentCalls).toHaveLength(0);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " replaces one Creative Studio image and resumes the same canvas", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1440, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const designId = "fixture-media-slots";
    const title = "Synthetic layers for replacement";
    const image = { type: "image", sourceType: "media", assetId: null, templateUrl: "/src/assets/templates/filmmaker.jpg",
      width: 720, height: 600, x: .5, y: .5, opacity: 1, rotation: 0 };
    const background = { ...image, id: "fixture-slot-one", name: "Audit Background", mediaRole: "background" };
    const detail = { ...image, id: "fixture-slot-two", name: "Audit Accent Photo", mediaRole: "secondary", x: .26, y: .24 };
    let design = { id: designId, workspace_id: workspaceId, name: title, format: "square",
      document: { version: 1, format: "square", background: "#111111", elements: [background, detail] },
      updated_at: "2026-12-08T12:00:00Z" };
    let saves = 0;
    const designs = "/rest/v1/creative_designs";
    await page.route(origin + designs + "**", async (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: [design] });
      expect(request.method()).toBe("PATCH");
      const filters = new URL(request.url()).searchParams;
      expect(filters.get("workspace_id")).toBe("eq." + workspaceId);
      expect(filters.get("id")).toBe("eq." + designId);
      design = { ...design, ...request.postDataJSON() };
      saves += 1;
      return route.fulfill({ json: { id: designId } });
    });
    const path = "/creative-studio";
    const action = recordWorkflow("overnight-studio-media-slots-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Creative Studio", exact: true }).filter({ visible: true })).toBeVisible();
    const button = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
    const open = async () => {
      if (device === "phone") await button("Graphic Design").click();
      await page.getByRole("button", { name: new RegExp(title + " Square") }).filter({ visible: true }).click();
      await expect(page.locator(`canvas[aria-label="${title} design preview"]`)).toBeVisible();
    };
    await open();
    const media = button("Media");
    const replaceBackground = button("Replace Background");
    const replaceDetail = button("Replace Audit Accent Photo");
    const replacementHeading = page.getByRole("heading", { name: "Replace image", exact: true }).filter({ visible: true });
    if (device === "phone") {
      await action(media, "Open the media tools for a design with two editable slots", () => media.click(), () => expect(replaceBackground).toBeVisible());
    }
    await action(replaceBackground, "Select the background slot without changing the document", () => replaceBackground.click(), () =>
      expect(replacementHeading).toBeVisible());
    const cancel = button("Cancel replacement");
    await action(cancel, "Cancel slot replacement and keep both original layers", () => cancel.click(), async () => {
      await expect(replacementHeading).toHaveCount(0);
      expect(saves).toBe(0);
    });
    await action(replaceDetail, "Target the secondary image before choosing a replacement", () => replaceDetail.click(), () =>
      expect(replacementHeading).toBeVisible());
    const summary = page.locator("summary").filter({ hasText: "Sample photography" }).filter({ visible: true });
    const sample = button("Replace with sample photo 2");
    await action(summary, "Reveal sample photography only in the replacement flow", () => summary.click(), () => expect(sample).toBeVisible());
    const sampleUrl = await sample.locator("img").getAttribute("src");
    expect(sampleUrl).toBeTruthy();
    await action(sample, "Replace the selected secondary image and leave replacement mode", () => sample.click(), async () => {
      await expect(replacementHeading).toHaveCount(0);
      await expect(page.locator(`canvas[aria-label="${title} design preview"]`)).toBeVisible();
    });
    if (device === "phone") {
      await media.click();
      const edit = button("Edit Audit Accent Photo");
      await action(edit, "Open crop tools for the secondary image only", () => edit.click(), () =>
        expect(page.getByRole("dialog", { name: "Crop", exact: true })).toBeVisible());
      await page.getByRole("dialog", { name: "Crop", exact: true }).getByRole("button", { name: "Close", exact: true }).click();
      const exit = button("Leave focused editor");
      await action(exit, "Leave the focused editor without discarding the working design", () => exit.click(), () =>
        expect(button("Continue editing")).toBeVisible());
      const resume = button("Continue editing");
      await action(resume, "Resume work on the same canvas", () => resume.click(), () => expect(exit).toBeVisible());
      await button("Done").click();
    }
    const save = button(device === "phone" ? "Save editable design" : "Save design");
    await action(save, "Persist exactly one replacement while preserving the other layer", () => save.click(), async () => {
      await expect(page.getByText("Design saved.", { exact: true })).toBeVisible();
      expect(saves).toBe(1);
      expect(design.document.elements).toEqual([
        expect.objectContaining({ id: background.id, templateUrl: background.templateUrl, mediaRole: "background" }),
        expect.objectContaining({ id: detail.id, templateUrl: sampleUrl, mediaRole: "secondary", x: detail.x, y: detail.y }),
      ]);
    }, designs);
    await page.reload();
    await open();
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Ripple subscriber " + device + " follows Social Media into Create Post and compares scheduling plans", async ({ page, baseURL }, info) => {
    test.setTimeout(48_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    let accessChecked = false;
    const billingRequests: string[] = [];
    await isolate(page, baseURL!, async (route) => {
      const handler = Buffer.from(new URL(route.request().url()).pathname.slice("/_serverFn/".length), "base64url").toString("utf8");
      if (/Checkout|BillingPortal|publishImmediate/.test(handler)) billingRequests.push(handler);
      if (handler.includes("getContentReviewAccess_createServerFn_handler")) {
        accessChecked = true;
        await route.fulfill({ json: { result: { canManage: false } } });
        return true;
      }
      if (handler.includes("getSocialSubscription_createServerFn_handler")) {
        await route.fulfill({ json: { result: { subscription: { plan: "standard", status: "active", account_limit: 3,
          entitlement_source: "stripe", stripe_customer_id: "synthetic-ripple", internal_test_access: false },
          plans: { standard: { name: "Ripple" } }, connectedAccounts: 1, invoices: [] } } });
        return true;
      }
      return false;
    });
    await useFixture(page, "subscriber-ripple", { controlAuditRecords: true });
    await page.goto("/social");
    const socialAction = recordWorkflow("overnight-social-create-" + device + "-" + info.project.name, "subscriber-ripple", device, "/social");
    const newPost = page.getByRole("link", { name: device === "phone" ? "Create Post" : "New post", exact: true }).filter({ visible: true });
    const caption = page.getByRole("textbox", { name: "Caption", exact: true });
    await socialAction(newPost, "Open the exact enabled post editor for the Ripple tier", () => newPost.click(), async () => {
      await expect(page).toHaveURL(/\/create$/);
      await expect(caption).toBeEditable();
      await expect(page.locator("#post-publish-time")).toBeDisabled();
      await expect.poll(() => accessChecked).toBe(true);
      await expect(page.getByRole("region", { name: "Admin review", exact: true })).toHaveCount(0);
    }, "getContentReviewAccess");
    const editorAction = recordWorkflow("overnight-create-tier-" + device + "-" + info.project.name, "subscriber-ripple", device, "/create");
    const compare = page.getByRole("link", { name: "Compare WaveOS plans", exact: true }).filter({ visible: true });
    await editorAction(compare, "Open the actual plan and billing screen without starting a purchase", () => compare.click(), async () => {
      await expect(page).toHaveURL(/\/settings$/);
      await expect(page.getByRole("heading", { name: "Plan and billing", exact: true })).toBeVisible();
      expect(billingRequests).toHaveLength(0);
    });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " exports only the selected synthetic contract status", async ({ page, baseURL }, info) => {
    test.setTimeout(55_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.addInitScript(() => {
      const open = window.open.bind(window);
      window.open = (...args) => {
        const report = open(...args);
        if (report && !args[0]) report.print = () => {
          report.document.documentElement.dataset.auditPrinted = "true";
        };
        return report;
      };
    });
    const title = 'Synthetic renewal, "signed"';
    const excluded = "Synthetic pending agreement";
    const contractsUrl = "/rest/v1/client_contracts";
    const reads: string[] = [];
    await page.route(origin + contractsUrl + "**", async (route) => {
      expect(route.request().method()).toBe("GET");
      reads.push(new URL(route.request().url()).searchParams.get("workspace_id") || "");
      await route.fulfill({ json: [
        { id: "fixture-signed-export", title, status: "signed", workspace_id: workspaceId, provider: "other",
          created_at: "2026-12-02T13:00:00Z", signed_at: "2026-12-07T13:00:00Z", hosted_url: "https://example.invalid/signed-fixture" },
        { id: "fixture-pending-export", title: excluded, status: "sent", workspace_id: workspaceId, provider: "other",
          created_at: "2026-12-04T13:00:00Z", hosted_url: "https://example.invalid/pending-fixture" },
      ] });
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-contract-export-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("button", { name: /^contracts$/i }).click();
    const disclose = drawer.locator("summary").filter({ hasText: "Download contract records" });
    const initial = drawer.getByRole("button", { name: "Download CSV (2)", exact: true });
    await action(disclose, "Reveal local exports for the current workspace", () => disclose.click(), () => expect(initial).toBeEnabled());
    const filter = drawer.getByRole("combobox", { name: "Recorded status", exact: true });
    const csvButton = drawer.getByRole("button", { name: "Download CSV (1)", exact: true });
    await action(filter, "Select the signed contract only", () => filter.selectOption("signed"), () => expect(csvButton).toBeEnabled());
    await action(csvButton, "Download one quoted record and omit the other contract", async () => {
      const [download] = await Promise.all([page.waitForEvent("download"), csvButton.click()]);
      expect(download.suggestedFilename()).toBe("waveos-contract-records.csv");
      const csv = readFileSync((await download.path())!, "utf8");
      expect(csv).toContain('"Synthetic renewal, ""signed"""');
      expect(csv).not.toContain(excluded);
      expect(csv).not.toContain("https://example.invalid");
      await download.delete();
    }, () => expect(csvButton).toBeEnabled());
    const print = drawer.getByRole("button", { name: "Print / Save PDF", exact: true });
    await action(print, "Open the filtered report and request print in the synthetic popup", async () => {
      const [popup] = await Promise.all([page.waitForEvent("popup"), print.click()]);
      await expect(popup.locator("html")).toHaveAttribute("data-audit-printed", "true");
      await expect(popup.getByText(title, { exact: true })).toBeVisible();
      await expect(popup.getByText(excluded, { exact: true })).toHaveCount(0);
      await popup.close();
    }, () => expect(print).toBeEnabled());
    expect(reads).toEqual([expect.stringMatching("eq." + workspaceId)]);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Crew " + device + " retries assignment and moves the synthetic production through folders", async ({ page, baseURL }, info) => {
    test.setTimeout(70_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-crew", { controlAuditRecords: true });
    const accountId = "00000000-0000-4000-8000-000000000120";
    const productionId = "00000000-0000-4000-8000-000000000121";
    const title = "Fictional winter product shoot";
    const location = "Synthetic Studio A";
    const business = "Fixture North Studio";
    const projectsUrl = "/rest/v1/production_projects";
    let project: Record<string, unknown> | null = null;
    const assignments: Record<string, unknown>[] = [];
    const changes: Array<{ status: string; previous: string | null }> = [];
    await page.route(origin + "/rest/v1/crm_accounts**", async (route) => route.fulfill({ json: [{
      id: accountId, business_name: business, linked_workspace_id: workspaceId, industry: "Fixture product",
      crm_contacts: [{ first_name: "Fictional", last_name: "Producer", email: "producer@example.invalid", is_primary: true }],
    }] }));
    await page.route(origin + "/rest/v1/rpc/assign_production_project", async (route) => {
      const assignment = route.request().postDataJSON();
      assignments.push(assignment);
      if (assignments.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic assignment unavailable" } });
      project = {
        id: productionId, title: assignment._title, status: "assigned", crm_account_id: assignment._crm_account_id,
        workspace_id: workspaceId, scheduled_at: assignment._scheduled_at, location: assignment._location,
        assigned_to: assignment._assigned_to, client_snapshot: assignment._client_snapshot, client_synced_at: "2026-12-08T10:00:00Z",
      };
      return route.fulfill({ json: productionId });
    });
    await page.route(origin + projectsUrl + "**", async (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: project ? [project] : [] });
      expect(request.method()).toBe("PATCH");
      const query = new URL(request.url()).searchParams;
      expect(query.get("id")).toBe("eq." + productionId);
      const update = request.postDataJSON();
      const previous = query.get("status");
      expect(previous).toBe("eq." + project?.status);
      changes.push({ status: update.status, previous });
      if (changes.length === 1) return route.fulfill({ json: [] });
      project = { ...project, ...update };
      return route.fulfill({ json: [{ id: productionId }] });
    });
    const path = "/videographer";
    const action = recordWorkflow("overnight-production-assignment-" + device + "-" + info.project.name, "staff-crew", device, path);
    await page.goto(path);
    const panel = page.locator("section").filter({ has: page.getByRole("heading", { name: "Production pipeline", exact: true }) });
    const assign = panel.getByRole("button", { name: "Assign", exact: true });
    const open = panel.getByRole("button", { name: "Assign production", exact: true });
    await action(open, "Expose production assignment without writing any data", () => open.click(), () => expect(assign).toBeDisabled());
    const titleField = panel.getByPlaceholder("Darcie listing video");
    const date = panel.getByLabel("Shoot date", { exact: true });
    const address = panel.getByPlaceholder("Shoot address or meeting point");
    const client = panel.getByRole("combobox", { name: "Client", exact: true });
    await action(titleField, "Keep the fictional assignment title without enabling an incomplete form", () => titleField.fill(title), () => expect(assign).toBeDisabled());
    await action(client, "Choose the linked fictional client", () => client.selectOption(accountId), () => expect(assign).toBeEnabled());
    await action(date, "Use the linked client's timezone for the proposed shoot", () => date.fill("2027-01-18T10:30"), () =>
      expect(panel.getByText("Client timezone: America/New_York", { exact: true })).toBeVisible());
    await action(address, "Keep the isolated shoot location in the form", () => address.fill(location), () => expect(address).toHaveValue(location));
    await action(assign, "Preserve the same client and title after the first assignment fails", () => assign.click(), async () => {
      await expect(page.getByText("Synthetic assignment unavailable", { exact: true })).toBeVisible();
      await expect(titleField).toHaveValue(title);
      await expect(client).toHaveValue(accountId);
    }, "assign_production_project");
    await action(assign, "Assign the one synthetic row with a timezone-adjusted schedule and CRM snapshot", () => assign.click(), async () => {
      await expect(assign).toHaveCount(0);
      expect(assignments).toHaveLength(2);
      expect(assignments[1]).toEqual(assignments[0]);
      expect(assignments[1]).toMatchObject({ _title: title, _crm_account_id: accountId, _scheduled_at: "2027-01-18T15:30:00.000Z",
        _location: location, _assigned_to: expect.any(String), _client_snapshot: { businessName: business, workspaceId,
          primaryContact: { name: "Fictional Producer", email: "producer@example.invalid" } } });
    }, "assign_production_project");
    const folders = panel.getByRole("navigation", { name: "Project folders", exact: true });
    const upcoming = folders.getByRole("button", { name: /upcoming/i });
    const current = folders.getByRole("button", { name: /current/i });
    const past = folders.getByRole("button", { name: /past/i });
    const row = panel.getByRole("article").filter({ hasText: title });
    await action(upcoming, "Find the assigned production in Upcoming", () => upcoming.click(), async () => {
      await expect(upcoming).toHaveAttribute("aria-pressed", "true");
      await expect(row).toHaveCount(1);
    });
    const search = panel.getByRole("textbox", { name: "Search projects", exact: true });
    await action(search, "Filter by an unrelated phrase and keep the selected folder", () => search.fill("fixture-no-result"), async () => {
      await expect(row).toHaveCount(0);
      await expect(upcoming).toHaveAttribute("aria-pressed", "true");
    });
    await search.clear();
    const status = row.getByRole("combobox", { name: "Status for " + title, exact: true });
    await action(status, "Keep the previous assigned status when the stored row changed", () => status.selectOption("pre_production"), async () => {
      await expect(page.getByText("This project's status or your access changed. Reload before trying again.", { exact: true })).toBeVisible();
      await expect(status).toHaveValue("assigned");
    }, projectsUrl);
    const organize = row.locator("summary").filter({ hasText: "Project organization" });
    const move = row.getByRole("button", { name: "Current", exact: true });
    const finish = row.getByRole("button", { name: "Past", exact: true });
    await action(organize, "Reveal available project folder moves", () => organize.click(), () => expect(move).toBeVisible());
    page.once("dialog", (dialog) => dialog.dismiss());
    await action(move, "Cancel a move and leave the production in Upcoming", () => move.click(), async () => {
      await expect(upcoming).toHaveAttribute("aria-pressed", "true");
      expect(changes).toHaveLength(1);
    });
    page.once("dialog", (dialog) => dialog.accept());
    await action(move, "Move to Current and persist the shooting status", () => move.click(), async () => {
      await expect(current).toHaveAttribute("aria-pressed", "true");
      await expect(status).toHaveValue("shooting");
    }, projectsUrl);
    if (!await finish.isVisible()) await organize.click();
    page.once("dialog", (dialog) => dialog.accept());
    await action(finish, "Move to Past only after marking the same production complete", () => finish.click(), async () => {
      await expect(past).toHaveAttribute("aria-pressed", "true");
      await expect(status).toHaveValue("complete");
      expect(changes).toEqual([{ previous: "eq.assigned", status: "pre_production" },
        { previous: "eq.assigned", status: "shooting" }, { previous: "eq.shooting", status: "complete" }]);
    }, projectsUrl);
    await page.reload();
    await past.click();
    await expect(row).toHaveCount(1);
    await expect(status).toHaveValue("complete");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Wedding client " + device + " follows meeting details and safely checks the email fallbacks", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "client-wedding", { controlAuditRecords: true });
    await page.addInitScript(() => document.addEventListener("click", (event) => {
      const link = (event.target as Element | null)?.closest("a");
      if (link?.protocol === "mailto:") {
        document.documentElement.dataset.auditMailLink = link.getAttribute("href") ?? "";
        event.preventDefault();
      }
    }, true));
    const meetingUrl = "https://example.invalid/synthetic-planning-meeting";
    let hasMeeting = true;
    await page.context().route(meetingUrl, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Synthetic meeting detail</h1>" }));
    await page.route(origin + "/rest/v1/workspaces**", async (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      if (!query.get("select")?.includes("wedding_scheduling_url")) return route.fallback();
      expect(request.method()).toBe("GET");
      expect(query.get("id")).toBe("eq." + workspaceId);
      await route.fulfill({ json: { name: "Fixture wedding", account_status: "active",
        wedding_display_name: "Fictional Avery and Reese", wedding_stage: "invitation_accepted",
        wedding_meeting_at: hasMeeting ? "2027-01-18T15:30:00Z" : null,
        wedding_scheduling_url: hasMeeting ? meetingUrl : "http://example.invalid/insecure-scheduler",
      } });
    });
    const path = "/home";
    const action = recordWorkflow("overnight-wedding-cta-" + device + "-" + info.project.name, "client-wedding", device, path);
    await page.goto(path);
    await expect(page.getByText(/Fictional Avery and Reese/).first()).toBeVisible({ timeout: 12_000 });
    const meeting = page.getByRole("link", { name: "View meeting details", exact: true });
    await action(meeting, "Open the configured fictional meeting link in a new tab", async () => {
      const [popup] = await Promise.all([page.waitForEvent("popup"), meeting.click()]);
      await expect(popup).toHaveURL(meetingUrl);
      await expect(popup.getByRole("heading", { name: "Synthetic meeting detail", exact: true })).toBeVisible();
      await popup.close();
    }, () => expect(page).toHaveURL(/\/home$/));
    const contact = page.getByRole("link", { name: "Email us", exact: true });
    const href = await contact.getAttribute("href");
    expect(href).toMatch(/^mailto:[^\s?]+$/);
    const mailCapture = page.locator("html");
    await action(contact, "Verify the contact mail link without opening or sending email", () => contact.click(), () =>
      expect(mailCapture).toHaveAttribute("data-audit-mail-link", href!));
    hasMeeting = false;
    await page.reload();
    const schedule = page.getByRole("link", { name: "Schedule your meeting", exact: true });
    await action(schedule, "Use the intended subject and email fallback instead of an insecure schedule URL", () => schedule.click(), async () => {
      await expect(schedule).toHaveAttribute("href", href + "?subject=Creative%20Strategy%20Meeting");
      await expect(mailCapture).toHaveAttribute("data-audit-mail-link", href + "?subject=Creative%20Strategy%20Meeting");
      await expect(page).toHaveURL(/\/home$/);
    });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Sales " + device + " CRM lead creation keeps the synthetic business and contact atomic across retries", async ({ page, baseURL }, info) => {
    test.setTimeout(55_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales", { controlAuditRecords: true });
    const name = "Fictional Atomic CRM Lead";
    const email = "atomic-lead@example.invalid";
    const resource = "/rest/v1/rpc/create_crm_lead_with_contact";
    const creates: Record<string, unknown>[] = [];
    const directWrites: string[] = [];
    let saved: Record<string, unknown> | null = null;
    let confirmCount = 0;
    page.on("dialog", async (dialog) => {
      confirmCount += 1;
      await dialog.dismiss();
    });
    await page.route(origin + "/rest/v1/rpc/crm_find_duplicates", async (route) => route.fulfill({ json: saved ? [
      { account_id: saved.id, business_name: name }, { account_id: "fixture-other", business_name: "Other possible match" },
    ] : [] }));
    await page.route(origin + "/rest/v1/crm_accounts**", async (route) => {
      if (route.request().method() === "POST") {
        directWrites.push("account");
        return route.abort("blockedbyclient");
      }
      return route.fulfill({ json: saved ? [saved] : [] });
    });
    await page.route(origin + "/rest/v1/crm_contacts**", async (route) => {
      if (route.request().method() === "POST") {
        directWrites.push("contact");
        return route.abort("blockedbyclient");
      }
      return route.fallback();
    });
    await page.route(origin + resource, async (route) => {
      const data = route.request().postDataJSON();
      creates.push(data);
      if (creates.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic primary contact unavailable" } });
      if (creates.length === 2) {
        saved = { id: data._account_id, business_name: name, email, stage: "new_lead", priority: "normal",
          updated_at: "2026-12-08T10:00:00Z", created_at: "2026-12-08T10:00:00Z",
          crm_contacts: [{ id: "fictional-primary", first_name: data._first_name, is_primary: true, email }] };
        return route.fulfill({ status: 503, json: { message: "Synthetic reply lost after commit" } });
      }
      expect(data._account_id).toBe(saved?.id);
      return route.fulfill({ json: saved?.id });
    });
    await page.goto("/crm");
    await page.getByRole("button", { name: "Add lead", exact: true }).first().click();
    const form = page.locator("form").filter({ has: page.getByRole("heading", { name: "Add CRM lead" }) });
    await form.getByRole("textbox", { name: /^Business name/ }).fill(name);
    await form.getByRole("textbox", { name: /^Contact first name/ }).fill("Fictional");
    const emailField = form.getByLabel("Email", { exact: true });
    await emailField.fill(email);
    const submit = form.getByRole("button", { name: "Add lead", exact: true });
    const row = page.getByText(name, { exact: true }).filter({ visible: true });
    const action = recordWorkflow("overnight-crm-atomic-lead-" + device + "-" + info.project.name, "staff-sales", device, "/crm");
    await action(submit, "Keep the fields and leave no orphan business after the contact transaction fails", () => submit.click(), async () => {
      await expect(page.getByText("Synthetic primary contact unavailable", { exact: true })).toBeVisible();
      await expect(submit).toBeEnabled();
      await expect(emailField).toHaveValue(email);
      await expect(row).toHaveCount(0);
      expect(saved).toBeNull();
    }, resource);
    await action(submit, "Keep the same form when the synthetic successful reply is lost", () => submit.click(), async () => {
      await expect(page.getByText("Synthetic reply lost after commit", { exact: true })).toBeVisible();
      await expect(submit).toBeEnabled();
      expect(creates[1]).toEqual(creates[0]);
    }, resource);
    await action(submit, "Recover the same saved lead without writing another business or contact", () => submit.click(), async () => {
      await expect(form).toHaveCount(0);
      await expect(row).toHaveCount(1);
      expect(creates).toEqual(Array(3).fill(creates[0]));
      expect(directWrites).toHaveLength(0);
      expect(confirmCount).toBe(0);
      expect(saved).toMatchObject({ crm_contacts: [{ email, first_name: "Fictional", is_primary: true }] });
    }, resource);
    await page.reload();
    await expect(row).toHaveCount(1);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Crew " + device + " saves distinct project planning tools and links a published fixture board", async ({ page, baseURL }, info) => {
    test.setTimeout(95_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-crew", { controlAuditRecords: true });
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async (text: string) => { document.documentElement.dataset.auditBoardClipboard = text; },
    } }));
    const id = "00000000-0000-4000-8000-000000000149";
    const boardId = "00000000-0000-4000-8000-000000000150";
    const boardToken = "fixture-planning-board-link";
    const title = "Fictional planning workbook";
    const project = { id, title, status: "shooting", workspace_id: workspaceId,
      client_snapshot: { businessName: "Fixture Production Planning" }, client_synced_at: "2026-12-08T12:00:00Z" };
    const planning: Record<string, string | null> = { story: "Fictional opening thought", script: null, equipment: null,
      shot_list: null, organization: null, vision_board_id: null, updated_at: "2026-12-08T12:00:00.000Z" };
    const changes: Record<string, string | null>[] = [];
    let blockPlanning = true;
    let planningLoads = 0;
    const resource = "/rest/v1/production_projects";
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      if (request.method() === "GET") {
        if (!query.get("select")?.startsWith("story,script")) return route.fulfill({ json: [project] });
        expect(query.get("id")).toBe("eq." + id);
        planningLoads += 1;
        return blockPlanning ? route.fulfill({ status: 400, json: { message: "Synthetic planning read unavailable" } })
          : route.fulfill({ json: planning });
      }
      expect(request.method()).toBe("PATCH");
      expect(query.get("id")).toBe("eq." + id);
      expect(query.get("updated_at")).toBe("eq." + planning.updated_at);
      const change = request.postDataJSON();
      changes.push(change);
      Object.assign(planning, change, { updated_at: new Date(Date.UTC(2026, 11, 8, 12, 0, changes.length)).toISOString() });
      return route.fulfill({ json: [{ updated_at: planning.updated_at }] });
    });
    await page.route(origin + "/rest/v1/production_vision_boards**", (route) => route.fulfill({ json: [{
      id: boardId, project_name: "Synthetic published moodboard", status: "published", public_token: boardToken,
    }] }));
    const path = "/videographer";
    const action = recordWorkflow("overnight-production-planning-" + device + "-" + info.project.name, "staff-crew", device, path);
    await page.goto(path);
    const open = page.getByRole("button", { name: new RegExp(title + " Open project") });
    await open.click();
    const tools = page.getByRole("region", { name: "Project planning", exact: true });
    const button = (name: string) => tools.getByRole("button", { name, exact: true });
    const retry = button("Try again");
    const board = tools.getByRole("combobox", { name: "Project vision board", exact: true });
    await expect(retry).toBeVisible({ timeout: 15_000 });
    blockPlanning = false;
    await action(retry, "Recover the same project's planning tools after an isolated read failure", () => retry.click(), async () => {
      await expect(board).toBeEnabled();
      expect(planningLoads).toBeGreaterThan(1);
    }, resource);
    const selectedBoard = tools.getByRole("link", { name: "Open board", exact: true });
    const copyBoard = button("Copy freelance share link");
    await action(board, "Link the selected existing board from this project only", () => board.selectOption(boardId), async () => {
      await expect(selectedBoard).toHaveAttribute("href", "/vision-board/" + boardId);
      await expect(copyBoard).toBeEnabled();
      expect(changes[0]).toEqual({ vision_board_id: boardId });
    }, resource);
    await action(copyBoard, "Copy the exact existing published freelance link", () => copyBoard.click(), () =>
      expect(page.locator("html")).toHaveAttribute("data-audit-board-clipboard", new URL("/storyboard/" + boardToken, baseURL).href));
    const story = button("Story");
    const script = button("Script");
    const equipment = button("Equipment");
    const shots = button("Shot list");
    const crew = button("Organization map");
    const storyField = tools.getByRole("textbox", { name: "Story", exact: true });
    const scriptField = tools.getByRole("textbox", { name: "Script", exact: true });
    const save = button("Save");
    await action(story, "Open the current project story", () => story.click(), () => expect(storyField).toHaveValue("Fictional opening thought"));
    await storyField.fill("Fictional story revision");
    page.once("dialog", (dialog) => dialog.dismiss());
    await action(script, "Keep unsaved Story content when cancelling a tool change", () => script.click(), async () => {
      await expect(story).toHaveAttribute("aria-pressed", "true");
      await expect(storyField).toHaveValue("Fictional story revision");
      expect(changes).toHaveLength(1);
    });
    await action(save, "Save the story with the current revision only", () => save.click(), async () => {
      await expect(save).toBeDisabled();
      expect(changes.at(-1)).toEqual({ story: "Fictional story revision" });
    }, resource);
    await action(script, "Open a separate empty script area", () => script.click(), () => expect(scriptField).toHaveValue(""));
    await action(scriptField, "Keep the new script out of the story", () => scriptField.fill("Fictional script notes"), () =>
      expect(scriptField).toHaveValue("Fictional script notes"));
    await save.click();
    await expect(save).toBeDisabled();
    await action(equipment, "Open the project equipment checklist", () => equipment.click(), () =>
      expect(tools.getByRole("textbox", { name: "New equipment item", exact: true })).toBeVisible());
    const item = tools.getByRole("textbox", { name: "New equipment item", exact: true });
    const add = button("Add");
    const camera = "Fixture overhead camera";
    await action(item, "Enable the add control for the fictional camera", () => item.fill(camera), () => expect(add).toBeEnabled());
    const cameraItem = tools.getByRole("checkbox", { name: camera, exact: true });
    await action(add, "Add exactly one checklist row to the unsaved project", () => add.click(), () => expect(cameraItem).not.toBeChecked());
    await action(cameraItem, "Check off the equipment and update the count", () => cameraItem.check(), () => expect(tools.getByText("1 of 1 completed", { exact: true })).toBeVisible());
    await save.click();
    await expect(save).toBeDisabled();
    await action(shots, "Open the separate shot list", () => shots.click(), () =>
      expect(tools.getByRole("textbox", { name: "New shot item", exact: true })).toBeVisible());
    const shot = tools.getByRole("textbox", { name: "New shot item", exact: true });
    await shot.fill("Fictional wide shot");
    await shot.press("Enter");
    await expect(tools.getByRole("checkbox", { name: "Fictional wide shot", exact: true })).toBeVisible();
    await save.click();
    await expect(save).toBeDisabled();
    await action(crew, "Open the dedicated crew organization tool", () => crew.click(), () =>
      expect(tools.getByRole("heading", { name: "Crew organization", exact: true })).toBeVisible());
    const original = tools.locator("summary").filter({ hasText: "Original notes and crew text" });
    const responsibilities = tools.getByPlaceholder("Crew roles, responsibilities and project structure");
    await action(original, "Expose the editable project organization notes", () => original.click(), () => expect(responsibilities).toBeVisible());
    await responsibilities.fill("Fictional safety lead tracks setup.");
    await save.click();
    await expect(save).toBeDisabled();
    expect(changes).toEqual([
      { vision_board_id: boardId }, { story: "Fictional story revision" }, { script: "Fictional script notes" },
      { equipment: expect.stringContaining("- [x] " + camera) }, { shot_list: expect.stringContaining("Fictional wide shot") },
      { organization: "Fictional safety lead tracks setup." },
    ]);

    await page.reload();
    await open.click();
    await expect(board).toHaveValue(boardId);
    await equipment.click();
    await expect(cameraItem).toBeChecked();
    await story.click();
    await expect(storyField).toHaveValue("Fictional story revision");
    await script.click();
    await expect(scriptField).toHaveValue("Fictional script notes");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("DWM client " + device + " restores and updates only the active profile contact preferences", async ({ page, baseURL }, info) => {
    test.setTimeout(55_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    const { switchProfile } = await useFixture(page, "client", { controlAuditRecords: true });
    const profileId = "00000000-0000-4000-8000-000000000001";
    const otherProfile = "00000000-0000-4000-8000-000000000159";
    const settings = new Map([
      [profileId, { preferred_method: "phone", best_time: "Fictional weekday AM", contact_email: "caller@example.invalid", contact_phone: "212-555-0112" }],
      [otherProfile, { preferred_method: "waveos", best_time: "Only the other profile", contact_email: "separate@example.invalid", contact_phone: "" }],
    ]);
    let activeProfile = profileId;
    let failRead = true;
    const writes: Record<string, unknown>[] = [];
    const reads: string[] = [];
    await page.route(origin + "/rest/v1/client_contact_preferences**", async (route) => {
      expect(route.request().method()).toBe("GET");
      const query = new URL(route.request().url()).searchParams;
      expect(query.get("workspace_id")).toBe("eq." + workspaceId);
      expect(query.get("user_id")).toBe("eq." + activeProfile);
      reads.push(activeProfile);
      return failRead ? route.fulfill({ status: 400, json: { message: "Synthetic preference store unavailable" } })
        : route.fulfill({ json: settings.get(activeProfile) });
    });
    const resource = "/rest/v1/rpc/phase4_save_contact_preferences";
    await page.route(origin + resource, async (route) => {
      const request = route.request().postDataJSON();
      writes.push(request);
      expect(request._workspace_id).toBe(workspaceId);
      if (writes.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic preference save unavailable" } });
      settings.set(activeProfile, { preferred_method: request._preferred_method,
        best_time: request._best_time, contact_email: request._contact_email, contact_phone: request._contact_phone });
      return route.fulfill({ json: null });
    });
    const path = "/approvals";
    const action = recordWorkflow("overnight-client-preferences-" + device + "-" + info.project.name, "client", device, path);
    const enter = async () => {
      await page.getByRole("button", { name: "Client center", exact: true }).click();
      await page.getByRole("button", { name: "Contact preferences", exact: true }).click();
    };
    await page.goto(path);
    await enter();
    const save = page.getByRole("button", { name: "Save preferences", exact: true });
    const retry = page.getByRole("button", { name: "Retry", exact: true }).filter({ visible: true });
    const best = page.getByPlaceholder("Best time to reach you");
    const method = page.getByRole("combobox", { name: "Preferred contact method", exact: true });
    const email = page.getByPlaceholder("Contact email");
    const phone = page.getByPlaceholder("Contact phone");
    await expect(page.getByRole("alert").filter({ hasText: "Contact preferences could not be loaded" })).toBeVisible({ timeout: 14_000 });
    await expect(save).toHaveCount(0);
    failRead = false;
    await action(retry, "Load the existing preferences for the signed-in synthetic profile", () => retry.click(), async () => {
      await expect(method).toHaveValue("phone");
      await expect(email).toHaveValue("caller@example.invalid");
      await expect(best).toHaveValue("Fictional weekday AM");
      await expect(phone).toHaveValue("212-555-0112");
    }, "client_contact_preferences");
    await action(method, "Choose the fictional profile's new contact method", () => method.selectOption("text"), () => expect(method).toHaveValue("text"));
    await best.fill("Fictional evenings");
    await action(save, "Retain entered preferences after an isolated update failure", () => save.click(), async () => {
      await expect(page.getByText("Synthetic preference save unavailable", { exact: true })).toBeVisible();
      await expect(save).toBeEnabled();
      await expect(method).toHaveValue("text");
      await expect(best).toHaveValue("Fictional evenings");
    }, resource);
    await action(save, "Save the same preference fields only for the current profile", () => save.click(), async () => {
      await expect(page.getByText("Contact preferences saved.", { exact: true })).toBeVisible();
      expect(writes).toEqual(Array(2).fill({ _workspace_id: workspaceId, _preferred_method: "text", _best_time: "Fictional evenings",
        _contact_email: "caller@example.invalid", _contact_phone: "212-555-0112" }));
      expect(settings.get(otherProfile)?.contact_email).toBe("separate@example.invalid");
    }, resource);
    await page.reload();
    await enter();
    await expect(method).toHaveValue("text");
    await expect(best).toHaveValue("Fictional evenings");
    activeProfile = otherProfile;
    await switchProfile(otherProfile);
    await enter();
    await expect(email).toHaveValue("separate@example.invalid");
    await expect(method).toHaveValue("waveos");
    expect(new Set(reads)).toEqual(new Set([profileId, otherProfile]));
    expect(writes).toHaveLength(2);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " manages synthetic request statuses and reopens a scoped checklist item", async ({ page, baseURL }, info) => {
    test.setTimeout(85_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const id = "fixture-managed-request";
    const title = "Synthetic service scheduling request";
    const referenceUrl = "https://example.invalid/synthetic-request-reference";
    const storagePath = workspaceId + "/fixture-approval/shot-list.pdf";
    const signedUrl = "/object/sign/client-request-attachments/" + storagePath + "?token=fixture";
    const uploadButton = "Open attachment";
    let status = "submitted";
    const statusUpdates: string[] = [];
    const emails: Record<string, unknown>[] = [];
    const checklist: Array<{ id: string; title: string; checklist_type: string; status: string }> = [];
    const activity: Record<string, unknown>[] = [];
    const checklistChanges: Record<string, unknown>[] = [];
    await page.context().route(referenceUrl, (route) => route.fulfill({
      contentType: "text/html", body: "<h1>Isolated approval reference</h1>",
    }));
    await page.addInitScript(() => {
      const open = window.open.bind(window);
      window.open = (url, ...args) => {
        if (String(url).includes("/client-request-attachments/")) {
          document.documentElement.dataset.auditClientAttachment = String(url);
          return null;
        }
        return open(url, ...args);
      };
    });
    await page.route(origin + "/rest/v1/client_requests**", async (route) => {
      const request = route.request();
      expect(request.method()).toBe("GET");
      expect(new URL(request.url()).searchParams.get("workspace_id")).toBe("eq." + workspaceId);
      await route.fulfill({ json: [{ id, title, status, request_type: "service", decision: "pending",
        reference_url: referenceUrl, attachment_path: storagePath }] });
    });
    await page.route(origin + "/storage/v1/object/sign/client-request-attachments/**", async (route) => {
      expect(route.request().method()).toBe("POST");
      expect(new URL(route.request().url()).pathname).toBe("/storage/v1/object/sign/client-request-attachments/" + storagePath);
      expect(route.request().postDataJSON()).toEqual({ expiresIn: 60 });
      await route.fulfill({ json: { signedURL: signedUrl } });
    });
    await page.route(origin + "/rest/v1/rpc/update_client_service_request_status", async (route) => {
      const { _request_id, _status } = route.request().postDataJSON();
      statusUpdates.push(_status);
      expect(_request_id).toBe(id);
      status = _status;
      await route.fulfill({ json: null });
    });
    await page.route(origin + "/functions/v1/transactional-email", async (route) => {
      emails.push(route.request().postDataJSON());
      await route.fulfill({ json: { sent: 0 } });
    });
    await page.route(origin + "/rest/v1/client_checklist_items**", async (route) => {
      const request = route.request();
      expect(request.method()).toBe("GET");
      expect(new URL(request.url()).searchParams.get("workspace_id")).toBe("eq." + workspaceId);
      await route.fulfill({ json: checklist });
    });
    const checklistTitle = "Fictional studio access checklist item";
    await page.route(origin + "/rest/v1/rpc/phase4_add_standard_onboarding", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ _workspace_id: workspaceId });
      if (!checklist.some((row) => row.id === "fixture-standard")) {
        checklist.push({ id: "fixture-standard", title: "Synthetic standard onboarding", checklist_type: "onboarding", status: "open" });
      }
      await route.fulfill({ json: null });
    });
    await page.route(origin + "/rest/v1/rpc/phase4_add_checklist_item", async (route) => {
      const { _title, _checklist_type, _workspace_id } = route.request().postDataJSON();
      expect(_workspace_id).toBe(workspaceId);
      checklist.push({ id: "fixture-custom", title: _title, checklist_type: _checklist_type, status: "open" });
      await route.fulfill({ json: null });
    });
    await page.route(origin + "/rest/v1/rpc/phase4_set_checklist_status", async (route) => {
      const data = route.request().postDataJSON();
      checklistChanges.push(data);
      const item = checklist.find((entry) => entry.id === data._item_id)!;
      item.status = data._status;
      activity.unshift({ id: "fixture-activity-" + checklistChanges.length, action: "checklist_status_changed",
        safe_metadata: { title: item.title, status: item.status }, created_at: "2026-12-08T14:30:00Z" });
      await route.fulfill({ json: null });
    });
    await page.route(origin + "/rest/v1/activity_logs**", async (route) => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get("select") !== "id,action,safe_metadata,created_at") return route.fallback();
      expect(query.get("workspace_id")).toBe("eq." + workspaceId);
      await route.fulfill({ json: activity });
    });
    const path = "/approvals";
    const action = recordWorkflow("overnight-client-center-checklist-" + device + "-" + info.project.name, "owner", device, path);
    const center = page.getByRole("button", { name: "Client center", exact: true });
    await page.goto(path);
    await center.click();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    const reference = page.getByRole("link", { name: "Open reference link", exact: true });
    await action(reference, "Open the stored fictional request reference and remain in Approvals", async () => {
      const [popup] = await Promise.all([page.waitForEvent("popup"), reference.click()]);
      await expect(popup.getByRole("heading", { name: "Isolated approval reference", exact: true })).toBeVisible();
      await popup.close();
    }, () => expect(page).toHaveURL(/\/approvals$/));
    const attachment = page.getByRole("button", { name: uploadButton, exact: true });
    await action(attachment, "Authorize and open this request's synthetic attachment only", () => attachment.click(), () =>
      expect(page.locator("html")).toHaveAttribute("data-audit-client-attachment", origin + "/storage/v1" + signedUrl));
    const selectStatus = page.getByRole("combobox", { name: "Request status", exact: true });
    for (const nextStatus of ["reviewing", "scheduled", "in_progress", "completed", "closed", "submitted"]) {
      await action(selectStatus, "Record the chosen service request status " + nextStatus, () => selectStatus.selectOption(nextStatus), async () => {
        const idea = page.getByText(nextStatus.replace("_", " "), { exact: true }).filter({ visible: true });
        await expect(idea).toBeVisible();
        await expect(selectStatus).toBeEnabled();
        expect(emails.at(-1)).toMatchObject({ workspaceId, event: "request_updated", title, status: nextStatus });
      }, "update_client_service_request_status");
    }
    expect(statusUpdates).toEqual(["reviewing", "scheduled", "in_progress", "completed", "closed", "submitted"]);
    const checklistButton = page.getByRole("button", { name: "Checklist", exact: true });
    const standard = page.getByRole("button", { name: "Add standard onboarding", exact: true });
    await action(checklistButton, "Open the actual checklist and show its empty state", () => checklistButton.click(), () =>
      expect(page.getByText("No checklist items yet.", { exact: true })).toBeVisible());
    await action(standard, "Load an existing synthetic onboarding template", () => standard.click(), () =>
      expect(page.getByText("Synthetic standard onboarding", { exact: true })).toHaveCount(1));
    const type = page.getByRole("combobox", { name: "Checklist type", exact: true });
    await action(type, "Switch the new item from Onboarding to Project", () => type.selectOption("project"), () => expect(type).toHaveValue("project"));
    const field = page.getByPlaceholder("Add checklist item");
    const add = page.getByRole("button", { name: "Add", exact: true });
    await expect(add).toBeDisabled();
    await field.fill(checklistTitle);
    await action(add, "Add the project checklist record and clear only its entry field", () => add.click(), async () => {
      await expect(page.getByText(checklistTitle, { exact: true })).toBeVisible();
      await expect(field).toHaveValue("");
      expect(checklist[1]).toMatchObject({ title: checklistTitle, checklist_type: "project", status: "open" });
    }, "phase4_add_checklist_item");
    const toggle = page.getByRole("button", { name: checklistTitle, exact: true });
    await action(toggle, "Complete the specific project checklist record", () => toggle.click(), () => expect(toggle).toHaveAttribute("aria-pressed", "true"), "phase4_set_checklist_status");
    await action(toggle, "Reopen the same project checklist record", () => toggle.click(), () => expect(toggle).toHaveAttribute("aria-pressed", "false"), "phase4_set_checklist_status");
    expect(checklistChanges).toEqual([{ _item_id: "fixture-custom", _status: "completed" }, { _item_id: "fixture-custom", _status: "open" }]);
    const timeline = page.getByRole("button", { name: "Timeline", exact: true });
    await action(timeline, "Show the two resulting timeline entries for this checklist item", () => timeline.click(), () =>
      expect(page.getByText("checklist status changed — " + checklistTitle, { exact: true })).toHaveCount(2));
    await page.reload();
    await center.click();
    await checklistButton.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
  });
}

test("Owner phone navigates the invoice steps with Back and Continue without issuing an invoice", async ({ page, baseURL }, info) => {
  test.setTimeout(52_000);
  await page.setViewportSize({ width: 393, height: 852 });
  await isolate(page, baseURL!);
  await useFixture(page, "owner", { controlAuditRecords: true });
  const path = "/clients?client=" + workspaceId;
  const action = recordWorkflow("overnight-mobile-invoice-stepper-" + info.project.name, "owner", "phone", path);
  const writes: string[] = [];
  await page.route(origin + "/rest/v1/rpc/next_invoice_number", (route) => {
    writes.push("allocate number");
    return route.fulfill({ json: "SYNTHETIC-NEVER-ISSUED" });
  });
  await page.route(origin + "/rest/v1/client_invoices**", async (route) => {
    if (route.request().method() === "GET") return route.fallback();
    writes.push(route.request().method());
    return route.abort("blockedbyclient");
  });
  await page.goto(path);
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "Invoices", exact: true }).click();
  await drawer.getByRole("button", { name: "Create Invoice", exact: true }).click();
  const form = drawer.locator("form").filter({ hasText: "What is the client paying for?" });
  const back = form.getByRole("button", { name: "Back", exact: true });
  const next = form.getByRole("button", { name: "Continue", exact: true });
  const amount = form.getByLabel("Invoice amount", { exact: true });
  const description = form.getByLabel("Description", { exact: true });
  const steps = form.getByRole("navigation", { name: "Workflow steps" });
  const step = (label: string) => steps.getByRole("button", { name: label, exact: true });
  await expect(back).toBeDisabled();
  await expect(next).toBeDisabled();
  await description.fill("Fictional invoice stepper draft");
  await amount.fill("87.50");
  await action(next, "Show pricing only after entering the fixture amount", () => next.click(), async () => {
    await expect(step("2. Pricing")).toHaveAttribute("aria-current", "step");
    await expect(form.getByText("Invoice total", { exact: true })).toBeVisible();
  });
  await action(back, "Return to the invoice with the amount and description retained", () => back.click(), async () => {
    await expect(step("1. Invoice")).toHaveAttribute("aria-current", "step");
    await expect(amount).toHaveValue("87.50");
    await expect(description).toHaveValue("Fictional invoice stepper draft");
  });
  await next.click();
  await next.click();
  await expect(step("3. Payment")).toHaveAttribute("aria-current", "step");
  await expect(form.getByText("Client payment options", { exact: true })).toBeVisible();
  await next.click();
  await expect(step("4. Preview")).toHaveAttribute("aria-current", "step");
  await action(next, "Reach Save without submitting while switching from Preview", () => next.click(), async () => {
    await expect(step("5. Save")).toHaveAttribute("aria-current", "step");
    await expect(form.getByRole("button", { name: "Save invoice", exact: true })).toBeEnabled();
    expect(writes).toHaveLength(0);
  });
  await back.click();
  await expect(step("4. Preview")).toHaveAttribute("aria-current", "step");
  await action(next, "Use the keyboard to reach Save without submitting", () => next.press("Enter"), async () => {
    await expect(step("5. Save")).toHaveAttribute("aria-current", "step");
    await expect(form.getByRole("button", { name: "Save invoice", exact: true })).toBeEnabled();
    expect(writes).toHaveLength(0);
  });
  const cancels = form.getByRole("button", { name: "Cancel", exact: true });
  await expect(cancels).toHaveCount(2);
  const footer = cancels.last();
  await action(footer, "Close from the footer without issuing the invoice", () => footer.click(), async () => {
    await expect(form).toHaveCount(0);
    expect(writes).toHaveLength(0);
  });
  await drawer.getByRole("button", { name: "Create Invoice", exact: true }).click();
  await expect(description).toHaveValue("");
  await expect(next).toBeDisabled();
  const header = cancels.first();
  await action(header, "Close from the header without issuing the invoice", () => header.click(), async () => {
    await expect(form).toHaveCount(0);
    expect(writes).toHaveLength(0);
  });
});

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " trims a playable synthetic clip and persists one manual caption", async ({ page, baseURL }, info) => {
    test.setTimeout(85_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const canDecode = await page.evaluate(() => Boolean(document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"')));
    test.skip(!canDecode, "This browser build does not include an H.264 decoder.");
    await isolate(page, baseURL!);
    const clip = readFileSync(new URL("./fixtures/control-audit-clip.mp4", import.meta.url));
    await useFixture(page, "staff-media", { controlAuditRecords: true, mediaDraft: true,
      videoSource: "data:video/mp4;base64," + clip.toString("base64") });
    const patches: Record<string, unknown>[] = [];
    page.on("request", (request) => {
      if (request.method() !== "PATCH" || !request.url().startsWith(origin + "/rest/v1/media_assets?")) return;
      const query = new URL(request.url()).searchParams;
      expect(query.get("id")).toBe("eq." + auditVideoId);
      expect(query.get("workspace_id")).toBe("eq." + workspaceId);
      patches.push(request.postDataJSON().source_metadata.video_maker_edit);
    });
    const path = "/video-maker";
    const action = recordWorkflow("overnight-video-trim-captions-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const tools = page.getByRole("region", { name: "Video Maker tools" }).filter({ visible: true });
    const preview = page.getByRole("region", { name: "Video preview" }).filter({ visible: true });
    const library = page.getByRole("region", { name: device === "phone" ? "Choose a clip" : "Video library" });
    const asset = library.getByRole("button", { name: /Fixture playable clip/ });
    await asset.click();
    const video = preview.locator("video");
    await expect(video).toBeVisible();
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(0);
    const start = page.getByRole("slider", { name: device === "phone" ? "Trim start" : "Start", exact: true }).filter({ visible: true });
    const end = page.getByRole("slider", { name: device === "phone" ? "Trim end" : "End", exact: true }).filter({ visible: true });
    const tab = (name: string) => tools.getByRole(device === "phone" ? "tab" : "button", { name, exact: true });
    const saved = tools.getByRole("button", { name: "Save changes", exact: true });
    await action(start, "Increase trim start via the native keyboard control", async () => {
      for (let press = 0; press < 3; press += 1) await start.press("ArrowRight");
    }, () => expect(start).toHaveValue("0.3"));
    await action(end, "Shorten only the trim endpoint", async () => {
      for (let press = 0; press < 5; press += 1) await end.press("ArrowLeft");
    }, () => expect(end).toHaveValue("2.5"));
    if (device === "phone") {
      const revertPosition = tools.getByRole("button", { name: /^Start here/ });
      const moveEnd = tools.getByRole("button", { name: /^End here/ });
      const adjustPlayhead = async (time: number) => {
        await video.evaluate((element: HTMLVideoElement, value) => { element.currentTime = value; }, time);
        await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeCloseTo(time, 1);
        const displayedTime = time === 0.5 ? /^0:00[.]5 \/.* selected$/ : /^0:02[.]0 \/.* selected$/;
        await expect(preview.getByText(displayedTime)).toBeVisible();
      };
      await adjustPlayhead(0.5);
      await action(revertPosition, "Use the current playhead to set trim start", () => revertPosition.click(), () => expect(start).toHaveValue("0.5"));
      await adjustPlayhead(2);
      await action(moveEnd, "Use the current playhead to set trim end", () => moveEnd.click(), () => expect(end).toHaveValue("2"));
    }
    const overlayText = "Synthetic timed edit";
    await tab("Text").click();
    await tools.getByRole("textbox", { name: "On-screen text", exact: true }).fill(overlayText);
    const overlay = preview.getByText(overlayText, { exact: true });
    const overlayPosition = (word: string) => tools.getByRole("button", { name: word, exact: true });
    for (const [label, className] of [["top", "items-start"], ["center", "items-center"], ["bottom", "items-end"]] as const) {
      const position = overlayPosition(label);
      await action(position, "Move the preview text to the " + label, () => position.click(), () =>
        expect(overlay.locator("..")).toHaveClass(new RegExp(className)));
    }
    await video.evaluate((element: HTMLVideoElement) => { element.currentTime = 1; });
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeCloseTo(1);
    const add = tools.getByRole("button", { name: device === "phone" ? "Add" : "Add caption", exact: true });
    const captions = device === "phone" ? tools.getByPlaceholder("Caption text") : tools.getByRole("textbox", { name: /Caption at/ });
    await action(tab("Captions"), "Open manual timed captions", () => tab("Captions").click(), () => expect(add).toBeEnabled());
    await action(add, "Add one manual caption inside the selected clip", () => add.click(), () => expect(captions).toHaveCount(1));
    const cue = "Fictional voice-free caption";
    await action(captions, "Retain the authored manual caption", () => captions.fill(cue), () => expect(captions).toHaveValue(cue));
    const seekCue = tools.getByRole("button", { name: / → / }).filter({ visible: true });
    await video.evaluate((element: HTMLVideoElement) => { element.currentTime = 1.5; });
    await action(seekCue, "Seek to the start of the single existing caption", () => seekCue.click(), () =>
      expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeCloseTo(1, 1));
    await action(saved, "Persist trim bounds, headline position, and one timed caption together", () => saved.click(), async () => {
      await expect(page.locator("[data-sonner-toast]").getByText("Edit setup saved with this clip.", { exact: true })).toBeVisible();
      expect(patches).toEqual([expect.objectContaining({
        trimStart: device === "phone" ? 0.5 : 0.3, trimEnd: device === "phone" ? 2 : 2.5,
        text: overlayText, textPosition: "bottom", captions: [expect.objectContaining({ text: cue, start: 1 })],
      })]);
    }, "/rest/v1/media_assets");
    await page.reload();
    await asset.click();
    await tab("Captions").click();
    await expect(captions).toHaveValue(cue);
    const remove = tools.getByRole("button", { name: device === "phone" ? "Delete caption" : "Remove caption", exact: true });
    await action(remove, "Remove only the manual caption after reopening the saved clip", () => remove.click(), () => expect(captions).toHaveCount(0));
    if (device === "phone") {
      const play = preview.getByRole("button", { name: "Play preview", exact: true }).first();
      const pause = preview.getByRole("button", { name: "Pause preview", exact: true });
      await action(play, "Play the reopened synthetic clip using the app control", () => play.click(), async () => {
        await expect(pause).toBeVisible();
        expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(false);
      });
      await action(pause, "Pause actual media playback from the app control", () => pause.click(), async () => {
        await expect(play).toBeVisible();
        expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
      });
    }
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " passes the selected format into synthetic campaign analysis and edits the result", async ({ page, baseURL }, info) => {
    test.setTimeout(80_000);
    page.setDefaultTimeout(15_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1440, height: 852 });
    const photoId = "00000000-0000-4000-8000-000000000171";
    const photo = "Synthetic campaign hero photo";
    const name = "Fictional Stories-only workshop";
    const calls: Record<string, unknown>[] = [];
    const writes: Record<string, unknown>[] = [];
    await isolate(page, baseURL!, async (route) => {
      const handler = Buffer.from(new URL(route.request().url()).pathname.slice("/_serverFn/".length), "base64url").toString("utf8");
      if (!handler.includes("generateCampaignDirection_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      calls.push(data);
      if (calls.length === 1) {
        await route.fulfill({ status: 503, body: "Synthetic analysis unavailable" });
        return true;
      }
      await route.fulfill({ json: { result: {
        angle: "Fictional workshop equipment reveal",
        audienceInsight: "Fixture viewers responded to clear short demonstrations.",
        pillars: [{ name: "Fictional preparation", purpose: "Show setup", examples: ["Preparation story"] },
          { name: "Fictional live moment", purpose: "Show next step", examples: ["Finished workshop story"] }],
        hooks: ["Watch the setup", "Meet the teacher", "Get the details"], notes: ["Synthetic analysis only"],
        mediaRecommendations: [{ mediaId: photoId, reason: "The fixture photo shows the upcoming workshop environment.", platforms: ["instagram"],
          suggestedDay: "Day one", caption: "See the workshop setup.", hashtags: ["Fixture"], contentType: "workspace photo",
          visualSummary: "Synthetic image with a teaching table.", likelyPurpose: "Show the fictional workshop.", hookPotential: "medium",
          suggestedPlatforms: ["instagram"], placement: data.contentFormats?.includes("feed") ? "both" : data.contentFormats?.length ? "story" : "both",
          confidence: "medium", inspectionMode: "photo" }],
      } } });
      return true;
    });
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    await page.route(origin + "/rest/v1/media_assets**", (route) => route.fulfill({ json: [{
      id: photoId, workspace_id: workspaceId, name: photo, mime_type: "image/png", source_provider: "waveos",
      source_web_url: "/waveos-icon-192.png", tags: [], archived_at: null,
    }] }));
    page.on("request", (request) => {
      if (request.url().startsWith(origin + "/rest/v1/workflow_drafts") && ["POST", "PATCH"].includes(request.method())) {
        writes.push(request.postDataJSON());
      }
    });
    const path = "/campaigns";
    const action = recordWorkflow("overnight-campaign-analysis-format-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const button = (label: string | RegExp) => page.getByRole("button", { name: label, exact: typeof label === "string" }).filter({ visible: true });
    const title = page.getByRole("textbox", { name: "Campaign name", exact: true }).filter({ visible: true });
    await title.fill(name);
    const formats = page.locator("fieldset").filter({ has: page.locator("legend").getByText("Campaign content", { exact: true }), visible: true });
    const feed = formats.getByRole("button", { name: /^feed$/i });
    const story = formats.getByRole("button", { name: /^story$/i });
    await feed.click();
    await story.click();
    await expect(feed).toHaveAttribute("aria-pressed", "false");
    await expect(story).toHaveAttribute("aria-pressed", "false");
    if (device === "phone") await button(/^2\. Media(?: \(done\))?$/).click();
    const library = button(/^Campaign content/).first();
    if (await library.getAttribute("aria-expanded") === "false") await library.click();
    const selected = button(new RegExp("^" + photo));
    await action(selected, "Select exactly one photo for the existing campaign", () => selected.click(), () => expect(selected).toHaveAttribute("aria-pressed", "true"));
    if (device === "phone") await button(/^3\. Analyze(?: \(done\))?$/).click();
    const analyze = button(device === "phone" ? "Ask my agent to analyze" : "Analyze & Build Campaign");
    await expect(analyze).toBeDisabled();
    expect(calls).toHaveLength(0);
    if (device === "phone") await button(/^1\. Goal(?: \(done\))?$/).click();
    await action(story, "Enable the Stories format and leave Feed switched off", () => story.click(), async () => {
      await expect(story).toHaveAttribute("aria-pressed", "true");
      await expect(feed).toHaveAttribute("aria-pressed", "false");
    });
    if (device === "phone") await button(/^3\. Analyze(?: \(done\))?$/).click();
    await action(analyze, "Keep the media and settings available after the first synthetic analysis fails", () => analyze.click(), async () => {
      await expect.poll(() => calls.length).toBe(1);
      await expect(analyze).toBeEnabled();
      expect(calls[0]).toMatchObject({ workspaceId, name, platforms: ["instagram"], mediaIds: [photoId], videoFrames: [] });
    }, "generateCampaignDirection");
    await action(analyze, "Apply the Stories-only fixture recommendations on retry", () => analyze.click(), async () => {
      await expect(page.getByText("Organic campaign direction is ready.", { exact: true })).toBeVisible();
      const interpreted = page.getByRole("textbox", { name: "What WaveOS thinks this is", exact: true }).filter({ visible: true });
      await expect(interpreted).toHaveValue("workspace photo");
      expect(calls).toEqual(Array(2).fill(expect.objectContaining({ contentFormats: ["story"], mediaIds: [photoId] })));
    }, "generateCampaignDirection");
    const interpretation = page.getByRole("textbox", { name: "What WaveOS thinks this is", exact: true }).filter({ visible: true });
    await action(interpretation, "Keep the staff member's correction in the shared campaign draft", () => interpretation.fill("Fictional prop demonstration"), () =>
      expect(interpretation).toHaveValue("Fictional prop demonstration"));
    const use = button("Confirm understanding and use this content");
    await action(use, "Confirm the corrected synthetic media and keep it selected", () => use.click(), () =>
      expect(page.getByText("Using this", { exact: true }).filter({ visible: true })).toBeVisible());
    const save = button("Save draft").first();
    await action(save, "Save the edited recommendation as a private draft only", () => save.click(), async () => {
      await expect(page.getByText("Private server draft saved.", { exact: true })).toBeVisible();
      expect(writes.at(-1)).toMatchObject({ payload: { builder: {
        selectedMediaIds: [photoId], confirmedMediaIds: [photoId],
        campaignDirection: { mediaRecommendations: [expect.objectContaining({ contentType: "Fictional prop demonstration", placement: "story" })] },
      } } });
    }, "/rest/v1/workflow_drafts");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " fills a synthetic contract template and saves a private draft without sending", async ({ page, baseURL }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.addInitScript(() => {
      window.open = () => {
        let markup = "";
        return { opener: null, document: {
          write: (html: string) => { markup = html; },
          close: () => { document.body.dataset.auditContract = new DOMParser().parseFromString(markup, "text/html").body.textContent ?? ""; },
        } } as unknown as Window;
      };
    });
    const templateName = "Synthetic approval window template";
    const label = "Fictional private contract draft";
    const contractRequest = "/rest/v1/client_contracts";
    const writes: Record<string, unknown>[] = [];
    const sendAttempts: string[] = [];
    let row: Record<string, unknown> | null = null;
    await page.route(origin + contractRequest + "**", async (route) => {
      const request = route.request();
      if (request.method() === "GET") {
        expect(new URL(request.url()).searchParams.get("workspace_id")).toBe("eq." + workspaceId);
        return route.fulfill({ json: row ? [row] : [] });
      }
      expect(request.method()).toBe("POST");
      const data = request.postDataJSON();
      writes.push(data);
      if (writes.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic private draft storage unavailable" } });
      row = { ...data, id: "fixture-private-draft-contract", created_at: "2026-12-08T13:00:00Z" };
      return route.fulfill({ json: { id: row.id } });
    });
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (request.method() === "POST" && /signwell|transactional-email/.test(path)) sendAttempts.push(path);
    });
    const design = recordWorkflow("overnight-contract-template-" + device + "-" + info.project.name, "owner", device, "/templates");
    await page.goto("/templates");
    const category = page.getByRole("navigation", { name: "Document categories" }).getByRole("button", { name: /^Contracts/ });
    const newTemplate = page.getByRole("button", { name: "New contract template", exact: true });
    await design(category, "Open the contract template category", () => category.click(), () => expect(newTemplate).toBeVisible());
    const wording = page.getByRole("textbox", { name: "Editable contract wording", exact: true });
    await design(newTemplate, "Open the editable contract template", () => newTemplate.click(), () => expect(wording).toBeVisible());
    await page.getByPlaceholder("Template name", { exact: true }).fill(templateName);
    await wording.fill("Client: ");
    await wording.press("End");
    const variable = page.getByRole("button", { name: "+ Client name", exact: true });
    await design(variable, "Insert the built-in client field at the caret", () => variable.click(), () =>
      expect(wording).toHaveValue("Client: {{client_name}}"));
    await wording.fill("Client: {{client_name}}\nApproval window: ");
    await wording.press("End");
    const custom = page.getByPlaceholder("Custom field, e.g. contract term");
    const add = page.getByRole("button", { name: "+ Add fill-in field", exact: true });
    await design(custom, "Enter a custom fictional fill-in field", () => custom.fill("123"), () => expect(custom).toHaveValue("123"));
    await design(add, "Reject a custom field beginning with a number", () => add.click(), () =>
      expect(page.getByText("Use a field name that starts with a letter.", { exact: true })).toBeVisible());
    await custom.fill("Approval window");
    await design(add, "Add the normalized custom field only at the caret", () => add.click(), async () => {
      await expect(wording).toHaveValue("Client: {{client_name}}\nApproval window: {{approval_window}}");
      await expect(custom).toHaveValue("");
    });
    const createTemplate = page.getByRole("button", { name: "Create contract template", exact: true });
    const card = page.getByRole("listitem").filter({ hasText: templateName });
    await design(createTemplate, "Save a version-one synthetic contract template", () => createTemplate.click(), () =>
      expect(card).toContainText("v1"), "/rest/v1/document_templates");
    const sample = card.getByRole("button", { name: "Preview", exact: true });
    await design(sample, "Render sample values in the isolated template preview", () => sample.click(), async () => {
      await expect(page.locator("body")).toHaveAttribute("data-audit-contract", /Sample preview/);
      await expect(page.locator("body")).toHaveAttribute("data-audit-contract", /Sample approval window/i);
    });

    const path = "/clients?client=" + workspaceId;
    const draft = recordWorkflow("overnight-contract-builder-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("button", { name: /^contracts$/i }).click();
    const choose = drawer.getByRole("button", { name: "Choose contract template", exact: true });
    const option = drawer.getByRole("button", { name: new RegExp("^" + templateName) });
    await draft(choose, "Load just the saved contract template in the selected client", () => choose.click(), () => expect(option).toBeVisible());
    const client = drawer.getByRole("textbox", { name: "Client name", exact: true });
    const extra = drawer.getByRole("textbox", { name: /^Approval window$/i });
    const save = drawer.getByRole("button", { name: "Create without sending", exact: true });
    await draft(option, "Populate the linked fictional client and require the custom entry", () => option.click(), async () => {
      await expect(client).toHaveValue("Fixture client");
      await expect(extra).toHaveValue("");
      await expect(save).toBeDisabled();
    });
    await drawer.getByRole("textbox", { name: "Contract title", exact: true }).fill(label);
    await draft(extra, "Fill the private contract's custom value", () => extra.fill("Fictional two-day window"), () => expect(save).toBeEnabled());
    const preview = drawer.getByRole("button", { name: "Preview filled contract", exact: true });
    await draft(preview, "Render the filled preview without exposing raw template tokens", () => preview.click(), async () => {
      await expect(page.locator("body")).toHaveAttribute("data-audit-contract", /Fictional two-day window/);
      expect(await page.locator("body").getAttribute("data-audit-contract")).not.toContain("{{");
    });
    await draft(save, "Keep the full draft editable after a storage failure", () => save.click(), async () => {
      await expect(page.getByText("Synthetic private draft storage unavailable", { exact: true })).toBeVisible();
      await expect(extra).toHaveValue("Fictional two-day window");
      expect(row).toBeNull();
    }, contractRequest);
    await draft(save, "Save only one unsent draft with the final template and client details", () => save.click(), async () => {
      await expect(page.getByText("Private contract draft created.", { exact: true })).toBeVisible();
      expect(row).toMatchObject({ workspace_id: workspaceId, title: label, status: "draft", sent_at: null, published_at: null,
        hosted_url: null, source_template_version: 1, contract_data: { values: { approval_window: "Fictional two-day window" } } });
      expect(writes).toEqual([writes[0], writes[0]]);
      expect(sendAttempts).toHaveLength(0);
    }, contractRequest);
    await page.reload();
    await drawer.getByRole("button", { name: /^contracts$/i }).click();
    await expect(drawer.getByText(label, { exact: true })).toHaveCount(1);
    expect(sendAttempts).toHaveLength(0);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("DWM client " + device + " navigates and paginates the isolated delivery gallery", async ({ page, baseURL }, info) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "client", { controlAuditRecords: true });
    const brokenUrl = "https://example.invalid/gallery-image-with-retry.png";
    const fixtureIcon = readFileSync(new URL("../../public/waveos-icon-192.png", import.meta.url));
    let imageAvailable = false;
    let failed = 0;
    let recovered = 0;
    await page.route(brokenUrl, async (route) => {
      if (!imageAvailable) {
        failed += 1;
        return route.fulfill({ status: 410 });
      }
      recovered += 1;
      return route.fulfill({ contentType: "image/png", body: fixtureIcon });
    });
    const first = "Synthetic first delivery photo";
    const second = "Synthetic second delivery photo";
    const last = "Synthetic final delivery video";
    const rows = Array.from({ length: 25 }, (_, index) => ({
      id: "fixture-gallery-" + index, workspace_id: workspaceId,
      name: index === 0 ? first : index === 1 ? second : index === 24 ? last : "Synthetic other gallery photo " + index,
      mime_type: index === 24 ? "video/mp4" : "image/png",
      source_provider: "waveos", source_web_url: index === 0 ? brokenUrl : "/waveos-icon-192.png",
      archived_at: null, created_at: "2026-12-08T12:00:00Z", tags: [],
    }));
    const reads: Array<{ offset: number; type: string | null; query: string | null }> = [];
    await page.route(origin + "/rest/v1/media_assets**", async (route) => {
      const request = route.request();
      expect(request.method()).toBe("GET");
      const params = new URL(request.url()).searchParams;
      expect(params.get("workspace_id")).toBe("eq." + workspaceId);
      const offset = Number(params.get("offset") || 0);
      const max = Number(params.get("limit") || 24);
      const type = params.get("mime_type");
      const query = params.get("name");
      reads.push({ offset, type, query });
      const filtered = rows.filter((row) => (!type || row.mime_type.startsWith(type.slice(5, -1))) &&
        (!query || row.name.toLowerCase().includes(query.slice(7, -1).toLowerCase())));
      await route.fulfill({ json: filtered.slice(offset, offset + max) });
    });
    const path = "/deliveries";
    const action = recordWorkflow("overnight-gallery-navigation-" + device + "-" + info.project.name, "client", device, path);
    await page.goto(path);
    const gallery = page.getByRole("region", { name: "Delivery gallery", exact: true });
    const tile = (name: string) => gallery.getByRole("button", { name: "View " + name, exact: true });
    const button = (name: string) => gallery.getByRole("button", { name, exact: true });
    const view = page.getByRole("dialog");
    const previous = view.getByRole("button", { name: "Previous file", exact: true });
    const next = view.getByRole("button", { name: "Next file", exact: true });
    const close = view.getByRole("button", { name: "Close", exact: true });
    const compact = button("More per row");
    await action(compact, "Select the compact gallery layout without changing the collection", () => compact.click(), async () => {
      await expect(compact).toHaveAttribute("aria-pressed", "true");
      await expect(tile(last)).toHaveCount(0);
    });
    const showMore = button("Show more");
    await action(showMore, "Append the second page without losing the first delivery", () => showMore.click(), async () => {
      await expect(tile(last)).toBeVisible();
      await expect(tile(first)).toBeVisible();
      expect(reads).toContainEqual({ offset: 24, type: null, query: null });
    }, "/rest/v1/media_assets");
    await action(tile(first), "Open the first file and keep Previous disabled at the boundary", () => tile(first).click(), async () => {
      await expect(view.getByRole("heading", { name: first, exact: true })).toBeVisible();
      await expect(previous).toBeDisabled();
      await expect(view.getByText("1 of 25 files", { exact: true })).toBeVisible();
    });
    const retry = view.getByRole("button", { name: "Retry preview", exact: true });
    await expect(retry).toBeVisible();
    expect(failed).toBeGreaterThan(0);
    imageAvailable = true;
    await action(retry, "Reload the same expired preview and display its decoded image", () => retry.click(), async () => {
      const image = view.getByRole("img", { name: first, exact: true });
      await expect(image).toBeVisible();
      await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
      expect(recovered).toBeGreaterThan(0);
    });
    await action(next, "Advance to the second exact gallery file", () => next.click(), async () => {
      await expect(view.getByRole("heading", { name: second, exact: true })).toBeVisible();
      await expect(view.getByText("2 of 25 files", { exact: true })).toBeVisible();
    });
    await action(previous, "Return to the recovered first file with the keyboard", () => previous.press("Enter"), () =>
      expect(view.getByRole("heading", { name: first, exact: true })).toBeVisible());
    await expect(view).toBeFocused();
    await action(view, "Keep arrow-key navigation after returning to the first file", () => page.keyboard.press("ArrowRight"), () =>
      expect(view.getByRole("heading", { name: second, exact: true })).toBeVisible());
    await action(close, "Close the preview and preserve pagination", () => close.click(), async () => {
      await expect(view).toHaveCount(0);
      await expect(tile(first)).toBeFocused();
      await expect(tile(last)).toBeVisible();
    });
    const videos = button("Videos");
    await action(videos, "Filter the collection to the one synthetic video", () => videos.click(), async () => {
      await expect(tile(last)).toBeVisible();
      await expect(tile(first)).toHaveCount(0);
    });
    const search = gallery.getByRole("searchbox", { name: "Search gallery", exact: true });
    await action(search, "Show the explicit no-match state for a fictional search", () => search.fill("absent fixture"), () =>
      expect(gallery.getByText(/No files match these filters/)).toBeVisible());
    await action(button("Clear filters"), "Return to the unfiltered collection", () => button("Clear filters").click(), async () => {
      await expect(tile(first)).toBeVisible();
      await expect(search).toHaveValue("");
    });
    await page.reload();
    await expect(compact).toHaveAttribute("aria-pressed", "true");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " pauses and resumes only the isolated publishing safety state", async ({ page, baseURL }, info) => {
    test.setTimeout(52_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    let paused = false;
    const calls: Record<string, unknown>[] = [];
    let reads = 0;
    await isolate(page, baseURL!, async (route) => {
      const handler = Buffer.from(new URL(route.request().url()).pathname.slice("/_serverFn/".length), "base64url").toString("utf8");
      if (handler.includes("getOsOperationsStatus_createServerFn_handler")) {
        reads += 1;
        await route.fulfill({ json: { result: { globalPause: { paused }, stalePublishingAttempts: 4,
          lifecycle: { grace: 3, retention: 2, error: 1 } } } });
        return true;
      }
      if (!handler.includes("setGlobalPublishingPause_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      calls.push(data);
      if (calls.length === 1) {
        await route.fulfill({ status: 503, body: "Synthetic pause unavailable" });
        return true;
      }
      paused = data.paused;
      await route.fulfill({ json: { result: { paused } } });
      return true;
    });
    await useFixture(page, "owner", { controlAuditRecords: true });
    const path = "/os-data";
    const action = recordWorkflow("overnight-os-safety-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const pause = page.getByRole("button", { name: "Emergency pause", exact: true });
    const resume = page.getByRole("button", { name: "Resume all publishing", exact: true });
    await expect(page.getByText(/4 stale publishes · 3 in grace · 2 retained · 1 errors/)).toBeVisible();
    await action(pause, "Preserve the current isolated state when updating it fails", () => pause.click(), async () => {
      await expect.poll(() => calls.length).toBe(1);
      await expect(pause).toBeEnabled();
      expect(paused).toBe(false);
    }, "setGlobalPublishingPause");
    await action(pause, "Pause only the isolated fixture and refresh its reflected state", () => pause.click(), async () => {
      await expect(resume).toBeEnabled();
      expect(calls).toEqual(Array(2).fill({ paused: true, reason: "Publishing was paused from OS Data by the Dream Wave owner." }));
      expect(paused).toBe(true);
      expect(reads).toBeGreaterThanOrEqual(2);
    }, "setGlobalPublishingPause");
    await page.reload();
    await expect(resume).toBeEnabled();
    await action(resume, "Resume the same isolated state with no dispatch to providers", () => resume.click(), async () => {
      await expect(pause).toBeEnabled();
      expect(calls[2]).toEqual({ paused: false, reason: undefined });
      expect(paused).toBe(false);
    }, "setGlobalPublishingPause");
    await page.reload();
    await expect(pause).toBeEnabled();
  });

  test("Sales " + device + " cannot reach OS Data or the isolated global publishing control", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-sales", { controlAuditRecords: true });
    const requests: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/_serverFn/")) requests.push(Buffer.from(path.slice("/_serverFn/".length), "base64url").toString("utf8"));
    });
    await page.goto("/os-data");
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByRole("button", { name: "Emergency pause", exact: true })).toHaveCount(0);
    expect(requests.some((handler) => /getOsOperationsStatus|setGlobalPublishingPause/.test(handler))).toBe(false);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("DWM client " + device + " opens the distinct Overview delivery, contract and contact destinations", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "client", { controlAuditRecords: true });
    const deliveryUrl = "https://example.invalid/fixture-review-destination";
    const agreementUrl = "https://example.invalid/fixture-agreement-destination";
    const deliveryTitle = "Fictional latest cut";
    const contractTitle = "Fictional review agreement";
    await page.context().route(deliveryUrl, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Synthetic delivery destination</h1>" }));
    await page.context().route(agreementUrl, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Synthetic agreement destination</h1>" }));
    await page.addInitScript(() => document.addEventListener("click", (event) => {
      const link = (event.target as Element | null)?.closest("a");
      if (link?.protocol === "tel:") {
        document.documentElement.dataset.auditPhoneLink = link.getAttribute("href") ?? "";
        event.preventDefault();
      }
    }, true));
    await page.route(origin + "/rest/v1/client_deliveries**", async (route) => {
      expect(route.request().method()).toBe("GET");
      await route.fulfill({ json: [{ id: "fixture-overview-delivery", title: deliveryTitle, kind: "videos", url: deliveryUrl,
        workspace_id: workspaceId, delivered_at: "2026-12-08T09:00:00Z", is_pinned: false }] });
    });
    await page.route(origin + "/rest/v1/client_contracts**", async (route) => {
      expect(route.request().method()).toBe("GET");
      await route.fulfill({ json: [{ id: "fixture-overview-agreement", title: contractTitle, description: "Fictional agreement body",
        status: "sent", provider: "other", hosted_url: agreementUrl, sent_at: "2026-12-08T14:00:00Z" }] });
    });
    await page.route(origin + "/rest/v1/client_invoices**", async (route) => {
      expect(route.request().method()).toBe("GET");
      await route.fulfill({ json: [] });
    });
    const path = "/home";
    const action = recordWorkflow("overnight-client-home-destinations-" + device + "-" + info.project.name, "client", device, path);
    await page.goto(path);
    const review = page.getByRole("link", { name: "Review Your Content", exact: true }).filter({ visible: true });
    await expect(review).toHaveCount(2);
    const openFixture = async (link: Locator, url: string, heading: string) => {
      const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]);
      await expect(popup).toHaveURL(url);
      await expect(popup.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      await popup.close();
    };
    for (const [index, location] of [[0, "priority banner"], [1, "latest delivery card"]] as const) {
      const link = review.nth(index);
      await action(link, "Open the scoped synthetic review link from the " + location, () =>
        openFixture(link, deliveryUrl, "Synthetic delivery destination"), () => expect(page).toHaveURL(/\/home$/));
    }
    const contractQuickAccess = page.getByRole("navigation", { name: "Your workspace tools" }).getByRole("link", { name: /^Contracts/ });
    const agreement = page.getByRole("link", { name: "Review & sign contract", exact: true });
    await action(contractQuickAccess, "Expand the active client agreements and move to the matching section", () => contractQuickAccess.click(), async () => {
      await expect(page).toHaveURL(/#contracts$/);
      await expect(agreement).toBeVisible();
    });
    await action(agreement, "Open the isolated agreement destination without signing", () =>
      openFixture(agreement, agreementUrl, "Synthetic agreement destination"), () => expect(page).toHaveURL(/#contracts$/));
    const phone = page.locator('a[href^="tel:"]').filter({ visible: true });
    const phoneDestination = await phone.getAttribute("href");
    expect(phoneDestination).toMatch(/^tel:/);
    await action(phone, "Resolve the contact phone link without activating a dialer", () => phone.click(), () =>
      expect(page.locator("html")).toHaveAttribute("data-audit-phone-link", phoneDestination!));
    const attention = page.getByRole("region", { name: "Needs your attention", exact: true });
    const delivery = attention.getByRole("link", { name: /^Latest delivery is available/ });
    await action(delivery, "Follow the Overview delivery shortcut to the actual content library", () => delivery.click(), async () => {
      await expect(page).toHaveURL(/\/deliveries$/);
      await expect(page.getByRole("region", { name: "Delivery gallery", exact: true })).toBeVisible();
      const deliveryLinks = page.locator("#delivery-links");
      await expect(deliveryLinks.getByText(deliveryTitle, { exact: true })).toBeVisible();
      await expect(deliveryLinks.locator(`a[href="${deliveryUrl}"]`)).toBeVisible();
    });
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " sees the saved synthetic Frame.io assignment after a sync failure and retries it", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const shareUrl = "https://f.io/waveos-fixture-only";
    const label = "Fictional review collection";
    const source = "/rest/v1/workspace_frameio_sources";
    const endpoint = "/api/frameio/media";
    let current: Record<string, unknown> | null = null;
    let removals = 0;
    const writes: Record<string, unknown>[] = [];
    const syncs: Record<string, unknown>[] = [];
    await page.context().route(shareUrl, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Isolated shared gallery</h1>" }));
    await page.route(origin + source + "**", async (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      if (request.method() === "GET") {
        expect(query.get("workspace_id")).toBe("eq." + workspaceId);
        return route.fulfill({ json: current ? [current] : [] });
      }
      if (request.method() === "DELETE") {
        expect(query.get("workspace_id")).toBe("eq." + workspaceId);
        removals += 1;
        current = null;
        return route.fulfill({ status: 204 });
      }
      expect(request.method()).toBe("POST");
      const data = request.postDataJSON();
      expect(data.workspace_id).toBe(workspaceId);
      writes.push(data);
      current = { ...data, updated_at: "2026-12-08T12:00:00Z" };
      return route.fulfill({ status: 201, json: null });
    });
    await page.route(new URL(endpoint, baseURL).href, async (route) => {
      const data = route.request().postDataJSON();
      syncs.push(data);
      expect(data).toEqual({ action: "sync", workspaceId });
      expect(current).toMatchObject({ share_url: shareUrl, label, sync_status: "pending" });
      if (syncs.length === 1) {
        current = { ...current, sync_status: "error", sync_error: "The fixture Share needs downloads enabled." };
        return route.fulfill({ status: 502, json: { error: "frameio_share_downloads_required" } });
      }
      current = { ...current, sync_status: "ready", sync_error: null, frameio_share_id: "fixture-share" };
      return route.fulfill({ json: { ready: true } });
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-frameio-assign-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const drawer = page.getByRole("dialog");
    const media = drawer.getByRole("button", { name: /^media$/i });
    await media.click();
    const url = drawer.getByRole("textbox", { name: "Frame.io Share link", exact: true });
    const title = drawer.getByRole("textbox", { name: "Gallery name", exact: true });
    const assign = drawer.getByRole("button", { name: "Assign Frame.io Share", exact: true });
    await expect(assign).toBeDisabled();
    await url.fill("https://example.invalid/unrelated");
    await action(assign, "Reject an unrelated origin without writing or reaching Frame.io", () => assign.click(), async () => {
      await expect(page.getByText("Use an HTTPS link from Frame.io or f.io.", { exact: true })).toBeVisible();
      expect(writes).toHaveLength(0);
      expect(syncs).toHaveLength(0);
    });
    await action(title, "Set the fictional gallery label", () => title.fill(label), () => expect(title).toHaveValue(label));
    await action(url, "Enter a harmless fixture Share with an ignored fragment", () => url.fill(shareUrl + "#synthetic"), () =>
      expect(url).toHaveValue(shareUrl + "#synthetic"));
    const openShare = drawer.getByRole("link", { name: "Open Share", exact: true });
    await action(assign, "Reveal the saved source and its sync error without reloading", () => assign.click(), async () => {
      await expect(page.getByText("Turn on Downloads for this Frame.io Share, then try again.", { exact: true })).toBeVisible();
      await expect(drawer.getByText("The fixture Share needs downloads enabled.", { exact: true })).toBeVisible({ timeout: 6_000 });
      await expect(openShare).toHaveAttribute("href", shareUrl);
      await expect(url).toHaveValue(shareUrl);
      expect(writes).toHaveLength(1);
      expect(syncs).toHaveLength(1);
    }, endpoint);
    await action(assign, "Retry the same workspace source and show the confirmed ready state", () => assign.click(), async () => {
      await expect(drawer.getByText("ready", { exact: true })).toBeVisible();
      await expect(drawer.getByText("The fixture Share needs downloads enabled.", { exact: true })).toHaveCount(0);
      expect(writes).toEqual(Array(2).fill(writes[0]));
      expect(syncs).toEqual(Array(2).fill({ action: "sync", workspaceId }));
    }, endpoint);
    await action(openShare, "Open the exact fictional provider destination in a separate isolated tab", async () => {
      const [popup] = await Promise.all([page.waitForEvent("popup"), openShare.click()]);
      await expect(popup.getByRole("heading", { name: "Isolated shared gallery", exact: true })).toBeVisible();
      await popup.close();
    }, () => expect(openShare).toBeVisible());
    await page.reload();
    await media.click();
    await expect(openShare).toHaveAttribute("href", shareUrl);
    const remove = drawer.getByRole("button", { name: "Remove", exact: true });
    page.once("dialog", (confirmation) => confirmation.dismiss());
    await action(remove, "Cancel removal and keep the assigned source", () => remove.click(), async () => {
      expect(removals).toBe(0);
      await expect(openShare).toBeVisible();
    });
    page.once("dialog", (confirmation) => confirmation.accept());
    await action(remove, "Remove only the fictional workspace source", () => remove.click(), async () => {
      await expect(openShare).toHaveCount(0);
      expect(removals).toBe(1);
      await expect(assign).toBeDisabled();
    }, source);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " can recover the synthetic Team invite when clipboard access fails", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async (text: string) => {
        const root = document.documentElement;
        if (root.dataset.allowInviteCopy !== "true") throw new Error("Synthetic clipboard blocked");
        root.dataset.auditSettingsInvite = text;
      },
    } }));
    const inviteId = "00000000-0000-4000-8000-000000000185";
    const address = "teammate-audit@example.invalid";
    const fixtureToken = "synthetic-invite-only+/?";
    const refreshToken = "synthetic-invite-refresh-only";
    const createCalls: Record<string, unknown>[] = [];
    const refreshCalls: Record<string, unknown>[] = [];
    const revokeCalls: Record<string, unknown>[] = [];
    let pending: Record<string, unknown> | null = null;
    const sendAttempts: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (request.method() === "POST" && /transactional-email|send-invite/.test(path)) sendAttempts.push(path);
    });
    await page.route(origin + "/rest/v1/invites**", async (route) => {
      expect(route.request().method()).toBe("GET");
      expect(new URL(route.request().url()).searchParams.get("workspace_id")).toBe("eq." + workspaceId);
      await route.fulfill({ json: pending ? [pending] : [] });
    });
    await page.route(origin + "/rest/v1/rpc/create_invite", async (route) => {
      const payload = route.request().postDataJSON();
      createCalls.push(payload);
      pending = { id: inviteId, email: payload._email, workspace_role: payload._workspace_role, status: "pending",
        expires_at: "2026-12-22T12:00:00Z", created_at: "2026-12-08T12:00:00Z" };
      await route.fulfill({ json: [{ invite_id: inviteId, raw_token: fixtureToken }] });
    });
    await page.route(origin + "/rest/v1/rpc/resend_invite", async (route) => {
      refreshCalls.push(route.request().postDataJSON());
      pending = { ...pending, expires_at: "2027-01-04T12:00:00Z" };
      await route.fulfill({ json: [{ raw_token: refreshToken }] });
    });
    await page.route(origin + "/rest/v1/rpc/revoke_invite", async (route) => {
      revokeCalls.push(route.request().postDataJSON());
      pending = null;
      await route.fulfill({ json: null });
    });
    const path = "/settings";
    const action = recordWorkflow("overnight-team-invite-copy-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const team = page.locator("section").filter({ has: page.getByRole("heading", { name: "Team", exact: true }) });
    const email = team.getByPlaceholder("teammate@company.com");
    const select = team.getByRole("combobox", { name: "Invite role", exact: true });
    const invite = team.getByRole("button", { name: "Invite", exact: true });
    await select.selectOption("viewer");
    await action(select, "Select the Editor role for this fictional teammate", () => select.selectOption("editor"), () =>
      expect(select).toHaveValue("editor"));
    await email.fill(address.toUpperCase());
    const saved = team.getByText(address, { exact: true });
    const field = team.getByRole("textbox", { name: "Invite link", exact: true });
    const expected = new URL("/accept-invite?token=" + encodeURIComponent(fixtureToken), baseURL).href;
    await action(invite, "Save one pending invite and expose its link after the synthetic clipboard denial", () => invite.click(), async () => {
      await expect(saved).toHaveCount(1);
      await expect(field).toHaveValue(expected, { timeout: 7_000 });
      await expect(email).toHaveValue("");
      expect(createCalls).toEqual([{ _workspace_id: workspaceId, _email: address, _workspace_role: "editor",
        _app_role: "client_viewer", _expires_days: 14 }]);
      expect(sendAttempts).toHaveLength(0);
    }, "create_invite");
    await page.locator("html").evaluate((node: HTMLElement) => { node.dataset.allowInviteCopy = "true"; });
    const refresh = team.getByRole("button", { name: "Refresh invite link", exact: true });
    await action(refresh, "Refresh the same synthetic invite and copy its newly issued link", () => refresh.click(), async () => {
      const latest = new URL("/accept-invite?token=" + refreshToken, baseURL).href;
      await expect(page.locator("html")).toHaveAttribute("data-audit-settings-invite", latest);
      expect(refreshCalls).toEqual([{ _invite_id: inviteId, _extend_days: 14 }]);
      expect(createCalls).toHaveLength(1);
      await expect(saved).toHaveCount(1);
    }, "resend_invite");
    const revoke = team.getByRole("button", { name: "Revoke invite", exact: true });
    await action(revoke, "Revoke only the one fictional invitation", () => revoke.click(), async () => {
      await expect(saved).toHaveCount(0);
      await expect(field).toHaveCount(0);
      expect(revokeCalls).toEqual([{ _invite_id: inviteId }]);
      expect(sendAttempts).toHaveLength(0);
    }, "revoke_invite");
    await page.reload();
    await expect(saved).toHaveCount(0);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " verifies isolated Settings storage OAuth handoffs and disconnects", async ({ page, baseURL }, info) => {
    test.setTimeout(85_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const path = "/settings";
    const fixtureBase = new URL(baseURL!).origin;
    const action = recordWorkflow("overnight-storage-connections-" + device + "-" + info.project.name, "owner", device, path);
    type Provider = "google_drive" | "dropbox";
    const connected: Record<Provider, boolean> = { google_drive: false, dropbox: false };
    const requests: Array<{ provider: Provider; action: string; workspaceId: string }> = [];
    for (const provider of ["google_drive", "dropbox"] as const) {
      const label = provider === "google_drive" ? "Google Drive" : "Dropbox";
      const consentPath = "/waveos-fixture-consent-" + provider;
      const callbackPath = "/waveos-fixture-return-" + provider;
      const consentLink = new URL(consentPath, fixtureBase).href;
      await page.context().route(consentLink, (route) => route.fulfill({ contentType: "text/html",
        body: '<h1>Isolated ' + label + ' consent</h1><a href="' + callbackPath + '">Finish fixture consent</a>' }));
      await page.context().route(new URL(callbackPath, fixtureBase).href, (route) => {
        connected[provider] = true;
        if (device === "phone") {
          return route.fulfill({ contentType: "text/html",
            body: '<script>location.replace("/settings?storage_connected=' + provider + '")</script>' });
        }
        return route.fulfill({ contentType: "text/html", body:
          '<script>window.opener.postMessage({type:"waveos:external-media-oauth",connected:true,provider:' +
          JSON.stringify(provider) + '},location.origin);window.close();</script>' });
      });
      await page.route(new URL("/api/external-media/" + provider, fixtureBase).href, async (route) => {
        const data = route.request().postDataJSON();
        expect(data.workspaceId).toBe(workspaceId);
        requests.push({ provider, action: data.action, workspaceId: data.workspaceId });
        switch (data.action) {
          case "status":
            return route.fulfill({ json: { configured: true, connected: connected[provider], reconnectRequired: false,
              account: connected[provider] ? { email: "fixture-" + provider + "@example.invalid" } : null,
              accessMode: provider === "google_drive" && connected[provider] ? "full_drive" : null } });
          case "connect_full":
          case "connect":
            expect(data.action).toBe(provider === "google_drive" ? "connect_full" : "connect");
            return route.fulfill({ json: { url: consentLink } });
          case "disconnect":
            connected[provider] = false;
            return route.fulfill({ json: { connected: false, revoked: provider === "google_drive" } });
          default:
            return route.abort("blockedbyclient");
        }
      });
    }
    await page.goto(path);
    for (const provider of ["google_drive", "dropbox"] as const) {
      const label = provider === "google_drive" ? "Google Drive" : "Dropbox";
      const card = page.locator(".surface-card").filter({ has: page.getByRole("heading", { name: label, exact: true }) });
      const connect = card.getByRole("button", { name: provider === "google_drive" ? "Connect full Drive" : "Connect", exact: true });
      const disconnect = card.getByRole("button", { name: "Disconnect", exact: true });
      await expect(card.getByText("Not connected", { exact: true })).toBeVisible();
      await action(connect, "Follow the correct isolated " + label + " authorization path and return with the scoped account", async () => {
        let consent = page;
        if (device === "desktop") {
          [consent] = await Promise.all([page.waitForEvent("popup"), connect.click()]);
        } else {
          await connect.click();
        }
        await expect(consent.getByRole("heading", { name: "Isolated " + label + " consent", exact: true })).toBeVisible();
        await consent.getByRole("link", { name: "Finish fixture consent", exact: true }).click();
      }, async () => {
        await expect(page).toHaveURL(new URL(path, fixtureBase).href);
        await expect(disconnect).toBeEnabled();
        await expect(card.getByText("fixture-" + provider + "@example.invalid", { exact: true })).toBeVisible();
        if (provider === "google_drive") await expect(card.getByText("Full Drive browsing enabled", { exact: true })).toBeVisible();
        expect(requests.filter((row) => row.provider === provider && row.action.startsWith("connect"))).toEqual([
          { provider, action: provider === "google_drive" ? "connect_full" : "connect", workspaceId },
        ]);
      }, "/api/external-media/" + provider);
      await action(disconnect, "Disconnect only the isolated " + label + " workspace binding", () => disconnect.click(), async () => {
        await expect(card.getByText("Not connected", { exact: true })).toBeVisible();
        await expect(connect).toBeEnabled();
        expect(requests.filter((row) => row.action === "disconnect" && row.provider === provider)).toHaveLength(1);
      }, "/api/external-media/" + provider);
    }
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " retries the isolated Frame.io service authorization from Settings", async ({ page, baseURL }, info) => {
    test.setTimeout(55_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const path = "/settings";
    const action = recordWorkflow("overnight-frameio-service-oauth-" + device + "-" + info.project.name, "owner", device, path);
    const consentPath = "/waveos-fixture-frameio-consent";
    const returnedPath = "/waveos-fixture-frameio-return";
    const callback = new URL(returnedPath, baseURL).href;
    const consent = new URL(consentPath, baseURL).href;
    const requests: Array<Record<string, unknown>> = [];
    let retested = false;
    let connected = false;
    await page.context().route(consent, (route) => route.fulfill({ contentType: "text/html",
      body: '<h1>Isolated Frame.io consent</h1><a href="' + returnedPath + '">Finish fixture consent</a>' }));
    await page.context().route(callback, (route) => {
      connected = true;
      return route.fulfill({ contentType: "text/html",
        body: '<script>location.replace("/settings?frameio_connected=true")</script>' });
    });
    await page.route(new URL("/api/frameio", baseURL).href, async (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      if (body.action === "status") return route.fulfill({ json: { configured: true, connected,
        email: connected ? "fictional-frameio@example.invalid" : null } });
      if (body.action === "connect") {
        if (!retested) {
          retested = true;
          return route.fulfill({ status: 503, json: { error: "Synthetic service authorization unavailable" } });
        }
        return route.fulfill({ json: { url: consent } });
      }
      expect(body).toEqual({ action: "disconnect" });
      connected = false;
      return route.fulfill({ json: { connected: false } });
    });
    await page.goto(path + "?frameio_error=invalid_state");
    const section = page.locator("section").filter({ has: page.getByRole("heading", { name: "Dream Wave Frame.io", exact: true }) });
    const connect = section.getByRole("button", { name: "Connect Frame.io", exact: true });
    const disconnect = section.getByRole("button", { name: "Disconnect", exact: true });
    await expect(section.getByRole("alert")).toContainText("sign-in expired or was cancelled");
    await expect(page).toHaveURL(/\/settings$/);
    await action(connect, "Keep the existing Settings route usable after an isolated connection error", () => connect.click(), async () => {
      await expect(page.getByText("Synthetic service authorization unavailable", { exact: true })).toBeVisible();
      await expect(connect).toBeEnabled();
      expect(connected).toBe(false);
    }, "/api/frameio");
    await action(connect, "Use only the synthetic provider URL and reconcile the completed callback", async () => {
      await connect.click();
      await expect(page.getByRole("heading", { name: "Isolated Frame.io consent", exact: true })).toBeVisible();
      await page.getByRole("link", { name: "Finish fixture consent", exact: true }).click();
    }, async () => {
      await expect(page).toHaveURL(/\/settings$/);
      await expect(section.getByRole("status")).toContainText("Frame.io connected successfully");
      await expect(section.getByText("fictional-frameio@example.invalid", { exact: true })).toBeVisible();
      expect(requests.filter((row) => row.action === "connect")).toEqual([{ action: "connect" }, { action: "connect" }]);
    }, "/api/frameio");
    await action(disconnect, "Disconnect only the fictional company service", () => disconnect.click(), async () => {
      await expect(section.getByText("Not connected", { exact: true })).toBeVisible();
      await expect(connect).toBeEnabled();
      expect(requests.filter((row) => row.action === "disconnect")).toEqual([{ action: "disconnect" }]);
    }, "/api/frameio");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " assigns and removes the correct synthetic project staff member", async ({ page, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const crew = { user_id: "00000000-0000-4000-8000-000000000191", first_name: "Fictional", last_name: "Operator" };
    const second = { user_id: "00000000-0000-4000-8000-000000000192", first_name: "Fictional", last_name: "Assistant" };
    const assignmentId = "00000000-0000-4000-8000-000000000193";
    const resource = "/rest/v1/project_staff_assignments";
    const writes: Record<string, unknown>[] = [];
    const deletions: string[] = [];
    let assigned: Record<string, unknown> | null = null;
    await page.route(origin + "/rest/v1/rpc/get_staff_directory", (route) => route.fulfill({ json: [crew, second] }));
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      if (request.method() === "GET") {
        expect(query.get("project_id")).toBe("eq." + projectId);
        return route.fulfill({ json: assigned ? [assigned] : [] });
      }
      if (request.method() === "POST") {
        const data = request.postDataJSON();
        writes.push(data);
        if (writes.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic assignment unavailable" } });
        assigned = { ...data, id: assignmentId };
        return route.fulfill({ status: 201, json: null });
      }
      expect(request.method()).toBe("DELETE");
      deletions.push(query.get("id") || "");
      assigned = null;
      return route.fulfill({ status: 204 });
    });
    const path = "/projects";
    const action = recordWorkflow("overnight-project-staff-assign-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const project = page.getByRole("button", { name: /Fixture project/ });
    await project.click();
    const team = page.locator("section").filter({ has: page.getByRole("heading", { name: "Staff assignments", exact: true }) });
    const member = team.getByRole("combobox");
    const position = team.getByPlaceholder("Position (e.g. Lead videographer)");
    const assign = team.getByRole("button", { name: "Assign", exact: true });
    const row = team.getByRole("listitem").filter({ hasText: "Fictional Operator" });
    await expect(assign).toBeDisabled();
    await member.selectOption(second.user_id);
    await action(member, "Select the intended staff member rather than the other synthetic option", () => member.selectOption(crew.user_id), () =>
      expect(member).toHaveValue(crew.user_id));
    const task = "Fictional camera lead";
    await action(position, "Set the specific project role", () => position.fill(task), () => expect(position).toHaveValue(task));
    await action(assign, "Retain the chosen member and role after a rejected assignment", () => assign.click(), async () => {
      await expect(page.getByText(/Could not assign staff|Synthetic assignment unavailable/)).toBeVisible();
      await expect(position).toHaveValue(task);
      await expect(member).toHaveValue(crew.user_id);
      await expect(row).toHaveCount(0);
    }, resource);
    await action(assign, "Add only the requested fictional member and clear the entry form", () => assign.click(), async () => {
      await expect(row).toContainText(task);
      await expect(member).toHaveValue("");
      expect(writes).toEqual(Array(2).fill({ project_id: projectId, user_id: crew.user_id, position: task }));
    }, resource);
    await page.reload();
    await project.click();
    await expect(row).toHaveCount(1);
    const remove = row.getByRole("button", { name: "Remove assignment", exact: true });
    await action(remove, "Remove only the exact synthetic assignment", () => remove.click(), async () => {
      await expect(row).toHaveCount(0);
      expect(deletions).toEqual(["eq." + assignmentId]);
    }, resource);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " sees the CRM drawer reflect archiving and restoring one synthetic lead", async ({ page, baseURL }, info) => {
    test.setTimeout(65_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.route(origin + "/rest/v1/user_roles**", async (route) => {
      if (new URL(route.request().url()).searchParams.get("select") !== "user_id,role") return route.fallback();
      await route.fulfill({ json: [{ user_id: "00000000-0000-4000-8000-000000000001", role: "dream_wave_owner" }] });
    });
    const leadId = "00000000-0000-4000-8000-000000000198";
    const leadName = "Fictional independent retail lead";
    const linkedName = "Fictional linked storefront";
    const sharedFields = { priority: "normal", updated_at: "2026-12-08T14:00:00Z", created_at: "2026-12-08T12:00:00Z",
      archived_at: null, crm_contacts: [], interested_services: [] };
    const linked = { ...sharedFields, id: "synthetic-linked-account", linked_workspace_id: workspaceId,
      business_name: linkedName, stage: "qualified" };
    let lead = { ...sharedFields, id: leadId, linked_workspace_id: null, business_name: leadName, stage: "new_lead" };
    const mutations: Record<string, unknown>[] = [];
    let failed = false;
    const resource = "/rest/v1/crm_accounts";
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: [linked, lead] });
      expect(request.method()).toBe("PATCH");
      expect(new URL(request.url()).searchParams.get("id")).toBe("eq." + leadId);
      const patch = request.postDataJSON();
      if (!failed) {
        failed = true;
        return route.fulfill({ status: 503, json: { message: "Synthetic archive change unavailable" } });
      }
      mutations.push(patch);
      lead = { ...lead, ...patch };
      return route.fulfill({ status: 204 });
    });
    const path = "/crm";
    const action = recordWorkflow("overnight-crm-archive-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const account = (name: string) => page.getByRole("button", { name: new RegExp("^" + name) }).filter({ visible: true });
    await account(linkedName).click();
    const drawer = page.locator("aside").filter({ has: page.getByRole("heading", { name: linkedName, exact: true }) });
    await expect(drawer.getByRole("button", { name: "Archive", exact: true })).toBeDisabled();
    await expect(drawer.getByRole("button", { name: /delete/i })).toBeDisabled();
    expect(mutations).toHaveLength(0);
    if (device === "desktop") {
      const backdrop = page.getByRole("button", { name: "Close", exact: true }).filter({ visible: true });
      await action(backdrop, "Dismiss the open read-only linked CRM record from the backdrop", () => backdrop.click({ position: { x: 10, y: 10 } }), () =>
        expect(drawer).toHaveCount(0));
    } else {
      await drawer.getByRole("button", { name: "Close CRM record", exact: true }).click();
    }
    await account(leadName).click();
    const record = page.locator("aside").filter({ has: page.getByRole("heading", { name: leadName, exact: true }) });
    const archive = record.getByRole("button", { name: "Archive", exact: true });
    const restore = record.getByRole("button", { name: "Restore", exact: true });
    await action(archive, "Keep the existing CRM stage visible when the isolated archive request fails", () => archive.click(), async () => {
      await expect(page.getByText("Synthetic archive change unavailable", { exact: true })).toBeVisible();
      await expect(archive).toBeEnabled();
      await expect(restore).toHaveCount(0);
      expect(mutations).toHaveLength(0);
    }, resource);
    await action(archive, "Reflect the stored archive status in the open CRM record", () => archive.click(), async () => {
      await expect(restore).toBeVisible({ timeout: 6_000 });
      expect(mutations).toEqual([{ stage: "archived", archived_at: expect.any(String) }]);
    }, resource);
    await action(restore, "Restore that one lead and return the same drawer to the active state", () => restore.click(), async () => {
      await expect(archive).toBeVisible();
      expect(mutations[1]).toEqual({ stage: "new_lead", archived_at: null });
    }, resource);
    await page.reload();
    await account(leadName).click();
    await expect(archive).toBeEnabled();
    expect(mutations).toHaveLength(2);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " refreshes the social plan limit and selects either Instagram sign-in method", async ({ page, baseURL }, info) => {
    test.setTimeout(62_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const connectionId = "00000000-0000-4000-8000-000000000201";
    let connected = true;
    const otherAccounts = ["gmb", "tiktok", "youtube", "linkedin", "x", "pinterest", "threads"].map((platform) => ({
      id: "fictional-" + platform, platform, workspace_id: workspaceId, connected: true, provider: "zernio", raw: {},
    }));
    let statusReads = 0;
    const disconnections: Record<string, unknown>[] = [];
    const connectionAttempts: Record<string, unknown>[] = [];
    await isolate(page, baseURL!, async (route) => {
      const handler = Buffer.from(new URL(route.request().url()).pathname.slice("/_serverFn/".length), "base64url").toString("utf8");
      if (handler.includes("getZernioWorkspaceStatus_createServerFn_handler")) {
        expect(fromJSON(route.request().postDataJSON()).data).toEqual({ workspaceId });
        statusReads += 1;
        await route.fulfill({ json: { result: { configured: true, hasProfile: true, profileName: "Fictional social profile",
          accountLimit: 8, connectedAccounts: connected ? 8 : 7, subscription: { plan: "expanded", status: "active" } } } });
      } else if (handler.includes("disconnectZernioAccount_createServerFn_handler")) {
        disconnections.push(fromJSON(route.request().postDataJSON()).data);
        connected = false;
        await route.fulfill({ json: { result: { disconnected: true } } });
      } else if (handler.includes("createZernioConnectUrl_createServerFn_handler")) {
        const { data } = fromJSON(route.request().postDataJSON());
        connectionAttempts.push(data);
        await route.fulfill({ json: { result: { url: "/waveos-audit-only/" + data.platform + "/" + (data.instagramLoginMethod ?? "additional") } } });
      } else return false;
      return true;
    });
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.route(origin + "/rest/v1/social_connections**", async (route) => {
      expect(route.request().method()).toBe("GET");
      expect(new URL(route.request().url()).searchParams.get("workspace_id")).toBe("eq." + workspaceId);
      await route.fulfill({ json: [...otherAccounts, ...(connected ? [{ id: connectionId, workspace_id: workspaceId, connected: true,
        platform: "facebook", provider: "zernio", username: "fictional_business", display_name: "Fictional social account", raw: {} }] : [])] });
    });
    await page.addInitScript(() => {
      window.open = () => ({
        close() {},
        location: { replace(url: string) { document.documentElement.dataset.auditOauth = url; } },
      }) as unknown as Window;
    });
    const path = "/social";
    const action = recordWorkflow("overnight-social-connect-limit-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const accounts = page.getByRole("button", { name: /^Accounts(?: Connection health)?$/i });
    await action(accounts, "Open the Social connection health view", () => accounts.click(), () =>
      expect(page).toHaveURL(/\/social\?view=accounts$/));
    const limit = page.getByText(/Plan limit reached \(8\/8\)/);
    const limitInstagram = page.getByRole("button", { name: "Limit reached Instagram", exact: true });
    const direct = page.getByRole("button", { name: "Use direct Instagram login instead", exact: true });
    await expect(limit).toBeVisible();
    await expect(limitInstagram).toBeDisabled();
    await expect(direct).toBeDisabled();
    const linkedIn = page.getByRole("article").filter({ has: page.getByText("LinkedIn", { exact: true }) });
    const cap = linkedIn.getByRole("button", { name: "Account limit reached", exact: true });
    const additional = linkedIn.getByRole("button", { name: "Add another LinkedIn", exact: true });
    await expect(cap).toBeDisabled();
    expect(connectionAttempts).toHaveLength(0);
    const disconnect = page.getByRole("button", { name: "Disconnect Facebook", exact: true });
    const start = page.getByRole("button", { name: "Connect Instagram", exact: true });
    page.once("dialog", (dialog) => dialog.dismiss());
    await action(disconnect, "Cancel without disconnecting the synthetic Facebook account", () => disconnect.click(), async () => {
      expect(disconnections).toHaveLength(0);
      await expect(limit).toBeVisible();
    });
    page.once("dialog", (dialog) => dialog.accept());
    await action(disconnect, "After an isolated disconnect, refresh plan usage and re-enable both Instagram methods", () => disconnect.click(), async () => {
      await expect(disconnect).toHaveCount(0);
      await expect(limit).toHaveCount(0, { timeout: 6_000 });
      await expect(start).toBeEnabled();
      await expect(direct).toBeEnabled();
      await expect(additional).toBeEnabled();
      expect(disconnections).toEqual([{ workspaceId, platform: "facebook", connectionId }]);
      expect(statusReads).toBeGreaterThanOrEqual(2);
    }, "disconnectZernioAccount");
    for (const [button, method] of [[start, "facebook_login"], [direct, "instagram_login"]] as const) {
      await action(button, "Pass " + method + " for the selected Instagram connection button", () => button.click(), async () => {
        await expect(page.locator("html")).toHaveAttribute("data-audit-oauth", "/waveos-audit-only/instagram/" + method);
        expect(connectionAttempts.at(-1)).toEqual({ workspaceId, platform: "instagram", additional: false, instagramLoginMethod: method });
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem("waveos:pending-social-oauth")!))).toEqual({
          workspaceId, platform: "instagram", startedAt: expect.any(Number),
        });
      }, "createZernioConnectUrl");
    }
    await action(additional, "Request a second LinkedIn account only after the isolated quota frees a slot", () => additional.click(), async () => {
      await expect(page.locator("html")).toHaveAttribute("data-audit-oauth", "/waveos-audit-only/linkedin/additional");
      expect(connectionAttempts.at(-1)).toMatchObject({ workspaceId, platform: "linkedin", additional: true });
    }, "createZernioConnectUrl");
    expect(connectionAttempts).toHaveLength(3);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " retries an isolated SEO plan and opens its evidence and limitations", async ({ page, baseURL }, info) => {
    test.setTimeout(58_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const host = "fictional-workshop.example.invalid";
    const website = "https://" + host + "/";
    const evidenceUrl = new URL("/waveos-audit-seo-reference", baseURL).href;
    const summary = "The fictional Workshop page lacks a location in the title.";
    const limitation = "No search ranking or private analytics data was checked.";
    const step = "Put the fictional service area into the Workshop page title.";
    const calls: Record<string, unknown>[] = [];
    await isolate(page, baseURL!, async (route) => {
      const handler = Buffer.from(new URL(route.request().url()).pathname.slice("/_serverFn/".length), "base64url").toString("utf8");
      if (!handler.includes("analyzeSeoGrowth_createServerFn_handler")) return false;
      calls.push(fromJSON(route.request().postDataJSON()).data);
      if (calls.length === 1) {
        await route.fulfill({ status: 503, body: "Synthetic SEO service offline" });
        return true;
      }
      await route.fulfill({ json: { result: { website, summary, quickWins: ["Improve the title", "Clarify the location", "Check the heading", "Fourth result stays in details"],
        methodology: "The fixture provides a summary and one page reference.", limitations: [limitation],
        actions: [{ title: "Improve the Workshop page title", priority: "high", why: "Visitors should know the fictional service area.", steps: [step], sources: [evidenceUrl] }] } } });
      return true;
    });
    await useFixture(page, "owner", { controlAuditRecords: true });
    await page.context().route(evidenceUrl, (route) => route.fulfill({ contentType: "text/html",
      body: "<h1>Isolated SEO reference</h1>" }));
    const path = "/analytics";
    const action = recordWorkflow("overnight-seo-plan-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const seo = page.getByRole("button", { name: "SEO Growth", exact: true });
    const title = page.getByRole("heading", { name: "What should I improve next?", exact: true });
    await action(seo, "Open the SEO Growth panel from Analytics", () => seo.click(), () => expect(title).toBeVisible());
    const build = page.getByRole("button", { name: "Build SEO plan", exact: true });
    const urlField = page.getByPlaceholder("yourbusiness.com");
    await expect(build).toBeDisabled();
    await action(urlField, "Retain the fictional domain after an isolated keyboard request fails", async () => {
      await urlField.fill(host);
      await urlField.press("Enter");
    }, async () => {
      await expect.poll(() => calls.length).toBe(1);
      await expect(build).toBeEnabled();
      await expect(urlField).toHaveValue(host);
      await expect(page.getByRole("heading", { name: "What WaveOS noticed", exact: true })).toHaveCount(0);
    }, "analyzeSeoGrowth");
    await action(build, "Show the normalized website and the synthetic result after retry", () => build.click(), async () => {
      await expect(page.getByText(summary, { exact: true })).toBeVisible();
      await expect(urlField).toHaveValue(website);
      await expect(page.getByText("Improve the title", { exact: true })).toBeVisible();
      await expect(page.getByText("Fourth result stays in details", { exact: true })).toHaveCount(0);
      expect(calls).toEqual(Array(2).fill({ workspaceId, website: host }));
    }, "analyzeSeoGrowth");
    const details = page.locator("summary").filter({ hasText: "Improve the Workshop page title" });
    const source = page.getByRole("link", { name: "Source 1", exact: true });
    await expect(page.getByText(step, { exact: true })).toBeHidden();
    await action(details, "Expand the selected action to see the actual improvement and reference", () => details.click(), async () => {
      await expect(page.getByText(step, { exact: true })).toBeVisible();
      await expect(source).toHaveAttribute("href", evidenceUrl);
    });
    await action(source, "Open the isolated evidence in a separate tab", async () => {
      const [newTab] = await Promise.all([page.waitForEvent("popup"), source.click()]);
      await expect(newTab).toHaveURL(evidenceUrl);
      await expect(newTab.getByRole("heading", { name: "Isolated SEO reference", exact: true })).toBeVisible();
      await newTab.close();
    }, () => expect(title).toBeVisible());
    const method = page.locator("summary").filter({ hasText: "How WaveOS checked this" });
    await action(method, "Expand analysis limitations separately from the action plan", () => method.click(), () =>
      expect(page.getByText(limitation, { exact: true })).toBeVisible());
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Crew " + device + " publishes and shares the same isolated storyboard through both controls", async ({ page, baseURL }, info) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-crew", { controlAuditRecords: true });
    const boardId = "00000000-0000-4000-8000-000000000203";
    const token = "fictional-board-sharing-token";
    const name = "Fictional production storyboard";
    const url = new URL("/storyboard/" + token, baseURL).href;
    const resource = "/rest/v1/production_vision_boards";
    const scene = { id: "fictional-scene", sceneNumber: "1", sceneTitle: "Synthetic workshop setup",
      description: "Fictional first scene", location: "Demo studio", image: null, shotDescription: "A wide shot" };
    let board: Record<string, unknown> = { id: boardId, project_name: name, pages: [scene], status: "draft",
      public_token: token, published_at: null, updated_at: "2026-12-08T12:00:00Z" };
    const writes: Record<string, unknown>[] = [];
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      const id = new URL(request.url()).searchParams.get("id");
      if (request.method() === "GET") return route.fulfill({ json: id ? board : [board] });
      expect(request.method()).toBe("PATCH");
      expect(id).toBe("eq." + boardId);
      const patch = request.postDataJSON();
      writes.push(patch);
      if (writes.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic publish unavailable" } });
      board = { ...board, ...patch };
      return route.fulfill({ json: { id: boardId, public_token: token, status: board.status } });
    });
    const readBoard = "/rest/v1/rpc/get_public_vision_board";
    const reads: unknown[] = [];
    await page.context().route(origin + readBoard, async (route) => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const body = route.request().postDataJSON();
      reads.push(body);
      const { project_name, pages, published_at } = board;
      await route.fulfill({ headers, json: board.status === "published" && body._public_token === token ? [{ project_name, pages, published_at }] : [] });
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { configurable: true, value: async (value: object) => {
        const root = document.documentElement;
        root.dataset.auditBoardShared = JSON.stringify(value);
        if (root.dataset.shareMode === "cancel") throw new DOMException("Fixture native cancellation", "AbortError");
        if (root.dataset.shareMode === "denied") throw new DOMException("Fixture native share denied", "NotAllowedError");
      } });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => {
        const root = document.documentElement;
        if (root.dataset.clipboardMode === "denied") throw new DOMException("Fixture clipboard denied", "NotAllowedError");
        root.dataset.auditBoardClipboard = value;
      } } });
    });
    const path = "/vision-board/" + boardId;
    const library = recordWorkflow("overnight-vision-board-links-" + device + "-" + info.project.name, "staff-crew", device, "/vision-board");
    await page.goto("/vision-board");
    const edit = page.getByRole("link", { name: "Edit board", exact: true });
    await expect(page.getByRole("button", { name: "View board unavailable until published", exact: true })).toBeDisabled();
    await library(edit, "Reopen this draft from the production storyboard library", () => edit.click(), () =>
      expect(page).toHaveURL(path));
    const action = recordWorkflow("overnight-vision-board-sharing-" + device + "-" + info.project.name, "staff-crew", device, path);
    const publish = page.getByRole("button", { name: "Publish", exact: true });
    const footerPublish = page.getByRole("button", { name: "Publish link", exact: true });
    const shares = page.getByRole("button", { name: "Share", exact: true });
    const publicLink = page.getByRole("link", { name: url, exact: true });
    await expect(shares.first()).toBeDisabled();
    await expect(shares.last()).toBeDisabled();
    await action(publish, "Keep the draft private when the isolated publish write fails", () => publish.click(), async () => {
      await expect(page.getByText("Synthetic publish unavailable", { exact: true })).toBeVisible();
      await expect(publicLink).toHaveCount(0);
      await expect(shares.first()).toBeDisabled();
      expect(board.status).toBe("draft");
    }, resource);
    await action(footerPublish, "Publish one existing board and enable both sharing controls", () => footerPublish.click(), async () => {
      await expect(publicLink).toHaveAttribute("href", url);
      await expect(shares.first()).toBeEnabled();
      await expect(shares.last()).toBeEnabled();
      expect(writes.at(-1)).toMatchObject({ project_name: name, status: "published", published_at: expect.any(String), pages: [scene] });
    }, resource);
    const root = page.locator("html");
    await root.evaluate((node: HTMLElement) => { node.dataset.shareMode = "cancel"; });
    await action(shares.first(), "Handle cancellation without copying or changing the published board", () => shares.first().click(), async () => {
      await expect(root).toHaveAttribute("data-audit-board-shared", JSON.stringify({ title: name, text: name + " storyboard", url }));
      await expect(shares.first()).toBeEnabled();
      await expect(root).not.toHaveAttribute("data-audit-board-clipboard", url);
      expect(writes).toHaveLength(2);
    });
    await root.evaluate((node: HTMLElement) => { node.dataset.shareMode = "denied"; });
    await action(shares.last(), "Copy the same published link if the simulated native share fails", () => shares.last().click(), async () => {
      await expect(root).toHaveAttribute("data-audit-board-clipboard", url);
      await expect(page.getByText("Published link copied", { exact: true })).toBeVisible();
      expect(writes).toHaveLength(2);
    });
    await root.evaluate((node: HTMLElement) => { node.dataset.clipboardMode = "denied"; });
    await action(shares.first(), "Keep the exact link usable when both sharing and clipboard fail", () => shares.first().click(), async () => {
      await expect(page.getByText("Sharing is unavailable. Open the published link to copy it.", { exact: true })).toBeVisible();
      await expect(publicLink).toHaveAttribute("href", url);
      await expect(shares.first()).toBeEnabled();
    });
    const open = async (link: Locator) => {
      const priorReadCount = reads.length;
      const [tab] = await Promise.all([page.waitForEvent("popup"), link.click()]);
      await expect(tab).toHaveURL(url);
      await expect(tab.getByRole("heading", { name, exact: true })).toBeVisible();
      await expect(tab.getByRole("heading", { name: scene.sceneTitle, exact: true })).toBeVisible();
      await expect(tab.getByRole("button", { name: "Save draft", exact: true })).toHaveCount(0);
      const linkReads = reads.slice(priorReadCount);
      expect(linkReads.length).toBeGreaterThan(0);
      expect(linkReads.every((value) => JSON.stringify(value) === JSON.stringify({ _public_token: token }))).toBe(true);
      await tab.close();
    };
    await action(publicLink, "Open the matching read-only storyboard from its editor", () => open(publicLink), () =>
      expect(page).toHaveURL(path), readBoard);
    await page.goto("/vision-board");
    const view = page.getByRole("link", { name: "View " + name + " published board", exact: true });
    await library(view, "Open the same storyboard from the library’s published control", () => open(view), async () => {
      expect(writes).toHaveLength(2);
    }, readBoard);
  });
}

for (const role of ["owner", "client"] as const) {
  for (const device of ["desktop", "phone"] as const) {
    test(role + " " + device + " saves a scoped approval comment after fixture read and write failures", async ({ page, baseURL }, info) => {
      test.setTimeout(72_000);
      await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
      await isolate(page, baseURL!);
      await useFixture(page, role, { controlAuditRecords: true });
      const firstTitle = "Fictional approval with comments";
      const secondTitle = "Fictional approval with no comments";
      const today = "2026-12-08T14:00:00Z";
      const content = [[contentId, firstTitle], [auditDraftId, secondTitle]].map(([id, title]) => ({
        id, title, workspace_id: workspaceId, status: "in_review", primary_caption: "Synthetic approval content",
        created_at: today, updated_at: today, media_asset_ids: [], metadata: {},
      }));
      await page.route(origin + "/rest/v1/content_items**", async (route) => {
        expect(route.request().method()).toBe("GET");
        await route.fulfill({ json: content });
      });
      const resource = "/rest/v1/comments";
      const existing = "Fictional reviewer asked for a tighter crop.";
      const draft = "Use the close-up in the synthetic example.";
      let readable = false;
      const writes: Record<string, unknown>[] = [];
      const comments = [{ content_item_id: contentId, author_id: userId, workspace_id: workspaceId, id: "fictional-comment-previous",
        body: existing, created_at: today }];
      await page.route(origin + resource + "**", async (route) => {
        const request = route.request();
        if (request.method() === "GET") {
          const id = new URL(request.url()).searchParams.get("content_item_id");
          if (id === "eq." + contentId && !readable) return route.fulfill({ status: 400, json: { message: "Synthetic comments unavailable" } });
          return route.fulfill({ json: comments.filter((comment) => "eq." + comment.content_item_id === id) });
        }
        expect(request.method()).toBe("POST");
        const payload = request.postDataJSON();
        writes.push(payload);
        if (writes.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic comment write failed" } });
        comments.push({ ...payload, id: "fictional-comment-retry", created_at: today });
        return route.fulfill({ status: 201 });
      });
      const path = "/approvals";
      const action = recordWorkflow("overnight-approval-comment-" + role + "-" + device + "-" + info.project.name, role, device, path);
      await page.goto(path);
      const card = (title: string) => page.getByRole("button", { name: new RegExp("^" + title) });
      await card(firstTitle).click();
      const retry = page.getByRole("button", { name: "Comments couldn’t load. Try again", exact: true });
      await expect(retry).toBeVisible({ timeout: 18_000 });
      await action(retry, "Retry loading the scoped comments without changing the selected approval", async () => {
        readable = true;
        await retry.click();
      }, async () => {
        await expect(page.getByText(existing, { exact: true })).toBeVisible();
        await expect(page.getByRole("heading", { name: firstTitle, exact: true })).toBeVisible();
      }, resource);
      const input = page.getByRole("textbox", { name: "Add a comment", exact: true });
      const post = page.getByRole("button", { name: "Post", exact: true });
      await input.fill("   ");
      await expect(post).toBeDisabled();
      await action(input, "Keep the typed comment after the first isolated write fails", async () => {
        await input.fill(" " + draft + " ");
        await input.press("Enter");
      }, async () => {
        await expect(page.getByText("The comment couldn’t be posted. Try again.", { exact: true })).toBeVisible();
        await expect(input).toHaveValue(" " + draft + " ");
        await expect(post).toBeEnabled();
        expect(comments).toHaveLength(1);
      }, resource);
      await action(post, "Save one trimmed comment on the original approval and clear its input", () => post.click(), async () => {
        await expect(page.getByText(draft, { exact: true })).toBeVisible();
        await expect(input).toHaveValue("");
        await expect(post).toBeDisabled();
        expect(writes).toEqual(Array(2).fill({ content_item_id: contentId, workspace_id: workspaceId, author_id: userId, body: draft }));
        expect(comments).toHaveLength(2);
      }, resource);
      const back = page.getByRole("button", { name: "Back to approvals", exact: true });
      if (device === "phone") await back.click();
      await card(secondTitle).click();
      await expect(page.getByText("No comments yet.", { exact: true })).toBeVisible();
      await expect(page.getByText(draft, { exact: true })).toHaveCount(0);
      await page.reload();
      await card(firstTitle).click();
      await expect(page.getByText(draft, { exact: true })).toHaveCount(1);
    });
  }
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " archives restores and pauses a synthetic client from the Clients list", async ({ page, baseURL }, info) => {
    test.setTimeout(67_000);
    page.setDefaultTimeout(12_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const id = "00000000-0000-4000-8000-000000000204";
    const name = "Fictional Coastline Client";
    const slug = "fictional-coastline-client";
    const resource = "/rest/v1/workspaces";
    let record = { id, name, client_name: name, business_name: name, slug, industry: 'Travel, "Workshops"',
      timezone: "America/New_York", is_demo: false, status: "active", access_tier: "retainer_full",
      account_status: "active", data_source: "client_data", feature_overrides: {}, is_archived: false,
      created_at: "2026-12-08T12:00:00Z" };
    const changes: Record<string, unknown>[] = [];
    await page.route(origin + resource + "**", async (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      if (request.method() === "GET" && query.get("select")?.includes("last_activity_at")) return route.fulfill({ json: [record] });
      if (request.method() !== "PATCH" || query.get("id") !== "eq." + id) return route.fallback();
      const patch = request.postDataJSON();
      changes.push(patch);
      record = { ...record, ...patch };
      return route.fulfill({ status: 204 });
    });
    await page.addInitScript(() => {
      const blobs = new Map<string, Blob>();
      const create = URL.createObjectURL;
      URL.createObjectURL = (blob) => {
        const url = create(blob);
        if (blob instanceof Blob && blob.type.startsWith("text/csv")) blobs.set(url, blob);
        return url;
      };
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        const blob = blobs.get(this.href);
        if (!blob || !this.download) return click.call(this);
        void blob.text().then((text) => {
          document.documentElement.dataset.clientAuditCsv = text;
          document.documentElement.dataset.clientAuditFilename = this.download;
        });
      };
    });
    const path = "/clients";
    const action = recordWorkflow("overnight-client-access-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const card = page.getByRole("button", { name: "Open " + name + " profile", exact: true });
    const dialog = page.getByRole("dialog").filter({ has: page.getByRole("navigation", { name: "Client actions", exact: true }) });
    await card.click();
    const exporter = dialog.getByRole("button", { name: "Export summary", exact: true });
    await action(exporter, "Export the selected fictional account summary and preserve quoted CSV fields", () => exporter.click(), async () => {
      const root = page.locator("html");
      await expect(root).toHaveAttribute("data-client-audit-filename", slug + "-account-summary.csv");
      await expect(root).toHaveAttribute("data-client-audit-csv", /"Industry","Travel, ""Workshops"""/);
      const csv = await root.getAttribute("data-client-audit-csv");
      expect(csv).toContain('"Client","' + name + '"');
      expect(csv).toContain('"Account status","active"');
      expect(changes).toHaveLength(0);
    });
    const access = dialog.getByRole("button", { name: /^access$/i });
    await access.click();
    const archive = dialog.getByRole("button", { name: "Archive", exact: true });
    const restore = dialog.getByRole("button", { name: "Restore", exact: true });
    const pause = dialog.getByRole("button", { name: "Pause workspace", exact: true });
    page.once("dialog", (prompt) => prompt.dismiss());
    await action(archive, "Dismiss the archive prompt without changing the synthetic client", () => archive.click(), async () => {
      await expect(pause).toBeEnabled();
      expect(changes).toHaveLength(0);
    });
    page.once("dialog", (prompt) => prompt.accept());
    await action(archive, "Archive the selected client and update controls in the open drawer", () => archive.click(), async () => {
      await expect(restore).toBeEnabled();
      await expect(pause).toHaveCount(0);
      expect(changes).toEqual([{ status: "archived", is_archived: true }]);
    }, resource);
    await action(restore, "Restore the same workspace without changing the separate account status", () => restore.click(), async () => {
      await expect(pause).toBeEnabled();
      expect(changes.at(-1)).toEqual({ status: "active", is_archived: false });
      expect(record.account_status).toBe("active");
    }, resource);
    await action(pause, "Pause the same workspace and update its open controls", () => pause.click(), async () => {
      await expect(pause).toHaveCount(0);
      expect(changes.at(-1)).toEqual({ status: "paused", is_archived: false });
      expect(changes).toHaveLength(3);
    }, resource);
    await page.reload();
    await card.click();
    await access.click();
    await expect(pause).toHaveCount(0);
    await expect(archive).toBeEnabled();
    expect(changes).toHaveLength(3);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " manages a synthetic OS account and recovers safely from rejected actions", async ({ page, baseURL }, info) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const id = "00000000-0000-4000-8000-000000000205";
    const originalEmail = "fictional-os-original@example.invalid";
    const nextEmail = "fictional-os-updated@example.invalid";
    const account = { id, firstName: "Fictional", lastName: "Subscriber", email: originalEmail,
      createdAt: "2026-12-08T12:00:00Z", paymentsEnabled: false, plan: "full", planStatus: "active",
      connectedAccounts: 1, remainingAccounts: 3, accountLimit: 4 };
    const bystander = { ...account, id: "fixture-os-bystander", firstName: "Separate", email: "separate-os@example.invalid" };
    let deleted = false;
    const calls: Record<string, unknown>[] = [];
    await isolate(page, baseURL!, async (route) => {
      const handler = Buffer.from(new URL(route.request().url()).pathname.slice("/_serverFn/".length), "base64url").toString("utf8");
      const match = handler.match(/(listOsAccounts|sendOsAccountPasswordReset|setOsAccountPayments|updateOsAccount|deleteOsAccount)_createServerFn_handler/);
      if (!match) return false;
      const operation = match[1];
      const { data } = fromJSON(route.request().postDataJSON());
      if (operation === "listOsAccounts") {
        const accounts = deleted ? [bystander] : [account, bystander];
        await route.fulfill({ json: { result: { accounts, total: accounts.length } } });
        return true;
      }
      expect(data.userId).toBe(id);
      calls.push({ operation, ...data });
      if (operation === "sendOsAccountPasswordReset" && calls.length === 1) {
        await route.fulfill({ status: 503, body: "Synthetic mail provider unavailable" });
        return true;
      }
      if (operation === "setOsAccountPayments") account.paymentsEnabled = data.enabled;
      if (operation === "updateOsAccount") Object.assign(account, { firstName: data.firstName, lastName: data.lastName, email: data.email });
      if (operation === "deleteOsAccount") {
        expect(data.confirmEmail).toBe(nextEmail);
        deleted = true;
      }
      await route.fulfill({ json: { result: { updated: true } } });
      return true;
    });
    await useFixture(page, "owner", { controlAuditRecords: true });
    const path = "/os-data";
    const action = recordWorkflow("overnight-owner-os-account-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const row = page.getByRole("article").filter({ has: page.getByText(originalEmail, { exact: true }) });
    const button = (name: string) => row.getByRole("button", { name, exact: true });
    const reset = button("Send password reset");
    await action(reset, "Surface an isolated email failure without recording a success", () => reset.click(), async () => {
      await expect(page.getByText("Could not send a password reset.", { exact: true })).toBeVisible();
      await expect(page.getByText("Secure password-reset email sent.", { exact: true })).toHaveCount(0);
      await expect(reset).toBeEnabled();
      expect(calls).toEqual([{ operation: "sendOsAccountPasswordReset", userId: id }]);
    }, "sendOsAccountPasswordReset");
    await action(reset, "Retry the reset through the isolated response for that one fixture user", () => reset.click(), async () => {
      await expect(page.getByText("Secure password-reset email sent.", { exact: true })).toBeVisible();
      expect(calls[1]).toEqual({ operation: "sendOsAccountPasswordReset", userId: id });
    }, "sendOsAccountPasswordReset");
    const flag = button("Turn admin payment flag on");
    page.once("dialog", (dialog) => dialog.dismiss());
    await action(flag, "Cancel the administrative payment flag confirmation", () => flag.click(), () => {
      expect(calls).toHaveLength(2);
    });
    page.once("dialog", (dialog) => dialog.accept());
    await action(flag, "Change only the fixture profile flag while preserving billing status", () => flag.click(), async () => {
      await expect(row.getByText("Admin payment flag: on", { exact: true })).toBeVisible();
      await expect(row.getByText(/Stripe status: Active/i)).toBeVisible();
      expect(calls[2]).toEqual({ operation: "setOsAccountPayments", userId: id, enabled: true });
      expect(account.planStatus).toBe("active");
    }, "setOsAccountPayments");
    const edit = button("Edit details");
    const values = ["Fictional", "Updated", nextEmail];
    async function enterEdits() {
      const prompts: string[] = [];
      const response = async (dialog: import("@playwright/test").Dialog) => {
        prompts.push(dialog.message());
        await dialog.accept(values[prompts.length - 1]);
      };
      page.on("dialog", response);
      try { await edit.click(); } finally { page.off("dialog", response); }
      expect(prompts).toEqual(["First name", "Last name", "Email"]);
    }
    const updated = page.getByRole("article").filter({ has: page.getByText(nextEmail, { exact: true }) });
    await action(edit, "Apply name and email changes to the same fixture account", enterEdits, async () => {
      await expect(updated.getByText("Fictional Updated", { exact: true })).toBeVisible();
      expect(calls[3]).toEqual({ operation: "updateOsAccount", userId: id, firstName: "Fictional", lastName: "Updated", email: nextEmail });
    }, "updateOsAccount");
    await page.reload();
    await expect(updated.getByText("Admin payment flag: on", { exact: true })).toBeVisible();
    const remove = updated.getByRole("button", { name: "Delete account", exact: true });
    page.once("dialog", (dialog) => dialog.accept("different-address@example.invalid"));
    await action(remove, "Reject a mismatched synthetic account confirmation without making a server request", () => remove.click(), async () => {
      await expect(page.getByText("Enter the account email to confirm deletion.", { exact: true })).toBeVisible();
      await expect(updated).toBeVisible();
      expect(calls).toHaveLength(4);
    });
    page.once("dialog", (dialog) => dialog.accept(nextEmail));
    await action(remove, "Remove only the confirmed synthetic record and leave its fixture neighbor", () => remove.click(), async () => {
      await expect(updated).toHaveCount(0);
      await expect(page.getByText(bystander.email, { exact: true })).toBeVisible();
      expect(calls[4]).toEqual({ operation: "deleteOsAccount", userId: id, confirmEmail: nextEmail });
    }, "deleteOsAccount");
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " retries exact published-copy analytics and opens its simulated source", async ({ page, baseURL }, info) => {
    test.setTimeout(80_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    const path = "/social?view=live";
    const networkUrl = new URL("/waveos-test-network-post", baseURL).href;
    const payload = liveLibraryFixture();
    const original = { ...payload.posts[0], url: networkUrl };
    const unmatchable = { ...original, key: "synthetic-post-without-id", caption: "Synthetic published copy without an ID",
      platformPostId: null, latePostId: "synthetic-other-post", url: null, publishedAt: "2026-12-02T12:00:00Z" };
    const response = { ...payload, posts: [original, unmatchable] };
    const metric: SocialMetricObservation = { workspaceId, provider: "zernio", platform: "facebook", providerAccountId: original.accountId,
      providerPostId: original.platformPostId, contentType: "post", metricKey: "reach", value: 385, availability: "available",
      granularity: "lifetime", windowStart: "2026-12-01", windowEnd: "2026-12-08",
      capturedAt: "2026-12-08T12:00:00Z", sourceReference: "Fictional published-copy analytics fixture", calculationVersion: "fixture" };
    let available = false;
    let storageReady = true;
    let hasObservations = true;
    const reads: Record<string, unknown>[] = [];
    await isolate(page, baseURL!, async (route) => {
      const handler = Buffer.from(new URL(route.request().url()).pathname.slice("/_serverFn/".length), "base64url").toString("utf8");
      if (handler.includes("listLivePosts_createServerFn_handler")) {
        await route.fulfill({ json: { result: response } });
        return true;
      }
      if (!handler.includes("getSocialPerformance_createServerFn_handler")) return false;
      const { data } = fromJSON(route.request().postDataJSON());
      reads.push(data);
      if (!available) {
        await route.fulfill({ status: 503, body: "Fictional history unavailable" });
        return true;
      }
      const current = buildSocialPerformance({ observations: hasObservations ? [
        metric, { ...metric, metricKey: "likes", value: 0 },
        { ...metric, providerPostId: "fictional-unrelated-copy", value: 997 },
      ] : [], days: data.days, endDate: "2026-12-08", filters: data, backfillRuns: [], leads: [] });
      await route.fulfill({ json: { result: { current, storageReady } } });
      return true;
    });
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    await page.context().route(networkUrl, (route) => route.fulfill({
      contentType: "text/html; charset=utf-8", body: "<h1>Isolated original provider post</h1>",
    }));
    const action = recordWorkflow("overnight-published-copy-analytics-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const cards = page.getByRole("button", { name: /Open Facebook post/ });
    const cardFor = (caption: string) => cards.filter({ hasText: caption });
    await cardFor(original.caption).filter({ hasNotText: "without an ID" }).click();
    const dialog = page.getByRole("dialog", { name: "Facebook · " + auditLiveAccount });
    const summary = dialog.locator("summary").filter({ hasText: "Performance details" });
    const retry = dialog.getByRole("button", { name: "Retry performance", exact: true });
    await action(summary, "Expand the specific published post’s history and report a failed read", () => summary.click(), async () => {
      await expect(retry).toBeVisible({ timeout: 15_000 });
      await expect(summary.locator("..")).toHaveAttribute("open", "");
      expect(reads.length).toBeGreaterThan(0);
    });
    const value = (label: string) => dialog.locator("dt").filter({ hasText: new RegExp("^" + label + "$") }).locator("xpath=following-sibling::dd");
    await action(retry, "Retry and display the correct provider copy, including its reported zero", async () => {
      available = true;
      await retry.click();
    }, async () => {
      await expect(value("Reach")).toHaveText("385");
      await expect(value("Likes")).toHaveText("0");
      await expect(value("Link clicks")).toHaveText("not reported");
      await expect(dialog.getByText("997", { exact: true })).toHaveCount(0);
      expect(reads.every((query) => query.workspaceId === workspaceId && query.accountId === original.accountId &&
        query.platform === "facebook" && query.days === 365)).toBe(true);
    }, "getSocialPerformance");
    const open = async (link: Locator) => {
      const [tab] = await Promise.all([page.waitForEvent("popup"), link.click()]);
      await expect(tab.getByRole("heading", { name: "Isolated original provider post", exact: true })).toBeVisible();
      await expect(tab).toHaveURL(networkUrl);
      await tab.close();
    };
    for (const name of ["View on network", "Open on Facebook"]) {
      const link = dialog.getByRole("link", { name, exact: true });
      await action(link, "Follow the exact isolated source from " + name, () => open(link), () =>
        expect(dialog).toBeVisible(), "synthetic network page");
    }
    await dialog.getByRole("button", { name: "Close post", exact: true }).click();
    const previousReads = reads.length;
    await cardFor(unmatchable.caption).click();
    await summary.click();
    await expect(dialog.getByText(/The network didn't report a post ID/)).toBeVisible();
    await expect(dialog.getByRole("link", { name: "View on network", exact: true })).toHaveCount(0);
    expect(reads).toHaveLength(previousReads);

    hasObservations = false;
    for (const ready of [false, true]) {
      storageReady = ready;
      await page.reload();
      await cardFor(original.caption).filter({ hasNotText: "without an ID" }).click();
      await summary.click();
      const state = ready ? "No provider numbers have been stored for this copy yet." : "Stored post analytics are not available in this workspace yet.";
      await expect(dialog.getByText(state, { exact: !ready })).toBeVisible();
      await expect(value("Reach")).toHaveCount(0);
    }
  });
}

for (const role of ["owner", "staff-sales"] as const) {
  for (const device of ["desktop", "phone"] as const) {
    test(role + " " + device + " filters the synthetic price list with role-scoped editing", async ({ page, baseURL }, info) => {
      test.setTimeout(69_000);
      await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
      await isolate(page, baseURL!);
      await useFixture(page, role, { controlAuditRecords: true });
      const id = "00000000-0000-4000-8000-000000000206";
      const hourlyTitle = "Fictional aerial filming";
      const packageTitle = "Fictional subscription bundle";
      const retiredTitle = "Fictional retired event service";
      const hourly = { id, name: hourlyTitle, category: "Production", description: "Synthetic aerial workshop",
        item_type: "service", pricing_type: "hourly", price_cents: 12000, price_display: "$120.00/hour",
        monthly_price_cents: null, annual_price_cents: null, minimum_price_cents: null, maximum_price_cents: null,
        quantity_default: 1, active: true, unit: "hour", document_templates: null };
      const bundle = { ...hourly, id: "fictional-bundle-catalog-id", name: packageTitle, category: "Marketing", description: "Fictional bundle",
        item_type: "package", pricing_type: "monthly_or_annual", price_cents: null, price_display: null,
        monthly_price_cents: 49000, annual_price_cents: 499000, unit: null, document_templates: { id: "fixture-agreement", name: "Fictional plan agreement", version: 2 } };
      const retired = { ...hourly, id: "fictional-retired-catalog-id", name: retiredTitle, active: false };
      const resource = "/rest/v1/catalog_items";
      const writes: Record<string, unknown>[] = [];
      await page.route(origin + resource + "**", async (route) => {
        const request = route.request();
        const params = new URL(request.url()).searchParams;
        if (request.method() === "GET") {
          const items = [hourly, bundle, retired];
          return route.fulfill({ json: params.get("active") === "eq.true" ? items.filter((item) => item.active) : items });
        }
        expect(role).toBe("owner");
        expect(request.method()).toBe("PATCH");
        expect(params.get("id")).toBe("eq." + id);
        const patch = request.postDataJSON();
        writes.push(patch);
        if (writes.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic price edit unavailable" } });
        Object.assign(hourly, patch);
        return route.fulfill({ status: 204 });
      });
      const path = "/catalog";
      const action = recordWorkflow("overnight-price-catalog-" + role + "-" + device + "-" + info.project.name, role, device, path);
      await page.goto(path);
      if (role === "staff-sales") {
        await expect(page).toHaveURL(/\/home$/);
        await expect(page.getByRole("heading", { name: "Services & Pricing", exact: true })).toHaveCount(0);
        expect(writes).toHaveLength(0);
        return;
      }
      await expect(page.getByRole("heading", { name: "Services & Pricing", exact: true })).toBeVisible();
      const item = (title: string) => page.getByRole("listitem").filter({ has: page.getByText(title, { exact: true }) });
      const priceItem = item(hourlyTitle);
      const bundleItem = item(packageTitle);
      const category = page.getByRole("combobox", { name: "Filter by category", exact: true });
      const kind = page.getByRole("combobox", { name: "Filter by type", exact: true });
      const pricing = page.getByRole("combobox", { name: "Filter by pricing", exact: true });
      const search = page.getByRole("searchbox", { name: "Search the price list", exact: true });
      const showRetired = page.getByRole("checkbox", { name: "Show retired items", exact: true });
      await expect(bundleItem.getByText("$490.00/month or $4,990.00/year", { exact: true })).toBeVisible();
      await expect(bundleItem.getByText(/Agreement: Fictional plan agreement/)).toBeVisible();
      await action(category, "Filter down to the exact fictional production category", () => category.selectOption("Production"), async () => {
        await expect(priceItem).toBeVisible();
        await expect(bundleItem).toHaveCount(0);
      });
      await action(kind, "Combine the current category and package type to show an actual empty result", () => kind.selectOption("package"), () =>
        expect(page.getByText("No items match these filters.", { exact: true })).toBeVisible());
      await category.selectOption("all");
      await kind.selectOption("all");
      await action(pricing, "Keep only hourly items", () => pricing.selectOption("hourly"), async () => {
        await expect(priceItem).toBeVisible();
        await expect(bundleItem).toHaveCount(0);
      });
      await action(search, "Search an exact term through the price list descriptions", () => search.fill("aerial workshop"), () =>
        expect(priceItem).toBeVisible());
      await search.clear();
      await action(showRetired, "Include a retired synthetic item in the current price filter", () => showRetired.check(), () =>
        expect(item(retiredTitle).getByText("retired", { exact: true })).toBeVisible(), resource);
      await showRetired.uncheck();
      await expect(item(retiredTitle)).toHaveCount(0);
      const edit = priceItem.getByRole("button", { name: "Edit", exact: true });
      const editor = page.locator("form").filter({ hasText: "Editing " + hourlyTitle });
      const price = editor.getByRole("textbox", { name: "Price", exact: true });
      const save = editor.getByRole("button", { name: "Save changes", exact: true });
      const description = editor.getByPlaceholder("What is included");
      const cancel = editor.getByRole("button", { name: "Cancel", exact: true });
      await action(edit, "Open the exact price entry as an Owner", () => edit.click(), () =>
        expect(price).toHaveValue("120.00"));
      await action(description, "Edit a private description in the unsaved form", () => description.fill("Uncommitted synthetic notes"), () =>
        expect(description).toHaveValue("Uncommitted synthetic notes"));
      await action(cancel, "Cancel without modifying price or description", () => cancel.click(), async () => {
        await expect(editor).toHaveCount(0);
        await expect(priceItem.getByText("Synthetic aerial workshop", { exact: true })).toBeVisible();
        expect(writes).toHaveLength(0);
      });
      await edit.click();
      await action(price, "Populate a different whole-cent price", () => price.fill("187.25"), () => expect(price).toHaveValue("187.25"));
      await action(save, "Keep the amount entered after a rejected synthetic write", () => save.click(), async () => {
        await expect(page.getByText("Synthetic price edit unavailable", { exact: true })).toBeVisible();
        await expect(price).toHaveValue("187.25");
        expect(hourly.price_cents).toBe(12000);
      }, resource);
      await action(save, "Save and display the new cents even when the row had an imported price label", () => save.click(), async () => {
        await expect(editor).toHaveCount(0);
        await expect(priceItem.getByText("$187.25/hour", { exact: true })).toBeVisible();
        expect(writes).toHaveLength(2);
        expect(writes[1]).toMatchObject({ price_cents: 18725, price_display: null });
      }, resource);
      await page.reload();
      await expect(priceItem.getByText("$187.25/hour", { exact: true })).toBeVisible();
    });
  }
}

for (const device of ["desktop", "phone"] as const) {
  test("Media Manager " + device + " adds a freshly uploaded artwork layer and hands it off to Feed and Story drafts", async ({ page, baseURL }, info) => {
    test.setTimeout(95_000);
    page.setDefaultTimeout(12_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1440, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "staff-media", { controlAuditRecords: true });
    const filename = "fictional-studio-photo.png";
    const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPqEAAAAASUVORK5CYII=", "base64");
    const fileId = "00000000-0000-4000-8000-000000000207";
    const outputIds = ["00000000-0000-4000-8000-000000000208", "00000000-0000-4000-8000-000000000209"];
    const localPreview = new URL("/fixture-artwork-preview.png", baseURL).href;
    await page.route(localPreview, (route) => route.fulfill({ contentType: "image/png", body: image }));
    const metadata: Record<string, unknown>[] = [];
    const uploads: string[] = [];
    await page.route(origin + "/storage/v1/object/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, GET, OPTIONS" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (path.startsWith("/storage/v1/object/sign/media/")) {
        return route.fulfill({ status: 503, headers, json: { message: "Synthetic signer offline, use the isolated fallback image" } });
      }
      const prefix = "/storage/v1/object/media/" + workspaceId + "/";
      expect(path.startsWith(prefix)).toBe(true);
      expect(request.method()).toBe("POST");
      expect(request.headers()["x-upsert"]).toBe("false");
      uploads.push(path.slice(prefix.length));
      return route.fulfill({ headers, json: { Key: path.slice("/storage/v1/object/".length) } });
    });
    const mediaResource = "/rest/v1/media_assets";
    await page.route(origin + mediaResource + "**", async (route) => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      if (request.method() === "GET") {
        const idFilter = params.get("id");
        return route.fulfill({ json: idFilter ? metadata.filter((item) => idFilter.includes(String(item.id))) : metadata });
      }
      expect(request.method()).toBe("POST");
      const data = request.postDataJSON();
      expect(data.workspace_id).toBe(workspaceId);
      const id = data.name === filename ? fileId : outputIds[metadata.length - 1];
      expect(id).toBeTruthy();
      const row = { ...data, id, source_provider: "waveos", source_web_url: localPreview,
        created_at: "2026-12-08T15:00:00Z", archived_at: null };
      metadata.push(row);
      return route.fulfill({ status: 201, json: row });
    });
    const saves: Record<string, unknown>[] = [];
    await page.route(origin + "/rest/v1/workflow_drafts**", async (route) => {
      if (["POST", "PATCH"].includes(route.request().method())) saves.push(route.request().postDataJSON());
      await route.fallback();
    });
    const forbidden: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "GET") return;
      const url = new URL(request.url());
      const handler = Buffer.from(url.pathname.split("/").at(-1) ?? "", "base64url").toString("utf8");
      if (url.pathname === "/rest/v1/content_items" || /publishContent|publishPost/.test(handler)) forbidden.push(url.pathname);
    });
    const path = "/creative-studio";
    const action = recordWorkflow("overnight-studio-upload-handoff-" + device + "-" + info.project.name, "staff-media", device, path);
    await page.goto(path);
    const scratchKey = "waveos-create-draft-" + workspaceId;
    const scratchTitle = "Fictional standalone composer draft";
    await page.evaluate(([key, title]) => {
      localStorage.setItem(key, JSON.stringify({ title, platforms: ["instagram"], pickedMedia: [] }));
    }, [scratchKey, scratchTitle]);
    const button = (label: string) => page.getByRole("button", { name: label, exact: true }).filter({ visible: true });
    const close = async (title: string) => {
      if (device === "phone") await page.getByRole("dialog", { name: title, exact: true }).getByRole("button", { name: "Close", exact: true }).click();
    };
    if (device === "phone") {
      await button("Graphic Design").click();
      await close("Templates");
      await button("Add").click();
    }
    const circle = button("Circle");
    await action(circle, "Add a circle to the open graphic without invoking external generation", () => circle.click(), async () => {
      await close("Add");
      await expect(button("Undo")).toBeEnabled();
    });
    if (device === "phone") {
      await button("Tools").click();
      await button("Add").click();
    }
    const logo = button("Workspace logo");
    await action(logo, "Show a usable settings hint when the synthetic workspace has no logo", () => logo.click(), () =>
      expect(page.getByText("Add a workspace logo in Settings before placing it here.", { exact: true })).toBeVisible());
    const brand = button("Apply my brand");
    const brandDialog = page.getByRole("dialog", { name: "Apply My Brand", exact: true });
    await action(brand, "Open the available Brand Assist choices", () => brand.click(), () => expect(brandDialog).toBeVisible());
    const choose = (label: string) => brandDialog.getByRole("button", { name: label, exact: true });
    const apply = choose("Apply");
    await choose("Replace existing logo").click();
    await expect(apply).toBeDisabled();
    await action(choose("Colors only"), "Select colors without changing the canvas format or requiring a logo", () => choose("Colors only").click(), () =>
      expect(choose("Colors only")).toHaveAttribute("aria-pressed", "true"));
    await action(apply, "Apply the workspace color mode and return to the same canvas", () => apply.click(), () =>
      expect(brandDialog).toHaveCount(0));
    if (device === "phone") await button("Add").click();
    const upload = button("Upload image");
    const layer = button("Design thumbnail " + filename);
    await action(upload, "Choose an actual PNG and place the exact new media row on the canvas immediately", async () => {
      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), upload.click()]);
      await chooser.setFiles({ name: filename, mimeType: "image/png", buffer: image });
    }, async () => {
      await expect.poll(() => metadata.length).toBe(1);
      await expect(page.getByText("Image uploaded to the Media Library and added to this design.", { exact: true })).toBeVisible();
      if (device === "phone") {
        await button("More").click();
        await button("Layers").click();
      }
      await expect(layer).toBeVisible();
      expect(metadata[0]).toMatchObject({ id: fileId, name: filename, tags: ["creative-studio"], workspace_id: workspaceId, mime_type: "image/png" });
      expect(uploads[0]).toContain(filename);
    }, mediaResource);
    await close("Layers");
    if (device === "phone") await button("Done").click();
    const save = button("Save draft");
    await action(save, "Save the draft containing the circle and exact uploaded image", () => save.click(), async () => {
      await expect(page.getByText("Private server draft saved.", { exact: true })).toBeVisible();
      expect(saves.at(-1)?.payload).toMatchObject({ document: { elements: expect.arrayContaining([
        expect.objectContaining({ type: "shape", shape: "circle" }),
        expect.objectContaining({ type: "image", assetId: fileId, name: filename }),
      ]) } });
    }, "/rest/v1/workflow_drafts");
    for (const [index, destination] of ["feed", "story"].entries()) {
      if (index > 0) {
        await page.goto(path);
        await button("Restore").click();
        if (device === "phone") await button("Done").click();
      }
      const proceed = button(destination === "story" ? "Post to story" : device === "phone" ? "Send to post" : "Post to feed");
      await action(proceed, "Export the artwork and attach it to the " + destination + " composer without publishing", () => proceed.click(), async () => {
        await expect(page).toHaveURL((url) => url.pathname === "/create" && url.searchParams.get("destination") === destination &&
          url.searchParams.get("media") === outputIds[index]);
        await expect(page.getByRole("img", { name: "untitled-graphic.png", exact: true })).toBeVisible();
        await expect(page.getByRole("textbox", { name: "Post title", exact: true })).toHaveValue("");
        if (destination === "story") {
          await page.locator("summary").filter({ hasText: "Accounts and captions" }).click();
          await expect(page.getByRole("radio", { name: "story", exact: true })).toBeChecked();
        } else {
          const feedTitle = "Fictional feed-only draft";
          await page.getByRole("textbox", { name: "Post title", exact: true }).fill(feedTitle);
          await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), scratchKey + "-feed-" + outputIds[index]))
            .toContain(feedTitle);
        }
        expect(metadata[index + 1]).toMatchObject({ id: outputIds[index], tags: ["creative-studio", "export"], mime_type: "image/png", width: 1080, height: 1080 });
        expect(forbidden).toHaveLength(0);
      }, mediaResource);
    }
    expect(uploads).toHaveLength(3);
    await page.goto("/create");
    await expect(page.getByRole("textbox", { name: "Post title", exact: true })).toHaveValue(scratchTitle);
    expect(forbidden).toHaveLength(0);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " rejects a zero-balance automatic charge and retries scheduling the same synthetic invoice", async ({ page, baseURL }, info) => {
    test.setTimeout(78_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const number = "INV-FICTIONAL-AUTO-121";
    const title = "Synthetic future automatic charge";
    const invoices = "/rest/v1/client_invoices";
    const schedules = "/rest/v1/invoice_autopay_schedules";
    const calls: { method: string; body: Record<string, unknown> }[] = [];
    const autoCalls: Record<string, unknown>[] = [];
    let allocates = 0;
    let invoice: Record<string, unknown> | null = null;
    let schedule: Record<string, unknown> | null = null;
    await page.route(origin + "/rest/v1/rpc/next_invoice_number", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ _workspace_id: workspaceId });
      allocates++;
      await route.fulfill({ json: number });
    });
    await page.route(origin + invoices + "**", async (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      if (request.method() === "GET") {
        if (!query.get("select")?.includes("line_items")) return route.fallback();
        return route.fulfill({ json: invoice ? [invoice] : [] });
      }
      if (request.method() === "PATCH") {
        expect(query.get("id")).toBe("eq." + routedInvoiceId);
        expect(query.get("workspace_id")).toBe("eq." + workspaceId);
      } else expect(request.method()).toBe("POST");
      const body = request.postDataJSON();
      calls.push({ method: request.method(), body });
      invoice = { ...invoice, ...body, id: routedInvoiceId, workspace_id: workspaceId };
      return route.fulfill({ status: request.method() === "POST" ? 201 : 200, json: { id: routedInvoiceId } });
    });
    await page.route(origin + schedules + "**", async (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: schedule });
      expect(request.method()).toBe("POST");
      expect(new URL(request.url()).searchParams.get("on_conflict")).toBe("source_invoice_id");
      const body = request.postDataJSON();
      autoCalls.push(body);
      if (autoCalls.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic auto-payment schedule write failed" } });
      schedule = { ...body, id: "fixture-autocharge-row" };
      return route.fulfill({ status: 201 });
    });
    const path = "/clients?client=" + workspaceId;
    const action = recordWorkflow("overnight-invoice-autopay-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const drawer = page.getByRole("dialog");
    const invoiceTab = drawer.getByRole("button", { name: "Invoices", exact: true });
    await invoiceTab.click();
    await drawer.getByRole("button", { name: device === "phone" ? "Create Invoice" : "Add invoice", exact: true }).click();
    const form = drawer.locator("form").filter({ hasText: "What is the client paying for?" });
    await form.getByLabel("Description", { exact: true }).fill(title);
    await form.getByLabel("Invoice amount", { exact: true }).fill("120");
    const step = async (label: string) => {
      if (device === "phone") await form.getByRole("button", { name: label, exact: true }).click();
    };
    await step("2. Pricing");
    const fee = form.getByRole("switch", { name: "Add 2.9% service fee" });
    if (await fee.getAttribute("aria-checked") === "true") await fee.click();
    await step("3. Payment");
    const auto = form.getByRole("switch", { name: /^(?:Automatic payments|Off|On)$/ });
    const frequency = form.getByLabel("Automatic charge type", { exact: true });
    await action(auto, "Enable the isolated authorization schedule and show its editable fields", () => auto.click(), async () => {
      await expect(auto).toBeChecked();
      await expect(frequency).toHaveValue("one_time");
      expect(calls).toHaveLength(0);
    });
    await action(frequency, "Switch to a monthly frequency and expose the first-month input", () => frequency.selectOption("monthly"), () =>
      expect(form.getByLabel("First monthly charge", { exact: true })).toBeVisible());
    await frequency.selectOption("one_time");
    const when = form.getByLabel("Charge date and time", { exact: true });
    await action(when, "Set the fictional charge time in the UI before any invoice write", () => when.fill("2027-02-15T10:15"), () =>
      expect(when).toHaveValue("2027-02-15T10:15"));
    const received = form.getByRole("spinbutton", { name: "Total received so far", exact: true });
    await received.fill("120");
    await step("5. Save");
    await form.getByLabel("Status", { exact: true }).selectOption("draft");
    const save = form.getByRole("button", { name: device === "phone" ? "Save invoice" : "Add invoice", exact: true });
    await action(save, "Reject a zero-balance automatic charge before allocating or writing an invoice", () => save.click(), async () => {
      await expect(page.getByText(/There is nothing left to charge automatically on this invoice/).first()).toBeVisible();
      await expect(save).toBeEnabled();
      expect(allocates).toBe(0);
      expect(calls).toHaveLength(0);
      expect(autoCalls).toHaveLength(0);
    });
    await step("3. Payment");
    await received.fill("70");
    await step("5. Save");
    await action(save, "Retain the existing private invoice if the synthetic schedule write fails", () => save.click(), async () => {
      await expect(page.getByText(/Invoice saved\. The automatic payment schedule could not be confirmed/).first()).toBeVisible();
      await expect(save).toBeEnabled();
      expect(allocates).toBe(1);
      expect(calls).toHaveLength(1);
      expect(autoCalls).toHaveLength(1);
      expect(schedule).toBeNull();
    }, schedules);
    await action(save, "Upsert the schedule on the same synthetic invoice with Eastern time and exact balance", () => save.click(), async () => {
      await expect(drawer.getByText(number, { exact: true })).toBeVisible();
      expect(allocates).toBe(1);
      expect(calls.map((call) => call.method)).toEqual(["POST", "PATCH"]);
      expect(autoCalls).toEqual([autoCalls[0], autoCalls[0]]);
      expect(schedule).toMatchObject({ source_invoice_id: routedInvoiceId, current_invoice_id: routedInvoiceId,
        workspace_id: workspaceId, enabled: true, frequency: "one_time", amount_cents: 5000, charge_at: "2027-02-15T15:15:00.000Z",
        timezone: "America/New_York", currency: "USD", status: "pending_authorization" });
      expect(invoice).toMatchObject({ number, status: "draft", published_at: null });
    }, schedules);
  });
}

for (const device of ["desktop", "phone"] as const) {
  test("Owner " + device + " verifies an isolated QR promo, clipboard recovery and the optional review flow", async ({ page, baseURL }, info) => {
    test.setTimeout(80_000);
    await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
    await isolate(page, baseURL!);
    await useFixture(page, "owner", { controlAuditRecords: true });
    const title = "Fictional workshop gallery";
    const id = "00000000-0000-4000-8000-000000000210";
    const token = "fictional-promotional-qr";
    const link = new URL("/promo/" + token, baseURL).href;
    const review = "https://review-fixture.example.invalid/";
    const gallery = "https://gallery-fixture.example.invalid/";
    const hook = "/rest/v1/promo_campaigns";
    const changes: { method: string; body: unknown }[] = [];
    const events: string[] = [];
    let campaign: Record<string, unknown> | null = null;
    await page.route(origin + hook + "**", async (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: campaign ? [campaign] : [] });
      const body = request.postData() ? request.postDataJSON() : null;
      changes.push({ method: request.method(), body });
      if (request.method() === "POST") {
        campaign = { ...body, id, public_token: token, is_active: true, scan_count: 0, review_click_count: 0,
          destination_click_count: 0, created_at: "2026-12-08T16:00:00Z" };
        return route.fulfill({ status: 201 });
      }
      expect(new URL(request.url()).searchParams.get("id")).toBe("eq." + id);
      if (request.method() === "PATCH") campaign = { ...campaign, ...body };
      else if (request.method() === "DELETE") campaign = null;
      else throw new Error("Unexpected fixture write");
      return route.fulfill({ status: 204 });
    });
    const publicRpc = "/rest/v1/rpc/get_public_promo_campaign";
    const eventRpc = "/rest/v1/rpc/record_promo_event";
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
    await page.context().route(origin + publicRpc, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const data = route.request().postDataJSON();
      expect(data).toEqual({ _token: token });
      return route.fulfill({ headers: cors, json: campaign?.is_active ? [{ name: title, google_review_url: review,
        destination_url: gallery, destination_label: "View the fictional gallery" }] : [] });
    });
    await page.context().route(origin + eventRpc, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const body = route.request().postDataJSON();
      expect(body._token).toBe(token);
      events.push(body._event);
      return route.fulfill({ headers: cors, json: null });
    });
    await page.context().route(review, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Isolated review destination</h1>" }));
    await page.context().route(gallery, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Isolated gallery destination</h1>" }));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => {
        const root = document.documentElement;
        if (root.dataset.auditClipboardMode !== "allowed") throw new DOMException("Fixture clipboard denied", "NotAllowedError");
        root.dataset.auditPromoClipboard = value;
      } } });
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (!this.download || !this.href.startsWith("data:image/png;base64,")) return click.call(this);
        document.documentElement.dataset.auditPromoQr = this.href;
        document.documentElement.dataset.auditPromoQrFile = this.download;
      };
    });
    const path = "/tools";
    const action = recordWorkflow("overnight-qr-promo-" + device + "-" + info.project.name, "owner", device, path);
    await page.goto(path);
    const tab = page.getByRole("button", { name: "QR Promo Links", exact: true });
    await page.getByRole("button", { name: "Test emails", exact: true }).click();
    await action(tab, "Switch from the owner’s email tools to the QR workflow without sending anything", () => tab.click(), () =>
      expect(page.getByRole("heading", { name: "New promo campaign", exact: true })).toBeVisible());
    const field = (name: string) => page.getByRole("textbox", { name, exact: true });
    await field("Campaign name").fill(title);
    await field("Destination button label").fill("View the fictional gallery");
    await field("Google review URL").fill("http://review-fixture.example.invalid/");
    await field("Gallery / content destination URL").fill(gallery);
    const create = page.getByRole("button", { name: "Create campaign", exact: true });
    await action(create, "Reject an insecure Google review URL and leave the form editable", () => create.click(), async () => {
      await expect(page.getByText(/Google review link:/)).toBeVisible();
      expect(changes).toHaveLength(0);
    });
    await field("Google review URL").fill(review);
    const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await action(create, "Create a single synthetic QR destination with exact review and gallery URLs", () => create.click(), async () => {
      await expect(card.getByText("Active", { exact: true })).toBeVisible();
      expect(changes).toEqual([{ method: "POST", body: { name: title, google_review_url: review, destination_url: gallery,
        destination_label: "View the fictional gallery", created_by: userId } }]);
    }, hook);
    const clipboard = card.getByRole("button", { name: "Copy link", exact: true });
    const preview = card.getByRole("link", { name: "Preview", exact: true });
    await action(clipboard, "Recover when clipboard access is denied and keep the exact fallback link available", () => clipboard.click(), async () => {
      await expect(page.getByText("Copying is unavailable. Open Preview to copy the link.", { exact: true })).toBeVisible();
      await expect(preview).toHaveAttribute("href", link);
    });
    const root = page.locator("html");
    await root.evaluate((node: HTMLElement) => { node.dataset.auditClipboardMode = "allowed"; });
    await action(clipboard, "Copy only the fictional campaign URL on retry", () => clipboard.click(), () =>
      expect(root).toHaveAttribute("data-audit-promo-clipboard", link));
    const download = card.getByRole("button", { name: "Download QR", exact: true });
    await action(download, "Generate a 1024-pixel PNG through the actual QR tool", () => download.click(), async () => {
      await expect(root).toHaveAttribute("data-audit-promo-qr-file", "fictional-workshop-gallery-qr.png");
      const png = Buffer.from((await root.getAttribute("data-audit-promo-qr"))!.split(",")[1], "base64");
      expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1024, 1024]);
    });
    const launch = async () => {
      const [tab] = await Promise.all([page.waitForEvent("popup"), preview.click()]);
      await expect(tab).toHaveURL(link);
      return tab;
    };
    let guest: Page;
    await action(preview, "Reach the same public link with an optional review and immediate content access", async () => { guest = await launch(); }, async () => {
      await expect(guest.getByRole("heading", { name: "Thanks for working with us", exact: true })).toBeVisible();
      await expect.poll(() => events).toEqual(["scan"]);
    }, publicRpc);
    const publicAction = recordWorkflow("overnight-qr-public-" + device + "-" + info.project.name, "promo-preview", device, "/promo/" + token);
    const visit = async (control: Locator, heading: string, url: string) => {
      const [next] = await Promise.all([guest.waitForEvent("popup"), control.click()]);
      await expect(next).toHaveURL(url);
      await expect(next.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      await next.close();
    };
    const destination = guest!.getByRole("link", { name: "View the fictional gallery", exact: true });
    await publicAction(destination, "Follow the content destination with zero preceding review clicks", () => visit(destination, "Isolated gallery destination", gallery), () =>
      expect.poll(() => events).toEqual(["scan", "destination_click"]), eventRpc);
    const reviewButton = guest!.getByRole("link", { name: "Leave an honest Google review", exact: true });
    await publicAction(reviewButton, "Follow the optional review link to its isolated destination", () => visit(reviewButton, "Isolated review destination", review), () =>
      expect.poll(() => events).toEqual(["scan", "destination_click", "review_click"]), eventRpc);
    await guest!.close();
    const pause = card.getByRole("button", { name: "Pause", exact: true });
    const activate = card.getByRole("button", { name: "Activate", exact: true });
    await action(pause, "Pause only the synthetic QR campaign and block access through its token", () => pause.click(), async () => {
      await expect(activate).toBeEnabled();
      const disabledLink = await launch();
      await expect(disabledLink.getByRole("heading", { name: "This link isn’t available", exact: true })).toBeVisible();
      await disabledLink.close();
      expect(events).toHaveLength(3);
    }, hook);
    await action(activate, "Reactivate the same QR campaign", () => activate.click(), async () => {
      await expect(pause).toBeVisible();
      expect(changes.slice(1)).toEqual([{ method: "PATCH", body: { is_active: false } }, { method: "PATCH", body: { is_active: true } }]);
    }, hook);
    const remove = card.getByRole("button", { name: "Delete", exact: true });
    page.once("dialog", (dialog) => dialog.dismiss());
    await action(remove, "Dismiss deletion without changing the active synthetic record", () => remove.click(), () => {
      expect(changes).toHaveLength(3);
    });
    page.once("dialog", (dialog) => dialog.accept());
    await action(remove, "Remove just the confirmed synthetic QR record", () => remove.click(), async () => {
      await expect(card).toHaveCount(0);
      expect(changes.at(-1)).toEqual({ method: "DELETE", body: null });
    }, hook);
  });
}

for (const surface of ["client-profile", "settings"] as const) {
  for (const device of ["desktop", "phone"] as const) {
    test("Owner " + device + " retries " + surface + " branding without uploading the same logo again", async ({ page, baseURL }, info) => {
      test.setTimeout(62_000);
      page.setDefaultTimeout(12_000);
      await page.setViewportSize({ width: device === "phone" ? 393 : 1380, height: 852 });
      await isolate(page, baseURL!);
      await useFixture(page, "owner", { controlAuditRecords: true });
      const resource = "/rest/v1/workspace_branding";
      const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPqEAAAAASUVORK5CYII=", "base64");
      const original = "#4DB8FF";
      const proposed = "#E8B86D";
      let row = { workspace_id: workspaceId, logo_path: null, accent_color: original };
      const writes: Record<string, unknown>[] = [];
      const uploaded: string[] = [];
      const signed: string[] = [];
      await page.route(origin + resource + "**", async (route) => {
        const request = route.request();
        if (request.method() === "GET") {
          expect(new URL(request.url()).searchParams.get("workspace_id")).toBe("eq." + workspaceId);
          return route.fulfill({ json: row });
        }
        expect(request.method()).toBe("POST");
        const body = request.postDataJSON();
        writes.push(body);
        if (writes.length === 1) return route.fulfill({ status: 503, json: { message: "Synthetic brand metadata unavailable" } });
        row = body;
        return route.fulfill({ status: 201 });
      });
      const storage = "/storage/v1/object";
      await page.route(origin + storage + "/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, GET, OPTIONS" };
        if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        if (path.startsWith(storage + "/sign/workspace-branding/")) {
          if (request.method() === "GET") return route.fulfill({ headers, contentType: "image/png", body: image });
          const key = path.slice((storage + "/sign/workspace-branding/").length);
          expect(key).toBe(row.logo_path);
          expect(request.postDataJSON()).toEqual({ expiresIn: 3600 });
          signed.push(key);
          return route.fulfill({ headers, json: { signedURL: path.slice("/storage/v1".length) + "?token=fixture-only" } });
        }
        expect(request.method()).toBe("POST");
        const key = path.slice((storage + "/workspace-branding/").length);
        expect(key).toMatch(new RegExp("^" + workspaceId + "/logo-.*\\.png$"));
        expect(request.headers()["x-upsert"]).toBe("false");
        uploaded.push(key);
        return route.fulfill({ headers, json: { Key: "workspace-branding/" + key } });
      });
      const path = surface === "settings" ? "/settings" : "/clients?client=" + workspaceId;
      const action = recordWorkflow("overnight-logo-retry-" + surface + "-" + device + "-" + info.project.name, "owner", device, path);
      await page.goto(path);
      const enter = async () => {
        if (surface === "client-profile") {
          await page.getByRole("button", { name: /^branding$/i }).click();
        }
      };
      await enter();
      const field = page.getByRole("textbox", { name: "Brand accent hex value", exact: true });
      const logo = page.getByRole("img", { name: "Fixture client logo preview", exact: true });
      const section = surface === "settings" ? page.locator("section").filter({ has: field }) : page.getByRole("dialog");
      const file = section.locator('input[type="file"][accept="image/png,image/jpeg,image/webp"]');
      const save = page.getByRole("button", { name: surface === "settings" ? "Save workspace style" : "Save client branding", exact: true });
      await expect(field).toHaveValue(original);
      await expect(save).toBeEnabled();
      const swatch = page.getByRole("button", { name: "Use " + proposed, exact: true });
      await action(swatch, "Set the selected water glow and leave storage untouched", () => swatch.click(), async () => {
        await expect(field).toHaveValue(proposed);
        expect(writes).toHaveLength(0);
      });
      await action(file, "Preview a synthetic PNG logo locally", () =>
        file.setInputFiles({ name: "fictional-logo.png", mimeType: "image/png", buffer: image }), async () => {
        await expect(logo).toHaveAttribute("src", /^blob:/);
        expect(uploaded).toHaveLength(0);
      });
      await action(save, "Show the private brand preview and preserve its upload after a metadata failure", () => save.click(), async () => {
        await expect(page.getByText("Synthetic brand metadata unavailable", { exact: true })).toBeVisible();
        await expect(logo).toHaveAttribute("src", /^blob:/);
        await expect(field).toHaveValue(proposed);
        expect(uploaded).toHaveLength(1);
        expect(row).toEqual({ workspace_id: workspaceId, logo_path: null, accent_color: original });
      }, resource);
      await action(save, "Retry branding with the first uploaded file and keep a signed preview", () => save.click(), async () => {
        await expect(logo).toHaveAttribute("src", /token=fixture-only$/);
        expect(uploaded).toHaveLength(1);
        expect(writes).toEqual(Array(2).fill({ workspace_id: workspaceId, accent_color: proposed, logo_path: uploaded[0] }));
        expect(signed).toContain(uploaded[0]);
      }, resource);
      await page.reload();
      await enter();
      await expect(field).toHaveValue(proposed);
      await expect(logo).toHaveAttribute("src", /token=fixture-only$/);
      await expect.poll(() => logo.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
      expect(uploaded).toHaveLength(1);
    });
  }
}
