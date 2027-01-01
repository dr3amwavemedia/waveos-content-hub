import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { frameioMediaKind, matchesFrameioSearch } from "../../src/lib/frameio-library.ts";

const mockModule = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const modules = {
  "@/lib/external-media.server": mockModule(`
    export const decryptExternalToken = () => "synthetic-token";
    export const encryptExternalToken = () => { throw new Error("Unexpected write"); };
    export const externalMediaEnv = () => { throw new Error("Unexpected env lookup"); };
  `),
  "@/integrations/supabase/client.server": mockModule(`
    export const supabaseAdmin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { token_expires_at: new Date(Date.now() + 3600000).toISOString() },
            }),
          }),
        }),
      }),
    };
  `),
  "@/lib/frameio-media-preview": new URL("../../src/lib/frameio-media-preview.ts", import.meta.url)
    .href,
  "@/lib/frameio-library": new URL("../../src/lib/frameio-library.ts", import.meta.url).href,
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(modules[specifier] ?? specifier, context);
  },
});
const { listFrameioShareFiles } = await import("../../src/lib/frameio.server.ts");
const { listPostedFrameioFileIds } = await import("../../src/lib/frameio-posted.server.ts");
test.after(() => hooks.deregister());

const sharePath = "/v4/accounts/test-account/shares/test-share/assets";

test("Frame.io includes later pages, nested folders, version stacks, and other file formats", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    assert.equal(url.pathname, sharePath);
    assert.equal(url.searchParams.get("page_size"), "100");
    assert.equal(url.searchParams.get("include"), "media_links.thumbnail");
    const cursor = url.searchParams.get("after");
    requests.push(cursor);
    if (!cursor) {
      return Response.json({
        data: [
          {
            id: "photo",
            type: "file",
            name: "Serum.webp",
            media_type: "image/webp",
            parent_id: "spring",
          },
          {
            id: "direct",
            type: "file",
            name: "Brief.pdf",
            media_type: "application/pdf",
            parent_id: "private",
          },
        ],
        links: { next: "?after=next" },
      });
    }
    return Response.json({
      data: [
        { id: "social", type: "folder", name: "Social Media" },
        { id: "spring", type: "folder", name: "Spring", parent_id: "social" },
        { id: "edits", type: "version_stack", name: "Edits", parent_id: "spring" },
        { id: "clip", type: "file", name: "Cleanser.mov", parent_id: "edits" },
        {
          id: "photo",
          type: "file",
          name: "Serum.webp",
          media_type: "image/webp",
          parent_id: "spring",
        },
      ],
    });
  });

  const files = await listFrameioShareFiles("test-account", "test-share");
  assert.deepEqual(requests, [null, "next"]);
  assert.deepEqual(
    files.map(({ id, folderPath }) => [id, folderPath]),
    [
      ["photo", ["Social Media", "Spring"]],
      ["direct", []],
      ["clip", ["Social Media", "Spring", "Edits"]],
    ],
  );
  assert.deepEqual(
    files.map((file) => frameioMediaKind(file.mediaType, file.name)),
    ["photo", "other", "video"],
  );
  assert.deepEqual(
    files.filter((file) => matchesFrameioSearch(file, "spring")).map((file) => file.id),
    ["photo", "clip"],
  );
});

test("Frame.io rejects a pagination link to another origin before issuing the request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ data: [], links: { next: "https://unrelated.example/v4/accounts" } }),
  );
  await assert.rejects(
    listFrameioShareFiles("test-account", "test-share"),
    /frameio_invalid_pagination_link/,
  );
  assert.equal(fetch.mock.callCount(), 1);
});

test("Posted joins successful attempts with the assigned Frame.io media within one workspace", async () => {
  const client = createClient("https://supabase.example", "synthetic-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input) => {
        const url = new URL(input);
        assert.equal(url.searchParams.get("workspace_id"), "eq.test-workspace");
        if (url.pathname.endsWith("/media_assets")) {
          assert.equal(url.searchParams.get("source_provider"), "eq.frameio");
          return Response.json([
            { id: "asset-photo", external_file_id: "photo", frameio_account: "test-account" },
            { id: "asset-clip", external_file_id: "clip", external_parent_id: "test-share" },
            {
              id: "asset-other-account",
              external_file_id: "outsider",
              frameio_account: "other-account",
            },
            {
              id: "asset-edited-later",
              external_file_id: "edited",
              frameio_account: "test-account",
            },
          ]);
        }
        assert.equal(url.searchParams.get("content_items.workspace_id"), "eq.test-workspace");
        assert.equal(url.searchParams.get("status"), "eq.success");
        return Response.json([
          {
            media_ids: ["asset-photo", "asset-other-account"],
            content_items: { media_asset_ids: ["asset-edited-later"] },
          },
          { media_ids: null, content_items: { media_asset_ids: ["asset-clip"] } },
          { media_ids: [], content_items: { media_asset_ids: ["asset-edited-later"] } },
        ]);
      },
    },
  });
  const posted = await listPostedFrameioFileIds(
    client,
    "test-workspace",
    "test-account",
    "test-share",
    new Set(["photo", "clip", "outsider", "edited"]),
  );
  assert.deepEqual([...posted], ["photo", "clip"]);
});
