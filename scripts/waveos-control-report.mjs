import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

const [prefix, ...evidenceFiles] = process.argv.slice(2);
if (!prefix || !evidenceFiles.length) {
  console.error("Usage: node scripts/waveos-control-report.mjs <output-prefix> <traversal.jsonl> [...]");
  process.exit(2);
}
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 30_000_000 });
const baseline = process.env.WAVEOS_RELEASE_BASE || "c34ea9e6b3e220d3048f5752f44e86f754f357ba";
const revision = git("rev-parse", "HEAD").trim();
const excluded = JSON.parse(process.env.WAVEOS_CONTROL_STALE_MARKERS || "{}");

function csv(path, headers, rows) {
  const row = (values) => values.map((value) => '"' + String(value ?? "").replaceAll('"', '""') + '"').join(",");
  writeFileSync(path, [headers, ...rows].map(row).join("\n") + "\n");
}

const shorten = (value = "", max = 260) => value.replace(/\s+/g, " ").trim().slice(0, max);
const jsxNative = /^(a|button|select|textarea|input|summary|option)$/;
const jsxControls = /(?:Button|NavLink|Link|Trigger|MenuItem|FilterSelect|CalendarDay|Switch|Checkbox|RadioGroupItem|SelectItem)$/;
function controlsAt(ref) {
  const files = (ref ? git("ls-tree", "-r", "--name-only", ref, "src") : git("ls-files", "src"))
    .split("\n").filter((file) => file.endsWith(".tsx"));
  const found = [];
  for (const file of files) {
    const code = ref ? git("show", ref + ":" + file) : readFileSync(file, "utf8");
    const source = ts.createSourceFile(file, code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX);
    const text = (node) => node?.getText(source) ?? "";
    const route = file.startsWith("src/routes/")
      ? code.match(/createFileRoute\(['"]([^'"]+)['"]/)?.[1] ?? file.slice("src/routes".length, -4)
      : "";
    function traverse(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = text(node.tagName);
        const attrs = new Map(node.attributes.properties.filter(ts.isJsxAttribute)
          .map((attr) => [text(attr.name), text(attr.initializer)]));
        const handler = [...attrs].filter(([name]) => /^on(Click|Change|Select|KeyDown|Submit|Input|Press|Pointer|Drop|Drag)/.test(name))
          .map(([name, value]) => name + "=" + value).join(" | ");
        const destination = ["to", "href", "search"].filter((name) => attrs.has(name)).map((name) => name + "=" + attrs.get(name)).join(" | ");
        if ((jsxNative.test(tag) || jsxControls.test(tag) || handler || destination || attrs.has("contentEditable")) &&
          !(tag === "input" && attrs.get("type") === '"hidden"')) {
          const position = source.getLineAndCharacterOfPosition(node.getStart(source));
          let owner = "";
          const guards = [];
          for (let up = node.parent; up; up = up.parent) {
            if (guards.length < 3 && ts.isConditionalExpression(up)) guards.push(shorten(text(up.condition), 110));
            if (guards.length < 3 && ts.isBinaryExpression(up) && up.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
              guards.push(shorten(text(up.left), 110));
            }
            if (!owner && (ts.isFunctionDeclaration(up) || ts.isVariableDeclaration(up)) && up.name) owner = text(up.name);
          }
          const inline = ts.isJsxElement(node.parent)
            ? node.parent.children.filter((child) => ts.isJsxText(child) || ts.isJsxExpression(child))
              .map(text).join(" ") : "";
          const label = shorten(["aria-label", "title", "label", "placeholder", "name"].map((name) => attrs.get(name)).find(Boolean) || inline);
          const guard = shorten([["disabled","aria-disabled"].map((name) => attrs.get(name)).filter(Boolean).join(" "), ...guards].filter(Boolean).join(" | "));
          const key = [file, owner, tag, label, shorten(destination)].join("|");
          found.push({ key, id: file + ":" + (position.line + 1) + ":" + (position.character + 1),
            file, route, owner, tag, label, handler: shorten(handler), destination: shorten(destination), guard });
        }
      }
      ts.forEachChild(node, traverse);
    }
    traverse(source);
  }
  return found;
}

