# WaveOS implementation and preview handoff

## Phase 1 · Verify Supabase

Identify the database used by the intended preview and inspect its applied migrations, tables, policies and grants. Start with 20261119020000_social_post_performance_storage.sql. It defines social_post_metric_observations, social_metric_backfill_runs and social_lead_conversions with row-level security. Check subsequent migrations before proposing schema changes. Verify workspace isolation, authorized lead management, provider-only metric writes and recipient-specific bell access with separate test identities. Record the target environment and results before starting a provider sync. The repository migration is confirmed. Verification of the deployed policies is pending because the connected Supabase account denied the read-only schema query.

## Phase 2 · Reconcile and test GitHub code

Compare the working tree with dr3amwavemedia/waveos-content-hub main. At handoff the local base was c34ea9e and remote main was 71babf7. Review the local changes and preserve independent work. Trace the existing Zernio account adapter through observation storage, the workspace-scoped performance query and the Analytics cards. Once the schema is verified, sync one authorized Dream Wave Media account and compare provider post IDs, dates, metric values and coverage with the stored rows and UI. Check that retrying the same sync preserves totals. Record missing provider fields and historical coverage.

Exercise the recent-posts landing view, full analytics, each platform and account, 7/30/90/180/365-day windows and the previous-period comparison. Verify Instagram emphasizes impressions, reach, views and comments. Check the difference between zero and missing data. Confirm lead actions, confirmed leads and lifetime metrics for posts published in a period are clearly labeled. Run unit tests, type checking, a production build and mobile and desktop interaction checks against the reviewed revision.

For My Agent, exercise typed and spoken post requests, platform and format selection, caption editing and campaign creation. Verify that audience questions, current goals and sample captions influence drafts and that example prices and unsupported performance claims do not carry over. Check that campaign plans name a measurable platform-specific test. Record the reviewed Git commit and the matching preview revision.

## Phase 3 · Lovable prompt

Open the existing WaveOS Dashboard project. Use the reviewed GitHub revision and the verified preview database from phases 1 and 2. Confirm both before editing. Work in preview and preserve the existing WaveOS theme.

Walk the actual signed-in Analytics experience on mobile and desktop. Start with the three most recent posts. Open View full analytics, select Dream Wave Media Facebook, then Instagram, and walk 7, 30, 90, 180 and 365 days. Check the selected account, date range, post cards, previous-period comparisons and coverage. Match one real post and its available metrics to the provider and stored observation. Show impressions, reach, views and comments for the selected platform. Show Facebook clicks when supplied. Keep Instagram clicks and messages out of its performance summary. Make missing history explicit. Verify platform switches clear the previous account selection and workspace-wide totals stay clearly labeled.

Walk My Agent from a typed brief to an editable draft and from a campaign goal to a measurable content plan. Check that the chosen format reaches the generator, the saved Brand Voice informs the output, and the edited caption survives saving. Use a test draft. Leave publishing and production deployment for a separate release decision.

Return a short table with the preview revision, account, range, expected result, observed result and remaining issue. Separate verified behavior from missing data and access blockers. Propose fixes only for reproduced gaps in the reviewed revision.
