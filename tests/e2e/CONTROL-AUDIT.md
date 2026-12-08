# WaveOS isolated control traversal

Start a dedicated loopback Vite server from the candidate checkout. Use no real provider credentials.

```sh
WAVEOS_FIXTURE=1 WAVEOS_CONTROL_AUDIT=1 \
  SUPABASE_URL=https://waveos-fixture.invalid \
  SUPABASE_PUBLISHABLE_KEY=fixture-local SUPABASE_SERVICE_ROLE_KEY=fixture-local \
  npx vite dev --host 127.0.0.1 --port 8082 --strictPort
```

Run this in a separate shell. Use a fresh output filename for each run or intentionally combine separate role runs in the report.

```sh
WAVEOS_FIXTURE=1 WAVEOS_CONTROL_AUDIT=1 E2E_BASE_URL=http://127.0.0.1:8082 \
  WAVEOS_CONTROL_LOG=/tmp/waveos-interactions.jsonl \
  npx playwright test tests/e2e/control-traversal.spec.ts --project=chromium --workers=6

node scripts/waveos-control-report.mjs /tmp/waveos-parity /tmp/waveos-interactions.jsonl
```

The owner fixture traverses all authenticated route entry points, status links, and sample detail URLs. Other roles start from the route group that tests their distinct menu and capabilities. The documented role groups are Owner, Sales, Media Manager, Crew, DWM Client, Project Client, Wedding Client, WaveOS Current, Ripple, Tidal, and inactive billing. Both desktop and phone are selected by default.

`WAVEOS_CONTROL_INVENTORY_ONLY=1` captures the visible controls and role redirects for those seeds without attempting activation.

Set `WAVEOS_CONTROL_ROLES`, `WAVEOS_CONTROL_DEVICES`, or `WAVEOS_CONTROL_ROUTES` to comma-separated values to repeat narrower groups. Quote the route list if it contains query strings or hashes. Use a distinct `WAVEOS_CONTROL_RUN` label before combining repeated role and device runs. Set `WAVEOS_RELEASE_BASE` to compare against another verified released commit. `-source.csv` reconciles JSX declarations to browser markers. `-browser.csv` carries individual actions, contexts, and fixture boundaries. `-summary.json` counts the results.

When combining records captured before and after a fix, `WAVEOS_CONTROL_STALE_MARKERS` can name source files to omit from the association with earlier inputs. Its JSON object maps each exact evidence file argument to an array of repo-relative source paths. The browser rows remain in the report.

The browser blocks service workers, external WebSockets, third-party network requests, and unmocked app server calls. It supplies generated inputs and files, dismisses native confirmation prompts, and visits dialogs and menus as they appear. Controls with identical handlers, destinations, and visible state in the same role and layout may point to a representative action. This checks discoverable browser actions. It cannot establish real provider behavior, persisted changes beyond the synthetic responses, or controls that need additional data or browser permissions to appear.
