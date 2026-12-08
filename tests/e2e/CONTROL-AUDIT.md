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

For an interrupted pass, set `WAVEOS_CONTROL_BY_ROUTE=1` to give each route a fresh browser fixture, action IDs, and checkpoint. Set `WAVEOS_CONTROL_ROUTE_ONLY=1` to leave shared shell actions to the navigation pass. `WAVEOS_CONTROL_DEPTH=1` explores the initial surface and the states reached by one interaction. `WAVEOS_CONTROL_ROUTE_BUDGET_MS` stops that route at the next control and records the continuation point. `WAVEOS_CONTROL_TEST_TIMEOUT_MS` must allow for setup and any final in-flight action.

Use `WAVEOS_CONTROL_ENTRY_STEPS='["Fixture design agency","^Contacts$"]'` with `WAVEOS_CONTROL_ROUTES=/crm` and `WAVEOS_CONTROL_RICH_FIXTURE=1` to restart from a specific nested surface. Entry steps are applied again before replay. Use `WAVEOS_CONTROL_MATCH` to select a small group of controls by label, source marker or open panel. The richer fixture supplies local CRM records, a client delivery and contract, and a project milestone. The separate `control-workflows.spec.ts` asserts CRM and published-post outcomes on the mock services while recording control source markers.

For a batch of different checkpoints, `WAVEOS_CONTROL_CASES` accepts a JSON array containing `role`, `device`, `seed` and a unique `label` for each case. Optional `entrySteps` and `match` override the global settings for that case. Each case starts a fresh session. A checkpoint case with no matching rendered action is evidence of an absent or changed condition, even if the runner itself completes normally.

Set `WAVEOS_CONTROL_ROLES`, `WAVEOS_CONTROL_DEVICES`, or `WAVEOS_CONTROL_ROUTES` to comma-separated values to repeat narrower groups. Quote the route list if it contains query strings or hashes. Use a distinct `WAVEOS_CONTROL_RUN` label before combining repeated role and device runs. Set `WAVEOS_RELEASE_BASE` to compare against another verified released commit. `-source.csv` reconciles JSX declarations to browser markers. `-browser.csv` carries individual actions, contexts, and fixture boundaries. `-summary.json` counts the results.

When combining records captured before and after a fix, `WAVEOS_CONTROL_STALE_MARKERS` can name source files to omit from the association with earlier inputs. Its JSON object maps each exact evidence file argument to an array of repo-relative source paths. The browser rows remain in the report.

The browser blocks service workers, external WebSockets, third-party network requests, and unmocked app server calls. It supplies generated inputs and files, dismisses native confirmation prompts, and visits dialogs and menus as they appear. Controls with identical handlers, destinations, and visible state in the same role and layout may point to a representative action. This checks discoverable browser actions. It cannot establish real provider behavior, persisted changes beyond the synthetic responses, or controls that need additional data or browser permissions to appear.

The filmstrip check uses the generated 64 × 112 H.264 color-pattern clip in `fixtures/control-audit-clip.mp4`. Run it with WebKit, or set `WAVEOS_CONTROL_CHROME=1` and use `--project=chrome-audit` for installed Google Chrome. The test skips a browser build without H.264 decoding. Storage and provider interactions are intercepted.

## Asserted workflow replay

The following batch checks invoice CSV and printable output, document download and reopen, Brand Voice persistence, admin and payment refresh, invoice navigation, My Agent handoff and shortcuts, campaign planning, composer scheduling, Creative Studio layer editing and PNG export, and the Crew preparation tools. Omit `-g` to run the full workflow spec. The scheduling responses and payment data come from browser fixtures. The invoice and document tests inspect generated print markup in place of the native print dialog.

```sh
WAVEOS_FIXTURE=1 WAVEOS_CONTROL_AUDIT=1 E2E_BASE_URL=http://127.0.0.1:8082 \
  WAVEOS_CONTROL_RUN=asserted-workflows WAVEOS_CONTROL_LOG=/tmp/waveos-asserted.jsonl \
  npx playwright test tests/e2e/control-workflows.spec.ts \
  -g 'invoice export|document draft|Brand Voice|access audit|builds a campaign|schedules through the composer|payment totals|outstanding invoice|My Agent creative|My Agent campaign|edits layers|personal shoot'
```
