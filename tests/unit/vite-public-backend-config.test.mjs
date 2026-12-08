import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("WaveOS builds keep the public backend URL and key paired and put browser fixtures first", () => {
  const directory = mkdtempSync(join(tmpdir(), "waveos-backend-config-"));
  try {
    const configPath = fileURLToPath(new URL("../../vite.config.ts", import.meta.url));
    const inspect = `
      import { loadConfigFromFile } from ${JSON.stringify(import.meta.resolve("vite"))};
      const { config } = await loadConfigFromFile({ command: "build", mode: "production" }, ${JSON.stringify(configPath)});
      const { define } = config;
      process.stdout.write(JSON.stringify([
        JSON.parse(define["import.meta.env.VITE_SUPABASE_URL"]),
        JSON.parse(define["import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY"]),
      ]));
    `;
    const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
      !name.startsWith("VITE_SUPABASE_") && name !== "WAVEOS_FIXTURE"));
    const check = (overrides) => spawnSync(process.execPath, ["--input-type=module", "-e", inspect], {
      cwd: directory,
      env: { ...environment, ...overrides },
      encoding: "utf8",
    });
    const isolated = {
      VITE_SUPABASE_URL: "https://waveos-integration.invalid",
      VITE_SUPABASE_PUBLISHABLE_KEY: "integration-fixture-publishable",
    };
    const configured = check(isolated);
    assert.equal(configured.status, 0, configured.stderr);
    assert.deepEqual(JSON.parse(configured.stdout), Object.values(isolated));

    const fixture = check({ ...isolated, WAVEOS_FIXTURE: "1" });
    assert.equal(fixture.status, 0, fixture.stderr);
    assert.deepEqual(JSON.parse(fixture.stdout), ["https://waveos-fixture.invalid", "sb_publishable_waveos_fixture"]);

    const incomplete = check({ VITE_SUPABASE_URL: isolated.VITE_SUPABASE_URL });
    assert.notEqual(incomplete.status, 0);
    assert.match(incomplete.stderr, /Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY together/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
