import ts from "typescript";
import { relative } from "node:path";
import type { Plugin } from "vite";

const wrappedControlTags: Record<string, Record<string, string>> = {
  "src/features/vision-decks/vision-deck-editor.tsx": {
    Input: "input",
    Textarea: "textarea",
    RepeaterHeader: "button",
    OrderButton: "button",
  },
  "src/routes/_authenticated/clients.tsx": { PaymentOptionSwitch: "button" },
  "src/routes/_authenticated/crm.tsx": { Field: "input" },
  "src/components/social/social-strategy-planner.tsx": { FieldSelect: "select" },
  "src/routes/_authenticated/creative-studio.tsx": { ToolButton: "Button", ElementInspector: "section" },
};

export const controlSourceMarkers: Plugin = {
  name: "waveos-fixture-control-source-markers",
  enforce: "pre",
  apply: "serve",
  transform: {
    // TanStack compacts route modules during its pre transform. Mark the raw
    // JSX first so the browser coordinates still match the checked-in source.
    order: "pre",
    handler(code, id) {
      return annotateSource(code, id);
    },
  },
};

function annotateSource(code: string, id: string) {
  const file = relative(process.cwd(), id.split("?")[0]);
  if (!file.startsWith("src/") || !file.endsWith(".tsx")) return null;
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const markers: { offset: number; label: string }[] = [];
  const wrappers = wrappedControlTags[file];
  function visit(node: ts.Node, forward?: { tag: string; applied: boolean }) {
    if (wrappers && ts.isFunctionDeclaration(node) && node.name && wrappers[node.name.text]) {
      const binding = node.parameters[0]?.name;
      if (!binding || !ts.isObjectBindingPattern(binding) || binding.elements.length === 0) {
        throw new Error(`Fixture control ${node.name.text} must destructure its props.`);
      }
      markers.push({
        offset: binding.elements[binding.elements.length - 1].getEnd(),
        label: ', "data-waveos-control-callsite": waveosAuditCallsite',
      });
      const wrapper = { tag: wrappers[node.name.text], applied: false };
      ts.forEachChild(node, (child) => visit(child, wrapper));
      if (!wrapper.applied) throw new Error(`Fixture control ${node.name.text} lost its ${wrapper.tag} element.`);
      return;
    }
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && !node.typeArguments) {
      const start = source.getLineAndCharacterOfPosition(node.getStart(source));
      const tag = node.tagName.getText(source);
      const attribute = /^[a-z]/.test(tag)
        ? "data-waveos-control-source"
        : "data-waveos-control-callsite";
      const forwarded = forward?.tag === tag && !forward.applied;
      const marker = `${file}:${start.line + 1}:${start.character + 1}`;
      const label = forwarded && attribute === "data-waveos-control-callsite"
        ? ` data-waveos-control-callsite={[waveosAuditCallsite, "${marker}"].filter(Boolean).join(";")}`
        : ` ${attribute}="${marker}"${forwarded ? " data-waveos-control-callsite={waveosAuditCallsite}" : ""}`;
      if (forwarded) forward.applied = true;
      markers.push({ offset: node.tagName.end, label });
    }
    ts.forEachChild(node, (child) => visit(child, forward));
  }
  visit(source);
  let marked = code;
  for (const { offset, label } of markers.reverse()) {
    marked = marked.slice(0, offset) + label + marked.slice(offset);
  }
  return { code: marked, map: null };
}
