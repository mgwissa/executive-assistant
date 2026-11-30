# Teams Alerts

Implemented on `main`; frontend publication is separate from connecting or
activating the monitor. No SQL, new dependencies, environment variables, provider client
or Edge Function is required. The existing Teams alert schedule and local
checkpoint file remain unchanged. This is a saved-evidence page, not a scheduler
or a complete cloud replacement for the monitor's deduplication ledger.

## Page

Open **Teams alerts** (`/teams-alerts`) in the main navigation. The page shows
saved digests, source-specific requested intervals and successful checkpoints,
metrics/thresholds/measurement windows, direct Teams evidence and last-confirmed
issue state across loaded runs. All display times use America/New_York.

Refresh reloads saved notes only. It never reads Teams, sends a message,
acknowledges/resolves/mutes an alert, changes rules or runs remediation. No
controls manufacture incident resolution. Source status is coverage, not health;
silence, successful access and absence from a later digest never imply recovery.
Post counts are not failed requests; rolling-window metrics are not summed.
An old catch-up observation stays dated and cannot replace a newer issue update.

## Saved input contract

Use the existing audited `note_create` action with a stable per-run dedupe key,
an existing explicitly selected owned work section, and a title starting with
`Teams alert digest`. Do not invent section IDs or auto-create another notebook.
The original monitor remains responsible for authorization, six-channel-only
source access, complete cards/replies, overlap, deduplication, pagination,
backoff, checkpoints, notifications and pending-delivery reconciliation.

One immutable note per run, including no-change checks and failed/partial
attempts. The body may start with the concise readable digest, followed by the
exact marker and a single complete fenced JSON block:

````text
<!-- executive-assistant-teams-alerts:v1 -->
```json
{ ...TeamsAlertRecord... }
```
````

The maintained TypeScript contract and exact six team/channel mappings live in
`src/lib/teamsAlerts.ts`. Required fields:

- `version: 1`, stable `runId`, `startedAtUtc`, `endUtc`, `summary`, `attention`.
  All timestamps are UTC with `Z`. `endUtc` is the fixed monitor run end;
  `startedAtUtc` is the earliest source `fromUtc`, including overlap/catch-up,
  not the wall-clock time spent preparing the report. Unknown attention is null.
- `counts: {newPosts, groupedIssues, observedPosts}`. Complete totals require
  six complete reads and matching issue-group count. `observedPosts` counts new
  deduplicated alert posts in the processed evidence, not all returned overlap
  posts and not failed requests. For ANY partial/failed source, both complete
  totals MUST be null; preserve the observed sample separately.
- `sources`: exactly one row per selected source ID: `core-business`, `funnel`,
  `synthetic`, `application`, `business`, `decision`. Each supplies `sourceId`,
  `status` (`complete|partial|failed`), requested `fromUtc`, fixed `throughUtc`,
  `checkpointUtc` (or null if never established), and `limitations`.
  `throughUtc` is the requested bound, not proof of complete coverage. Complete
  means exhaustive processing through the fixed end with no known source,
  pagination, card, permission or reply/edit limitation and checkpoint at that
  end. Partial/failed reads require specific limitations and retain the actual
  last successful checkpoint. Never skip a preserved gap to make a row green.
- `issues`: material changed groups in this run, not a full active-state reset.
  Each has stable `id`, exact `sourceId`, `rule`, `environment` / `entity` (null
  when unstated), `change` (`new|worsening|recurring|recovered`), `summary`,
  `firstAlertAtUtc`, `lastAlertAtUtc`, `postCount`, `sourceSeverity` (or null),
  `recoveryEvidence` (null unless explicitly recovered), `metrics`, `evidence`.
  `lastAlertAtUtc` includes an explicitly sourced human recovery/update time.
  `postCount` is observed alert posts in this update, not cumulative errors.
  Keep the stable issue identity tied to the actual rule/environment/population;
  use different IDs for distinct buyers, GIDs, services or intervals when the
  evidence does not establish one incident. Never derive a shared root cause
  merely from adjacency or similarly named alerts. Changed identity fields under
  an existing ID are flagged and excluded, not silently merged.
- Each metric preserves `label`, exact `observed` text, `threshold` and
  `interval`; use null when unstated. Separate populations and overlapping
  measurement windows. Do not fabricate a severity, owner, impact or recovery.
- `evidence: {messageId,url}` must be the direct HTTPS
  `teams.microsoft.com/l/message/<selected channel>/<exact message ID>` link.
  No acknowledgement, Take Action, tracking or unrelated-channel links.
  A recovered update requires explicit nonempty `recoveryEvidence` supported by
  the linked message. No recovery inferred from a title, age or silence.

The note-create bridge caps the ENTIRE note at 50,000 characters. Keep records
concise without omitting material metrics, populations or evidence. This version
does not support multipart reports: if complete material evidence cannot fit,
do not truncate and claim success. Preserve the unsaved prepared result and
unprocessed checkpoints in the monitor's existing durable ledger and report the
specific save limitation. The parser rejects missing fields, duplicate source or
issue rows, malformed links and inconsistent totals. Identical run copies merge
by stable ID; conflicting copies are excluded with a visible warning.

Save and verify the audited note/action receipt BEFORE marking the panel save
successful. Reuse that receipt on interruption; do not append a duplicate run.
Page storage does not prove a chat notification was delivered and is not the
authority to change notification status. Monitor memory alone is not durable.
No production history was imported or synthetic baseline created by this feature.

## Loading, boundaries and validation

The store explicitly filters owner + title, reads 200 notes per page in newest
creation order with stable ID ordering and uses a 10,000-note cap plus sentinel.
Truncated history, invalid records and load failures are visible; summary totals
are withheld and unresolved-history counts are qualified. Failures retain prior
loaded evidence and its timestamp. Account switches/sign-out invalidate pending
requests. Audited note creates/appends refresh the loaded page; a failed refresh
keeps the audit cursor for retry. Existing production note RLS remains required.

Run `npm run test:teams-alerts`, `npm run test:plan`, `npm run lint` and
`npm run build`. Model/store/render tests cover incomplete/zero samples,
explicit recovery and later recurrence, old catch-up, duplicate/conflicting
runs, exact source scope, malicious links/text, pagination, failed pages,
account switching/sign-out and bounded-history sentinels.

`teams-alerts-preview.html` is a dev-only account-free preview with entirely
fictional metrics/messages. It is not a production build entry. Never bundle
the private monitor state, real alert bodies, credentials or customer data.
Security validation is baseline review only: no dedicated scanner is configured
and no live provider or authenticated production verification is implied.

Activation/migration to Dot is separate: first publish the frontend through the
owner's Git workflow, then explicitly add the saved-report contract to the one
authorized monitor. Preserve/migrate its full dedupe/checkpoint/pending-delivery
ledger and verify one active schedule. Do not treat this page as authorization
to start another monitor, reset history, alter source scope or change cadence.
