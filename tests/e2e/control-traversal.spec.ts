import { appendFileSync, readFileSync, readdirSync } from "node:fs";
import { test, type FileChooser, type Page, type Route } from "@playwright/test";
import { contentId, origin, useFixture, visionBoardId, type FixtureRole } from "./support/waveos-fixture";
import { liveLibraryFixture } from "./support/control-records";
import { unavailableAnalyticsSource } from "../../src/lib/analytics-transparency";

const active = process.env.WAVEOS_FIXTURE === "1" && process.env.WAVEOS_CONTROL_AUDIT === "1";
const output = process.env.WAVEOS_CONTROL_LOG || "/tmp/waveos-control-traversal.jsonl";
const roles: FixtureRole[] = [
  "owner", "staff-sales", "staff-media", "staff-crew", "client", "client-project",
  "client-wedding", "subscriber", "subscriber-ripple", "subscriber-tidal", "inactive",
];
const sizes = { desktop: { width: 1380, height: 900 }, phone: { width: 393, height: 852 } };
const routeNames = readdirSync("src/routes/_authenticated")
  .filter((name) => name.endsWith(".tsx") && name !== "route.tsx")
  .map((name) => "/" + name.replace(".tsx", "").replace(".$boardId", "/" + visionBoardId));
const seeds = [
  ...routeNames,
  "/home#invoices", "/home#wedding-invoices", "/home#wedding-contracts", "/home#wedding-contact",
  "/social?view=posts", "/social?view=accounts", "/social?view=analytics", "/create?id=" + contentId,
];

const controlSelector = [
  "a[href]", "button", "select", "textarea", "input:not([type=hidden])",
  "summary", "[role=button]", "[role=menuitem]", "[role=tab]", "[role=switch]",
  "[role=option]", "[role=combobox]", "[role=checkbox]", "[contenteditable=true]",
  "[data-waveos-control-source][tabindex]",
].join(",");

type Control = {
  marker: string; name: string; tag: string; type: string; role: string; href: string;
  disabled: boolean; scope: string; domId: string; selected: string; options: string[];
  nativeOptions: Record<string, { marker: string; name: string }>;
  nativeValue: string | null;
};
type State = { route: string; title: string; panels: string; alerts: string; controls: Control[] };
type Trace = { control: Control; action: string }[];
type Network = { type: string; resource: string; method: string };
type AuditCase = {
  role: FixtureRole;
  device: keyof typeof sizes;
  seed: string;
  label: string;
  entrySteps?: Array<string | { role: "tab" | "link" | "button" | "summary"; name: string }>;
  prepareSelect?: { marker: string; value: string };
  match?: string;
};

function normalizeName(value: string) {
  return value.replace(/\b[0-9]{1,4}(?::[0-9]{2})?(?:\/[0-9]{1,4})?\b/g, "#").toLowerCase();
}

function identity(item: Control) {
  return JSON.stringify([item.marker, item.name, item.tag, item.role, item.type, item.href, item.scope]);
}

