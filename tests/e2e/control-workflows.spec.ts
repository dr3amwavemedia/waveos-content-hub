import { appendFileSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { fromJSON } from "seroval";
import { auditAccountName, auditDraftId, auditLiveAccount, auditLiveKey, liveLibraryFixture } from "./support/control-records";
import { useFixture } from "./support/waveos-fixture";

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
    if (output) appendFileSync(output, JSON.stringify({
      auditId: runId, id: runId + ":" + ++sequence, role, device, kind: "action", seed: route, route, destination: route,
      outcome: "asserted workflow outcome", action: "activate or fill", control: { marker, name },
      network: resource ? [{ type: "synthetic response", method: "mutation", resource }] : [],
    }) + "\n");
  };
}

for (const [device, width] of [["desktop", 1380], ["phone", 393]] as const) {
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
