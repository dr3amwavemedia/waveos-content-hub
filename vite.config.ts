// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { loadEnv, type ConfigEnv } from "vite";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/tanstack/vite";
import { controlSourceMarkers } from "./tests/e2e/support/control-source-markers.ts";

const useBrowserFixtures = process.env.WAVEOS_FIXTURE === "1";

export default function waveosViteConfig(config: ConfigEnv) {
  const publicEnv = loadEnv(config.mode, process.cwd(), "VITE_SUPABASE_");
  const backendUrl = publicEnv.VITE_SUPABASE_URL?.trim();
  const backendKey = publicEnv.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!useBrowserFixtures && Boolean(backendUrl) !== Boolean(backendKey)) {
    throw new Error("Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY together.");
  }

  return defineConfig({
    tanstackStart: {
      // Keep the browser entry inside the app. Lovable's embedded dev preview can
      // intermittently fail to transform TanStack's default entry from
      // node_modules, which leaves SSR markup visible but never hydrated.
      client: { entry: "client" },
      // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
      // nitro/vite builds from this
      server: { entry: "server" },
    },
    vite: {
      define: {
        "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(
          useBrowserFixtures
            ? "https://waveos-fixture.invalid"
            : backendUrl ?? "https://clsuecactijyjecxwuxp.supabase.co",
        ),
        "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(
          useBrowserFixtures
            ? "sb_publishable_waveos_fixture"
            : backendKey ?? "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNsc3VlY2FjdGlqeWplY3h3dXhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQwODMyMjQsImV4cCI6MjA5OTY1OTIyNH0.7lfS3KCgoSVRz9fPhN3xwzLKTZKVgUxnA_myRLXC8Q4",
        ),
      },
      plugins: [
        mcpPlugin(),
        ...(useBrowserFixtures && process.env.WAVEOS_CONTROL_AUDIT === "1"
          ? [controlSourceMarkers]
          : []),
      ],
    },
  })(config);
}
