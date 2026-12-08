import ts from "typescript";
import { relative } from "node:path";
import type { Plugin } from "vite";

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
  function visit(node: ts.Node) {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && !node.typeArguments) {
      const start = source.getLineAndCharacterOfPosition(node.getStart(source));
      const attribute = /^[a-z]/.test(node.tagName.getText(source))
        ? "data-waveos-control-source"
        : "data-waveos-control-callsite";
      markers.push({
        offset: node.tagName.end,
        label: ` ${attribute}="${file}:${start.line + 1}:${start.character + 1}"`,
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  let marked = code;
  for (const { offset, label } of markers.reverse()) {
    marked = marked.slice(0, offset) + label + marked.slice(offset);
  }
  return { code: marked, map: null };
}