function actionFamily(item: Control, route: string) {
  const scopedRoute = ["navigation", "shell"].includes(item.scope) ? "shared shell" : route.split(/[?#]/)[0];
  return JSON.stringify([scopedRoute, item.marker, normalizeName(item.name), item.tag, item.role, item.type,
    item.href.replace(/00000000-0000-4000-8000-0000000000[0-9]{2}/g, "sample"), item.scope, item.selected]);
}

function actions(item: Control) {
  if (item.disabled) return [];
  if (item.tag === "select" && item.options.length) return item.options.map((value) => "select:" + value);
  if (item.tag === "textarea" || item.tag === "contenteditable" ||
    (item.tag === "input" && !["button", "submit", "reset", "range", "radio", "checkbox", "file", "image"].includes(item.type))) {
    return ["enter valid fixture input"];
  }
  if (item.type === "range") return ["change value"];
  if (item.type === "file") return ["attach fixture file"];
  return ["activate"];
}

async function readState(page: Page): Promise<State> {
  return page.evaluate((selector) => {
    const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, 156);
    const visible = (node: Element) => {
      const bounds = node.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0 &&
        getComputedStyle(node).visibility !== "hidden" && !node.closest("[inert], [aria-hidden=true]");
    };
    const dialogs = Array.from(document.querySelectorAll("[role=dialog],dialog[open]")).filter(visible);
    const menus = Array.from(document.querySelectorAll("[role=menu], [role=listbox]")).filter(visible);
    const visiblePanels = [...dialogs, ...menus];
    const activePanel = visiblePanels.at(-1);
    const found = Array.from(document.querySelectorAll<HTMLElement>(selector));
    const controls: Control[] = [];
    for (const node of found) {
      if (!visible(node) || (activePanel && !activePanel.contains(node))) continue;
      const type = node instanceof HTMLInputElement ? node.type : "";
      const labeledBy = (node.getAttribute("aria-labelledby") || "").split(" ")
        .map((id) => document.getElementById(id)?.textContent || "").join(" ");
      const inputLabels = node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement
        ? Array.from(node.labels || []).map((label) => label.firstChild?.textContent?.trim() || "").join(" ")
        : "";
      const name = clean(node.getAttribute("aria-label") || labeledBy || inputLabels || node.getAttribute("title") ||
        node.getAttribute("placeholder") || (type ? node.getAttribute("value") : "") || node.textContent ||
        node.querySelector("svg[aria-label]")?.getAttribute("aria-label") || node.getAttribute("name") || node.tagName);
      const markers = [node.getAttribute("data-waveos-control-callsite"), node.getAttribute("data-waveos-control-source")];
      const marker = markers.filter(Boolean).join(";");
      const role = node.getAttribute("role") || "";
      const selection = node.getAttribute("aria-expanded") ?? node.getAttribute("aria-current") ?? node.getAttribute("aria-pressed") ??
        node.getAttribute("aria-selected") ?? node.getAttribute("aria-checked") ??
        (node instanceof HTMLInputElement && ["checkbox", "radio"].includes(type) ? String(node.checked) :
          node.tagName === "SUMMARY" && node.parentElement instanceof HTMLDetailsElement ? String(node.parentElement.open) : "");
      const parent = node.closest("[role=dialog],dialog,[role=menu],[role=listbox],nav,main");
      const scope = parent?.matches("[role=dialog],dialog,[role=menu],[role=listbox]")
          ? clean(parent.getAttribute("aria-label") || parent.querySelector("h1,h2,h3")?.textContent || parent.getAttribute("role") || "dialog")
          : node.closest("main") ? "content" : node.closest("nav") ? "navigation" : "shell";
      const link = node instanceof HTMLAnchorElement ? new URL(node.href) : null;
      if (link) {
        link.username = "";
        link.password = "";
        if (link.origin !== location.origin) {
          link.search = "";
          link.hash = "";
        }
      }
      // Loading indicators can insert controls while a snapshot is in use.
      // Keep targeting this node rather than its position in the page.
      if (!node.dataset.waveosAuditDom) node.dataset.waveosAuditDom = crypto.randomUUID();
      const enabledOptions = node instanceof HTMLSelectElement
        ? Array.from(node.options).filter((option) => !option.matches(":disabled"))
        : [];
      const fieldValue = node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement ||
        (node instanceof HTMLInputElement && type !== "password")
        ? node.value
        : node.isContentEditable ? node.textContent : null;
      controls.push({
        marker, name, tag: node.isContentEditable ? "contenteditable" : node.tagName.toLowerCase(), type, role,
        href: link ? link.origin === location.origin ? link.pathname + link.search + link.hash : link.protocol + "//" + link.host + link.pathname : "",
        disabled: node.matches(":disabled,[disabled]") || Boolean(node.closest("[aria-disabled=true]")),
        scope, domId: node.dataset.waveosAuditDom, selected: selection,
        options: node instanceof HTMLSelectElement ? enabledOptions.map((option) => option.value).filter((value) => value !== node.value) : [],
        nativeOptions: Object.fromEntries(enabledOptions.map((option) => [option.value, {
          marker: option.getAttribute("data-waveos-control-source") || "",
          name: clean(option.label),
        }])),
        nativeValue: fieldValue,
      });
    }
    const title = Array.from(document.querySelectorAll("main h1,main h2")).filter(visible).slice(0, 6)
      .map((node) => clean(node.textContent)).join(" | ");
    const alerts = Array.from(document.querySelectorAll("[role=alert],[role=status],[data-sonner-toast]")).filter(visible)
      .map((node) => clean(node.textContent)).join(" | ").slice(0, 600);
    const panels = visiblePanels.map((node) => clean(node.getAttribute("aria-label") || node.querySelector("h1,h2,h3")?.textContent ||
      node.getAttribute("role") || "dialog")).join(" | ");
    return { route: location.pathname + location.search + location.hash, title, panels, alerts, controls };
  }, controlSelector);
}

async function attachSample(chooser: FileChooser) {
  const accept = ((await chooser.element().getAttribute("accept")) || "").toLowerCase();
  if (accept.includes("image") || /\.(png|jpe?g|webp)/.test(accept)) {
    const buffer = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPqEAAAAASUVORK5CYII=", "base64");
    return chooser.setFiles({ name: "fixture.png", mimeType: "image/png", buffer });
  }
  if (accept.includes("pdf")) {
    return chooser.setFiles({ name: "fixture.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.1\n%%EOF\n") });
  }
  return chooser.setFiles({ name: "fixture.csv", mimeType: "text/csv", buffer: Buffer.from("name,email\nFixture audit,audit@example.invalid\n") });
}

