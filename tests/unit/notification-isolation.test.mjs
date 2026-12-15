import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("notification reads, read updates and cache keys are account and workspace scoped", () => {
  const hooks = read("src/hooks/use-content.ts");
  const bell = read("src/components/app/notifications-bell.tsx");
  const migration = read("supabase/migrations/20261203205451_isolate_workspace_notifications.sql");

  assert.match(hooks, /\["notifications", userId, workspaceId, includePersonal\]/);
  assert.match(hooks, /\.select\("\*"\)\s*\.eq\("user_id", userId\)/);
  assert.match(hooks, /includePersonal[\s\S]*?: query\.eq\("workspace_id", workspaceId\)/);
  assert.match(hooks, /else query\.eq\("workspace_id", workspaceId\)/);
  assert.match(bell, /preview\.on \|\| user\.data\.actingAsStaff/);
  assert.match(bell, /includePersonal: user\.data\.isStaff && activeWorkspace\.role === "staff"/);
  assert.match(migration, /AS RESTRICTIVE[\s\S]*?user_id = \(SELECT auth\.uid\(\)\)[\s\S]*?NOT workspace\.is_archived/);
  assert.match(migration, /GRANT UPDATE \(read_at\) ON public\.notifications TO authenticated/);
});