const run = [];
for (const path of evidenceFiles) {
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    run.push({ ...JSON.parse(line), evidenceFile: path });
  }
}

const byId = new Map();
const actions = run.filter((row) => row.kind === "action");
const actionsByRef = new Map(actions.map((row) => [row.id, row]));
if (actionsByRef.size !== actions.length) {
  throw new Error("Duplicate action IDs. Supply a different WAVEOS_CONTROL_RUN for each traversal.");
}
function attach(row, reference = row) {
  for (const key of (row.control?.marker || "").split(";").filter(Boolean)) {
    if ((excluded[row.evidenceFile] || []).some((file) => key.startsWith(file.endsWith("/") ? file : file + ":"))) continue;
    const list = byId.get(key) || [];
    list.push({ ...reference, occurrence: row });
    byId.set(key, list);
  }
}
for (const row of run) {
  if (row.kind === "action" || row.kind === "control") attach(row);
  if (row.kind === "equivalent" && actionsByRef.has(row.reference)) attach(row, actionsByRef.get(row.reference));
}

function classify(row) {
  const snapshots = byId.get(row.id) || [];
  const exercised = snapshots.filter((entry) => entry.kind === "action" &&
    ["observed effect", "input action completed", "already at linked destination", "asserted workflow outcome"].includes(entry.outcome) &&
    !entry.network?.some((request) => request.type === "synthetic response"));
  const simulated = snapshots.filter((entry) => entry.kind === "action" && entry.network?.some((request) => request.type === "synthetic response"));
  const blocked = snapshots.filter((entry) =>
    ["integration boundary", "confirmation boundary", "interaction unavailable", "state prerequisite changed", "synthetic file was rejected"].includes(entry.outcome));
  const noObservableEffect = snapshots.filter((entry) => entry.outcome === "activated without observable effect");
  const disabled = snapshots.filter((entry) => entry.outcome === "disabled in observed state");
  if (exercised.length) return ["Exercised", "Local navigation, form input or rendered state change observed.", exercised];
  if (simulated.length) return ["Simulated", "Action reached a configured synthetic request or response. No external side effect was performed.", simulated];
  if (blocked.length) return ["Blocked", blocked.map((entry) =>
    entry.reason || entry.prompts?.join(" | ") || entry.network?.map((request) => request.resource).join(" | ") || entry.outcome).filter(Boolean).slice(0, 5).join(" / "), blocked];
  if (disabled.length) return ["Source-only", "Rendered disabled under the supplied fixture. Prerequisite: " + (row.guard || row.owner || row.tag) + ".", disabled];
  if (noObservableEffect.length) return ["Source-only", "Activation was observed. A visible outcome or assertion was unavailable for " + (row.handler || row.destination || row.label || row.tag) + ".", noObservableEffect];
  if (/outlook|staff-email|payment-return|contract-return|oauth|signwell|promo\//i.test(row.file) ||
    /\bhttps?:|Checkout|connect with|OAuth/i.test(row.destination + " " + row.label)) {
    return ["Blocked", "This entry depends on a provider handoff, connection, or return token. The isolated audit disallows live credentials and provider navigation.", snapshots];
  }
  if (snapshots.length) return ["Source-only", "Rendered without a distinct verified action. " + (row.guard || row.handler || row.destination || row.tag), snapshots];
  return ["Source-only", row.guard
    ? "This declaration did not render in the tested fixture states. Source condition: " + row.guard
    : "This declaration did not render with a matching source marker. Component, action or data state: " +
      (row.owner || row.tag) + " " + (row.handler || row.destination || row.label || ""), []];
}