async function operate(page: Page, control: Control, verb: string, timeout = 1000) {
  const element = page.locator('[data-waveos-audit-dom="' + control.domId + '"]');
  if (verb.startsWith("select:")) return element.selectOption(verb.slice(7), { timeout });
  if (verb === "change value") return element.press("ArrowRight", { timeout });
  if (verb === "attach fixture file") {
    const accept = await element.getAttribute("accept", { timeout });
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPqEAAAAASUVORK5CYII=", "base64");
    return element.setInputFiles(accept?.includes("image")
      ? { name: "fixture.png", mimeType: "image/png", buffer: png }
      : { name: "fixture.csv", mimeType: "text/csv", buffer: Buffer.from("name,email\nFixture audit,audit@example.invalid\n") }, { timeout });
  }
  if (verb === "enter valid fixture input") {
    const sample = {
      email: "audit@example.invalid", url: "https://example.invalid/fixture", tel: "+12025550123",
      date: "2027-01-14", time: "15:30", "datetime-local": "2027-01-14T15:30", month: "2027-01",
      week: "2027-W02", color: "#47c6a3", number: "2",
    }[control.type] || "Fixture audit";
    if (control.type === "number") return element.fill((await element.getAttribute("min", { timeout })) || sample, { timeout });
    return element.fill(sample, { timeout });
  }
  return element.click({ timeout, noWaitAfter: true });
}

function addResult(entry: Record<string, unknown>) {
  appendFileSync(output, JSON.stringify(entry) + "\n");
}

function stateKey(state: State) {
  return JSON.stringify([state.route, state.panels, state.controls.map((item) =>
    [item.marker, normalizeName(item.name), item.scope, item.disabled, item.selected])]);
}

async function settle(page: Page) {
  await page.waitForTimeout(65);
  const opening = page.getByText("Opening your workspace…", { exact: true });
  if (await opening.isVisible()) await opening.waitFor({ state: "hidden", timeout: 4500 }).catch(() => {});
}

async function openFixtureRoute(page: Page, path: string) {
  await page.goto(path, { waitUntil: "domcontentloaded", timeout: 15000 });
  await page.locator(".waveos-app-shell, input[type=email], main h1").filter({ visible: true }).first().waitFor({ state: "visible", timeout: 15000 });
  await settle(page);
  if (process.env.WAVEOS_CONTROL_BY_ROUTE === "1") {
    // The shell can mount before a lazy screen or its first query finishes.
    await page.locator("main :is(h1,h2,[role=heading],button,canvas), input[type=email]")
      .filter({ visible: true }).first().waitFor({ state: "visible", timeout: 5500 }).catch(() => {});
    await settle(page);
  }
}

function sameLocalDocument(before: State, after: State) {
  return before.route.split(/[?#]/)[0] === after.route.split(/[?#]/)[0];
}

function functionLabel(path: string) {
  const id = path.match(/^\/_serverFn\/(.+)$/i)?.[1];
  if (!id) return path;
  try {
    const { file, export: handler } = JSON.parse(Buffer.from(id, "base64url").toString());
    if (typeof file === "string" && typeof handler === "string") return file.split("?")[0] + "#" + handler;
  } catch {
    // Production manifests can use a hashed identifier.
  }
  return path;
}

const analyticsRange = { requestedRangeStart: "2026-11-08", requestedRangeEnd: "2026-12-08" };
const networkFixtures: Record<string, unknown> = {
  getAgentConversation: { cloudAvailable: false, threadId: null, messages: [] },
  getZernioAnalytics: {
    ...analyticsRange,
    sources: (["organic", "external", "paid"] as const).map((key) => unavailableAnalyticsSource({
      key,
      ...analyticsRange,
      availability: "not_synced",
      safeMessage: "No publishing-provider profile is connected to this workspace.",
    })),
    sync: {
      state: "profile_missing",
      message: "No provider profile is mapped to this workspace.",
      lastSuccessAt: null,
      accounts: 0,
    },
  },
  getSocialIntelligenceProfile: {
    schemaAvailable: true,
    profile: null,
    snapshots: [],
    safeMessage: "No historical social intelligence sync has been recorded for this workspace.",
  },
  getAdminOperationalHealth: {
    observedAt: "2026-12-07T18:00:00Z", storage: { available: true, usedBytes: 0, safetyLimitBytes: 100, workspaceCount: 1 },
    ai: { available: true, telemetryAvailable: false, requests30d: 0, failingWorkspaces: 0 },
    analytics: { available: true, profiles: 0, unhealthy: 0, stale: 0 },
    externalMedia: { available: true, connections: 0, unhealthy: 0 },
  },
  getZernioCommentInbox: { comments: [], coverage: [] },
  listLivePosts: liveLibraryFixture(),
};

const focusedSeeds: Partial<Record<FixtureRole, string[]>> = {
  "staff-sales": ["/home", "/approvals", "/crm", "/deliveries", "/my-agent", "/projects", "/vision-studio", "/updates"],
  "staff-media": ["/home", "/social", "/social?view=accounts", "/analytics", "/create", "/content", "/calendar", "/my-agent"],
  "staff-crew": ["/videographer", "/vision-board", "/vision-board/" + visionBoardId, "/projects", "/deliveries", "/content", "/calendar", "/my-agent"],
  client: ["/home", "/home#invoices", "/deliveries", "/approvals", "/my-projects", "/feedback", "/settings", "/my-agent"],
  "client-project": ["/home", "/home#invoices", "/deliveries", "/approvals", "/my-projects", "/feedback", "/settings"],
  "client-wedding": ["/home", "/home#wedding-invoices", "/home#wedding-contracts", "/home#wedding-contact", "/wedding-content", "/settings"],
  subscriber: ["/home", "/social", "/social?view=posts", "/social?view=accounts", "/create", "/settings", "/my-agent", "/campaigns"],
  "subscriber-ripple": ["/home", "/social", "/create", "/settings", "/creative-studio", "/campaigns", "/competitive-intelligence"],
  "subscriber-tidal": ["/home", "/settings", "/my-agent", "/campaigns", "/creative-studio"],
  inactive: ["/settings", "/home", "/calendar", "/create"],
};

async function traverse(page: Page, role: FixtureRole, device: keyof typeof sizes, paths: string[], name: string, auditCase?: AuditCase) {
  const base = new URL(process.env.E2E_BASE_URL || "http://127.0.0.1:8081");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) throw new Error("Audit requires a loopback URL.");
  const network: Network[] = [];
  const prompts: string[] = [];
  const fileErrors: string[] = [];
  const bootstrapErrors: string[] = [];
  page.on("pageerror", (error) => bootstrapErrors.push(error.message.slice(0, 200)));
  const blockers = async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === base.origin && /^\/_serverFn\//i.test(url.pathname)) {
      const handler = functionLabel(url.pathname);
      const exportName = handler.split("#").at(-1)?.replace(/_createServerFn_handler$/, "") || "";
      if (Object.hasOwn(networkFixtures, exportName)) {
        network.push({ type: "synthetic response", resource: handler, method: req.method() });
        return route.fulfill({ json: { result: networkFixtures[exportName] } });
      }
    }
    if (url.origin === base.origin && ["GET", "HEAD"].includes(req.method()) &&
      !/^\/(?:api|mcp|_serverFn)(?:\/|$)/i.test(url.pathname) && !req.headers()["x-tsr-serverfn"]) {
      return route.continue();
    }
    if (req.isNavigationRequest() || ["xhr", "fetch"].includes(req.resourceType())) {
      network.push({ type: url.origin === base.origin ? "unmocked server action" : "outside local browser fixture",
        resource: url.origin === base.origin ? functionLabel(url.pathname) : url.hostname + url.pathname, method: req.method() });
    }
    return route.abort("blockedbyclient");
  };
  await page.context().route("**/*", blockers);
  await page.context().routeWebSocket("**/*", (socket) => {
    if (new URL(socket.url()).host === base.host) socket.connectToServer();
    else socket.close();
  });
  page.on("request", (req) => {
    if (req.url().startsWith(origin) && !["GET", "HEAD", "OPTIONS"].includes(req.method())) {
      network.push({ type: "synthetic response", method: req.method(), resource: new URL(req.url()).pathname });
    }
  });
  page.on("dialog", async (dialog) => {
    prompts.push(dialog.type() + ": " + dialog.message().slice(0, 120));
    await dialog.dismiss();
  });
  page.on("filechooser", (chooser) => attachSample(chooser).catch((error: unknown) => {
    fileErrors.push(String(error).slice(0, 160));
  }));
  await useFixture(page, role, {
    controlAuditRecords: process.env.WAVEOS_CONTROL_RICH_FIXTURE === "1",
    mediaDraft: process.env.WAVEOS_CONTROL_MEDIA_DRAFT === "1",
    videoSource: process.env.WAVEOS_CONTROL_VIDEO_FIXTURE === "1"
      ? "data:video/mp4;base64," + readFileSync(new URL("./fixtures/control-audit-clip.mp4", import.meta.url)).toString("base64")
      : undefined,
    currentCalendar: true,
  });
  const completed = new Map<string, string>();
  const observation = new Set<string>();
  const equivalences = new Set<string>();
  const replayFailures = new Set<string>();
  const visitedRoutes = new Set<string>();
  const inventoryOnly = process.env.WAVEOS_CONTROL_INVENTORY_ONLY === "1";
  const auditId = role + ":" + device + ":" + (process.env.WAVEOS_CONTROL_RUN || "default fixtures") + name + ":" + test.info().project.name;
  const nestedDepth = Number(process.env.WAVEOS_CONTROL_DEPTH ?? Infinity);
  const routeBudget = Number(process.env.WAVEOS_CONTROL_ROUTE_BUDGET_MS ?? Infinity);
  const routeControlsOnly = process.env.WAVEOS_CONTROL_ROUTE_ONLY === "1";
  const entrySteps: AuditCase["entrySteps"] = auditCase?.entrySteps ?? JSON.parse(process.env.WAVEOS_CONTROL_ENTRY_STEPS ?? "[]");
  const prepareSelect = auditCase?.prepareSelect;
  const match = auditCase?.match ?? process.env.WAVEOS_CONTROL_MATCH;
  const controlMatch = match ? new RegExp(match, "i") : null;
  let attempts = 0;
  const unfinished = new Set<string>();

  const record = (row: Record<string, unknown>) => addResult({ auditId, role, device, ...row });
  record({ kind: "run", outcome: "started", reason: paths.length + " route seeds" });
  try {
    await openFixtureRoute(page, paths[0]);
  } catch (error) {
    throw new Error(JSON.stringify({ fixture: role, error: String(error), bootstrapErrors, blocked: network }));
  }
  if (!(await page.locator("[data-waveos-control-source]").count())) {
    throw new Error("Control source annotations are missing. Start the isolated server with WAVEOS_CONTROL_AUDIT=1.");
  }

  async function restore(seed: string, trace: Trace): Promise<State> {
    const currentPath = new URL(page.url());
    if (currentPath.origin !== base.origin || (currentPath.pathname === "/auth" && seed !== "/auth")) {
      await openFixtureRoute(page, seed);
    } else if (currentPath.pathname !== seed.split(/[?#]/)[0]) {
      // Restore through TanStack Router's patched browser history. Actual link
      // checks still activate the rendered control through Playwright.
      await page.evaluate((next) => window.history.pushState(window.history.state, "", next), seed);
      await settle(page);
      const expected = seed.split(/[?#]/)[0];
      const current = await readState(page);
      if (current.route.split(/[?#]/)[0] !== expected || current.panels) await openFixtureRoute(page, seed);
    } else {
      await openFixtureRoute(page, seed);
    }
    for (const step of entrySteps ?? []) {
      const { role, name } = typeof step === "string" ? { role: "button" as const, name: step } : step;
      const pattern = new RegExp(name, "i");
      const control = role === "summary" ? page.locator("summary").filter({ hasText: pattern }) : page.getByRole(role, { name: pattern });
      await control.filter({ visible: true }).first().click({ timeout: 6500 });
      await settle(page);
    }
    let current = await readState(page);
    if (prepareSelect) {
      const findSelect = () => current.controls.find((item) => item.tag === "select" && !item.disabled &&
        item.marker.split(";").includes(prepareSelect.marker) && item.options.includes(prepareSelect.value));
      let control = findSelect();
      const until = Date.now() + 4000;
      while (!control && Date.now() < until) {
        await page.waitForTimeout(120);
        current = await readState(page);
        control = findSelect();
      }
      if (!control) throw new Error("The required initial dropdown state did not render: " + prepareSelect.marker);
      await operate(page, control, "select:" + prepareSelect.value, 4500);
      await settle(page);
      current = await readState(page);
      if (!current.controls.some((item) => item.domId === control.domId && item.nativeValue === prepareSelect.value)) {
        throw new Error("The dropdown did not retain its initial selection: " + prepareSelect.marker);
      }
    }
    for (const step of trace) {
      const item = current.controls.find((candidate) => identity(candidate) === identity(step.control) &&
        candidate.selected === step.control.selected && !candidate.disabled);
      if (!item) throw new Error("The enclosing control changed before this state could be replayed: " + step.control.name);
      await operate(page, item, step.action);
      await settle(page);
      current = await readState(page);
    }
    return current;
  }

  for (const seed of paths) {
    const deadline = Date.now() + routeBudget;
    let start: State;
    try {
      start = paths[0] === seed && !entrySteps?.length && !prepareSelect ? await readState(page) : await restore(seed, []);
    } catch (error) {
      record({ kind: "route", seed, outcome: "fixture route did not render", reason: String(error).slice(0, 360) });
      unfinished.add(seed);
      if (page.isClosed()) break;
      continue;
    }
    record({ kind: "route", seed, route: start.route, title: start.title, outcome: start.route === seed ? "rendered" : "redirected or normalized" });
    if (inventoryOnly) {
      for (const control of start.controls) {
        record({ kind: "control", seed, route: start.route, panels: start.panels, control,
          outcome: control.disabled ? "disabled in observed state" : "rendered" });
      }
      continue;
    }
    const firstKey = stateKey(start);
    if (visitedRoutes.has(firstKey)) continue;
    visitedRoutes.add(firstKey);
    const queue: { state: State; trace: Trace }[] = [{ state: start, trace: [] }];
    const seenStates = new Set([firstKey]);
    let live = start;
    let budgetReached = false;
    stateLoop: for (const { state, trace } of queue) {
      for (const control of state.controls) {
        if (Date.now() >= deadline || page.isClosed()) {
          budgetReached = true;
          unfinished.add(seed);
          record({ kind: "checkpoint", seed, route: state.route, panels: state.panels, control,
            outcome: "route budget reached", reason: "Resume this route and nested state in a smaller shard.",
            alerts: trace.length ? "Replay " + trace.map((step) => step.control.name).join(" → ") : "" });
          break stateLoop;
        }
        const itemKey = identity(control);
        const inventoryKey = [state.route, state.panels, itemKey, control.selected, control.disabled].join("|");
        if (!observation.has(inventoryKey)) {
          observation.add(inventoryKey);
          record({ kind: "control", seed, route: state.route, panels: state.panels, control,
            outcome: control.disabled ? "disabled in observed state" : "rendered" });
        }
        for (const action of actions(control)) {
          const optionValue = action.startsWith("select:") ? action.slice(7) : null;
          const option = optionValue === null ? undefined : control.nativeOptions[optionValue];
          const targets = [control.name, ...control.marker.split(";"), state.panels, option?.marker || ""];
          if (controlMatch && !targets.some((value) => controlMatch.test(value))) continue;
          if (routeControlsOnly && ["navigation", "shell"].includes(control.scope) &&
            !control.marker.includes("/routes/")) continue;
          const family = actionFamily(control, state.route) + "|" + action;
          const replayKey = inventoryKey + "|" + action;
          if (replayFailures.has(replayKey)) continue;
          if (completed.has(family)) {
            const reference = inventoryKey + "|" + action;
            if (!equivalences.has(reference)) {
              equivalences.add(reference);
              record({ kind: "equivalent", seed, route: state.route, panels: state.panels, control, action, reference: completed.get(family) });
            }
            continue;
          }
          let outcome = "";
          let reason: string | undefined;
          let after = live;
          let attemptedNetwork: Network[] = [];
          let attemptedPrompts: string[] = [];
          let errors: string[] = [];
          let nativeSelectionVerified = false;
          const id = auditId + ":" + ++attempts;
          try {
            const find = () => live.controls.find((item) =>
              identity(item) === itemKey && !item.disabled && item.selected === control.selected);
            if (live.route !== state.route || live.panels !== state.panels || !find()) {
              live = await restore(seed, trace);
            }
            let actual = find();
            for (let retry = 0; !actual && retry < 3; retry++) {
              await page.waitForTimeout(110);
              live = await readState(page);
              actual = find();
            }
            if (!actual) {
              throw new Error("The control was removed or disabled when this state was replayed.");
            }
            network.length = 0;
            prompts.length = 0;
            fileErrors.length = 0;
            await operate(page, actual, action);
            await settle(page);
            after = await readState(page);
            const actualId = actual.domId;
            nativeSelectionVerified = optionValue !== null && after.controls.some((item) =>
              item.domId === actualId && item.nativeValue === optionValue,
            );
            const retainedInput = ["enter valid fixture input", "change value", "attach fixture file"].includes(action) &&
              after.controls.some((item) => item.domId === actualId && item.nativeValue !== null && item.nativeValue !== actual.nativeValue);
            attemptedNetwork = [...network];
            attemptedPrompts = [...prompts];
            errors = [...fileErrors];
            if (attemptedPrompts.length) outcome = "confirmation boundary";
            else if (attemptedNetwork.some((call) => call.type !== "synthetic response")) outcome = "integration boundary";
            else if (errors.length) outcome = "synthetic file was rejected";
            else if (beforeAfterChange(live, after)) outcome = "observed effect";
            else if (attemptedNetwork.length) outcome = "synthetic request only";
            else if (control.href === live.route) outcome = "already at linked destination";
            else if (retainedInput || nativeSelectionVerified) outcome = "input action completed";
            else outcome = "activated without observable effect";
            live = after;
          } catch (error) {
            reason = String(error).replace(/\s+/g, " ").slice(0, 300);
            outcome = reason.includes("replayed") ? "state prerequisite changed" : "interaction unavailable";
            replayFailures.add(replayKey);
            live = await readState(page).catch(() => state);
          }
          if (!["state prerequisite changed", "interaction unavailable"].includes(outcome)) completed.set(family, id);
          record({ kind: "action", id, seed, route: state.route, panels: state.panels, control, action, outcome, reason,
            destination: after.route, title: after.title, nextPanels: after.panels, alerts: after.alerts, network: attemptedNetwork,
            prompts: attemptedPrompts, errors });
          if (option?.marker && !reason && nativeSelectionVerified) {
            // The option declaration shares the select action only when the DOM
            // still shows that exact value after the application handles it.
            record({ kind: "equivalent", seed, route: state.route, panels: state.panels,
              control: { ...control, ...option, tag: "option", selected: "true" }, action, reference: id });
          }
          if (reason || trace.length >= nestedDepth || !sameLocalDocument(state, after)) continue;
          const candidate = stateKey(after);
          if (seenStates.has(candidate)) continue;
          seenStates.add(candidate);
          const newFamilies = after.controls.some((next) => actions(next).some((nextAction) =>
            !completed.has(actionFamily(next, after.route) + "|" + nextAction) &&
            !state.controls.some((old) => actionFamily(old, state.route) === actionFamily(next, after.route))));
          if (!newFamilies) continue;
          queue.push({ state: after, trace: [...trace, { control, action }] });
        }
      }
    }
    if (!budgetReached) record({ kind: "checkpoint", seed, route: start.route, outcome: "selected states attempted" });
  }
  record(unfinished.size
    ? { kind: "run", outcome: "partial", reason: [...unfinished].join(", ") }
    : { kind: "run", outcome: "completed", reason: "All selected seeds were attempted." });
}

function beforeAfterChange(before: State, after: State) {
  return stateKey(before) !== stateKey(after) || before.title !== after.title || before.alerts !== after.alerts;
}

test.describe.configure({ mode: "parallel" });
test.use({ serviceWorkers: "block", acceptDownloads: false, reducedMotion: "reduce" });
test.skip(!active, "explicit isolated-control traversal only");
const selected = process.env.WAVEOS_CONTROL_ROLES?.split(",");
const devices = process.env.WAVEOS_CONTROL_DEVICES?.split(",");
const routeOverride = process.env.WAVEOS_CONTROL_ROUTES?.split(",").filter(Boolean);
const byRoute = process.env.WAVEOS_CONTROL_BY_ROUTE === "1";
const auditCases: AuditCase[] = JSON.parse(process.env.WAVEOS_CONTROL_CASES ?? "[]");
for (const auditCase of auditCases) {
  const { role, device, seed, label } = auditCase;
  test(role + " " + device + " checkpoint " + label, async ({ page }) => {
    test.setTimeout(Number(process.env.WAVEOS_CONTROL_TEST_TIMEOUT_MS ?? 20 * 60 * 1000));
    await page.setViewportSize(sizes[device]);
    await traverse(page, role, device, [seed], " " + label, auditCase);
  });
}
for (const role of auditCases.length ? [] : roles.filter((entry) => !selected || selected.includes(entry))) {
  for (const device of (["desktop", "phone"] as const).filter((entry) => !devices || devices.includes(entry))) {
    const paths = routeOverride || focusedSeeds[role] || seeds;
    for (const shard of byRoute ? [...new Set(paths)].map((path) => [path]) : [paths]) {
      const name = byRoute ? " " + shard[0] : "";
      test(role + " " + device + " interaction traversal" + name, async ({ page }) => {
        test.setTimeout(Number(process.env.WAVEOS_CONTROL_TEST_TIMEOUT_MS ?? 20 * 60 * 1000));
        await page.setViewportSize(sizes[device]);
        await traverse(page, role, device, shard, name);
      });
    }
  }
}