const released = new Map();
for (const row of controlsAt(baseline)) if (!released.has(row.key)) released.set(row.key, row);
const candidate = controlsAt();
const matched = new Set(candidate.map((row) => row.key));
const totals = {};
const boundaries = {};
const reconciliation = candidate.map((row) => {
  const [state, reason, evidence] = classify(row);
  totals[state] = (totals[state] || 0) + 1;
  let boundary = "";
  if (state === "Source-only" || state === "Blocked") {
    const outcomes = evidence.map((entry) => entry.outcome);
    const requests = evidence.flatMap((entry) => entry.network ?? []);
    if (outcomes.some((outcome) => /interaction unavailable|prerequisite changed/.test(outcome))) {
      boundary = "Local replay or timing";
    } else if (outcomes.includes("confirmation boundary")) {
      boundary = "Confirmation intentionally dismissed";
    } else if (requests.some((request) => request.type === "unmocked server action")) {
      boundary = "Server action needs an isolated response";
    } else if (requests.some((request) => request.type === "outside local browser fixture") ||
      reason.startsWith("This entry depends on a provider handoff")) {
      boundary = "External navigation or provider";
    } else if (outcomes.includes("disabled in observed state") || outcomes.includes("synthetic file was rejected")) {
      boundary = "Fixture prerequisites";
    } else {
      boundary = evidence.length ? "Rendered without a verified outcome" : "Branch or source marker absent";
    }
    boundaries[boundary] = (boundaries[boundary] || 0) + 1;
  }
  const contexts = [...new Set(evidence.map((entry) => entry.occurrence.role + "/" + entry.occurrence.device + "/" + entry.occurrence.route))].slice(0, 24);
  const evidenceRefs = [...new Set(evidence.map((entry) => entry.id).filter(Boolean))].slice(0, 12);
  return [revision, released.get(row.key)?.id, row.id, row.route, row.owner, row.tag, row.label, row.destination,
    row.handler, row.guard, state, reason, contexts.join(" | "), evidenceRefs.join(" | "), boundary];
});
for (const [key, entry] of released) {
  if (!matched.has(key)) reconciliation.push([baseline, entry.id, "", entry.route, entry.owner, entry.tag,
    entry.label, entry.destination, entry.handler, entry.guard, "Baseline-only declaration",
    "The released source signature changed or was removed. Check the current component and corresponding action evidence.", "", ""]);
}

csv(prefix + "-source.csv", ["Revision", "Released source", "Candidate source", "Route", "Component",
  "Element", "Label", "Target", "Handler", "Condition", "Evidence class", "Reason or outcome",
  "Observed role/device/route", "Action IDs", "Remaining boundary"], reconciliation);
const fields = ["kind", "auditId", "role", "device", "seed", "route", "panels", "id", "reference", "action", "outcome",
  "reason", "destination", "title", "nextPanels", "alerts"];
csv(prefix + "-browser.csv", [...fields, "Source markers", "Control", "Link target", "Disabled", "Control state", "Network", "Prompts"],
  run.map((row) => [...fields.map((field) => row[field]), row.control?.marker, row.control?.name, row.control?.href,
    row.control?.disabled, row.control?.selected,
    row.network?.map((entry) => entry.type + ": " + entry.method + " " + entry.resource).join(" | "), row.prompts?.join(" | ")]));
const summary = {
  revision, baseline, candidateDeclarations: candidate.length, candidateEvidence: totals, remainingBoundaries: boundaries,
  baselineOnlySignatures: reconciliation.length - candidate.length,
  skippedStaleSourceAnnotations: excluded,
  observedRoles: [...new Set(run.map((row) => row.role))].sort(),
  observedRoleDevices: new Set(run.map((row) => row.role + "/" + row.device)).size,
  routeEntries: run.filter((row) => row.kind === "route").length,
  routeOutcomes: Object.fromEntries([...new Set(run.filter((row) => row.kind === "route").map((row) => row.outcome))]
    .sort().map((outcome) => [outcome, run.filter((row) => row.kind === "route" && row.outcome === outcome).length])),
  completedRuns: run.filter((row) => row.kind === "run" && row.outcome === "completed").map((row) => row.auditId).sort(),
  checkpoints: Object.fromEntries([...new Set(run.filter((row) => row.kind === "checkpoint").map((row) => row.outcome))]
    .sort().map((outcome) => [outcome, run.filter((row) => row.kind === "checkpoint" && row.outcome === outcome).length])),
  renderedControlOccurrences: run.filter((row) => row.kind === "control").length,
  actionAttempts: actions.length,
  actionOutcomes: Object.fromEntries([...new Set(actions.map((row) => row.outcome))]
    .sort().map((outcome) => [outcome, actions.filter((row) => row.outcome === outcome).length])),
};
writeFileSync(prefix + "-summary.json", JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
