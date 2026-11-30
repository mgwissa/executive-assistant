# Hosted agent connection

The app exposes a hosted, per-user MCP server. Codex connects to the deployed
public Vercel `/mcp` endpoint with OAuth; users do not clone this repository, run a local
bridge, or copy long-lived API tokens.

## Project setup

1. Apply migrations through `2026-09-21_053_safe_calendar_sync.sql`.
2. In Supabase Dashboard, open **Authentication -> OAuth Server**:
   - enable the OAuth server;
   - set the authorization path to `/oauth/consent`;
   - enable dynamic client registration for MCP clients.
3. Confirm the Auth site URL points to the deployed web app and that
   `/oauth/consent` is handled by the SPA host.
4. Set the MCP function's canonical public resource and deploy the functions:

   ```bash
   supabase secrets set MCP_PUBLIC_URL=https://executive-assistant-chi.vercel.app/mcp
   supabase functions deploy agent-connections
   supabase functions deploy codex-api
   supabase functions deploy executive-assistant-mcp
   supabase functions deploy sync-outlook-calendar
   ```
5. Deploy the Vercel app. Its `/mcp` rewrite proxies the Edge Function without
   exposing the project-specific Supabase function URL as the plugin identity.
   `VITE_MCP_PUBLIC_URL` controls the setup address displayed in Profile; it must
   match `MCP_PUBLIC_URL`. Both default/setup examples use
   `https://executive-assistant-chi.vercel.app/mcp`. Do not give clients the
   internal Supabase function URL when the public resource is the Vercel URL.

Use an asymmetric JWT signing key for the Supabase project. The MCP endpoint
validates every access token with Supabase Auth and requires the OAuth
`client_id` to match an explicitly approved, non-revoked connection owned by
that user.

## User setup

1. In ChatGPT/Codex developer mode, add
   `https://executive-assistant-chi.vercel.app/mcp` as a Streamable HTTP MCP
   server using OAuth.
2. Save the server and restart the ChatGPT desktop app or Codex extension.
3. Select **Authenticate**, sign into the app, verify the client identity and
   redirect destination, review the requested capabilities, and approve access.
4. Open **Profile -> Agent connections** in the deployed app whenever you want
   to review or revoke approved clients.

The Profile page lists approved clients and can revoke them. Revocation first
blocks the client in the app's own connection table and then revokes the
Supabase OAuth grant.

### Connection recovery and approval identity

- An OAuth approval is permission, not proof of a live agent connection. Profile
  displays each client ID, local access status, and the last authenticated workspace
  request. It cannot inspect or renew the login stored inside the MCP client.
- Separate registrations may share a display name. Do not merge or revoke clients
  solely because they are all named Codex. Identify the client and its usage first.
- Keep one configured server for this workspace per client configuration. Reuse
  the existing Vercel `/mcp` entry; disable obsolete direct-Supabase entries instead
  of repeatedly adding replacements.
- Renew an expired login with Authenticate in the client, or
  `codex mcp login <your-server-name>` in a normal terminal. Approve access in the
  browser. Verify `get_workspace_context` afterwards; a saved approval alone is
  not a successful test. If refresh fails again, inspect the client error and
  authorization-server response rather than assuming another registration fixes it.
- Deploy the updated `agent-connections` function for owner-scoped activity
  metadata (`action: list`). This returns only client ID, last request, and local
  revocation time; the private table and token columns remain inaccessible. The
  frontend still lists/revokes grants if that metadata endpoint is unavailable,
  but explicitly labels their workspace-access status as unknown.
- Run `npm run test:connections` for setup URL, approval-state, and metadata
  authorization regressions. No new migration is needed for this update.

## Exposed tools

- `get_workspace_context`: refreshes Outlook first, then reads the schedule, open/recent work, focus queue,
  note index and linked excerpts, briefings, and recent audited activity.
- `search_notes`: performs a bounded search when the normal context does not
  contain enough detail.
- `list_trashed_tasks`: explicit Trash review only; returns 50 owned task references
  and a `nextOffset` while `hasMore` is true. Trash is not an active-work backlog.
- `apply_workspace_actions`: creates/updates/completes tasks, reorders the focus
  queue, creates notes, appends explicitly approved context to existing notes,
  marks meeting notes triaged or reopened, moves ordinary notes into or out of
  the Scratch inbox, merges one private owned notebook into another, creates
  workstreams, assigns/unassigns individual note links, and writes
  briefings through the existing audited mutation engine.

Every mutation creates an `agent_runs` row and an `agent_actions` row per
applied change. Ordinary edits remain reversible. `notebook_merge` is the narrow
exception: it preserves every section and note in the destination before it
removes the empty private source notebook, but the source container is not
automatically recreated by Undo. The endpoint cannot permanently delete tasks or arbitrarily
rewrite existing BlockNote documents. A `note_append` action
accepts `noteId` and `content`; content may use headings, paragraphs, bullets,
and numbered items. It preserves existing blocks and refuses concurrent edits.
The workspace context exposes `meetingNotesNeedingTriage`. After the user and
agent have captured any decisions, tasks, follow-ups, and durable context, a
`note_triage` action with `noteId` and `triaged: true` clears that note from the
Meeting inbox; `triaged: false` reopens it.
The context also exposes `scratchNotes`. A `note_scratch` action with `noteId`
and `scratch: true` moves an ordinary note into the cleanup inbox without
changing its notebook or section; `scratch: false` promotes it back into the
durable library. Meeting notes continue to use their separate triage lifecycle.
For explicitly approved consolidation, `notebook_merge` requires exact
`sourceNotebookId` and `destinationNotebookId` values returned by context. Both
must be private notebooks owned by the authenticated user; shared notebooks and
notebooks with active invites are refused.

### Recoverable task deletion (migration 054)

An explicit request to delete an unambiguously identified standalone task permits
`task_delete` with `taskId`, the exact `expectedUpdatedAt` from fresh context, and
a stable `dedupeKey`. This moves the row to Trash; it is not completion or permanent
deletion. `task_restore` uses the same fields from `list_trashed_tasks`. Only one
Trash/Restore action is allowed per request. Never infer cleanup from age or silently
restore dropped work. No note, notebook, calendar, ADO or bulk-deletion API is added.

Data, focus-reference removal, and the complete audit snapshot commit atomically
through `apply_task_trash_action`. UI actions use owner-only `set_task_trashed`.
Activity Undo uses `undo_agent_task_lifecycle_action` with current-state checks; a
changed task is refused, not overwritten. Restore preserves IDs, context, dates and
relationships, does not re-pin focus, and suppresses replay of past timed reminders.
The lifecycle audit stores raw DB rows under `before.task` / `after.task`, alongside
the associated `focus_queue` snapshots. Old permanent-deletion logs require manual
recovery review, not blind reinsertion. No purge or retention expiry is enabled.

Apply `2026-10-19_054_task_trash.sql` first. Then deploy the frontend, `codex-api`,
`executive-assistant-mcp`, `memory-sync`, `send-daily-digest`,
`send-due-time-reminders`, and `send-task-escalation`. Refresh MCP discovery.
Normal task context and operational readers exclude Trash. The vector-search
function also filters trashed tasks to guard against in-flight indexing.
Run `npm run test:trash`, the existing test suites, lint, and build before release.

### Explicit task priority

Use `task_update` with an owned `taskId` and `patch: {"priority": "low"}` when
the user explicitly asks to deprioritize a task. Accepted values are `critical`,
`urgent`, `high`, `normal`, and `low`; their UI labels are Critical, Important,
Active, Routine, and Later. `task_create` also accepts `task.priority`, defaulting
to `normal` when omitted. Invalid values (including null) are rejected.

Priority never implies a deadline, review date, completion, or focus position.
For "low priority with no deadline", explicitly include `"due_date": null` in
the same patch; otherwise existing dates remain untouched. Do not infer priority
changes from overdue work or automatically escalate tasks.

The server updates `priority_set_at` only when priority changes and records both
fields for audit rollback and Undo. Clients cannot supply that timestamp. A
same-priority-only update returns `skipped: "unchanged"` without a task write or
audit action. Existing dedupe keys still make retries safe. The existing opt-in
critical-task notification trigger is unchanged.

No database migration is required. Deploy `codex-api` and
`executive-assistant-mcp`, then refresh the client's tool definitions so the new
priority contract is visible. Run `npm run test:tasks`, `npm run lint`, and
`npm run build` before deployment; task tests use an isolated in-memory database
double, not live workspace data.

### Calendar refresh before context

Every context request attempts to fetch the saved published Outlook feed before
querying calendar events. An active `workspace:write` grant is required for the
refresh; a read-only grant still reads cached context. No automation prompt or
new MCP tool is needed. Refresh the client's tool definitions after deployment:
`get_workspace_context` now declares its audited write/network side effects.

Read `context.calendarSync`: `status`, `lastSyncedAt`, `message`, and (on success)
`coverageStart` / `coverageEnd`. Only `synced` confirms this attempt succeeded.
`failed`, `superseded`, `not_authorized`, and `not_configured` do not establish an
empty calendar. Check `calendarWindow.truncated` too. Published ICS is a snapshot;
we can force a new fetch, not force Outlook to publish a recent edit immediately.

Migration 053 adds stable Outlook identity/soft-retirement columns and a
service-only RPC. Meeting updates, linked occurrence keys, sync timestamp and
audit commit together. IDs, notes, tasks, flags, and debrief history survive syncs;
removed meetings leave the active schedule without deleting their history.
Existing legacy rows can be adopted only by an unambiguous exact match, since the
old importer did not store Outlook UIDs. Already-changed legacy rows need review.
Sync actions are audited but not blindly undoable: Outlook remains authoritative.

Deploy **migration 053 first**, then `sync-outlook-calendar`, `codex-api`,
`executive-assistant-mcp`, `send-daily-digest`, and the frontend (the normal push
workflow deploys Edge Functions). Never push the new functions before the
migration is applied. Run `npm run test:calendar`, `npm run lint`, and
`npm run build` locally. Do not apply the migration to production as a test.

### Workstream actions

Use `workstream_create` with `workstream: {name, description?}`. Names are trimmed
and must be 1–100 characters. An existing case-insensitive name returns its
`targetId` with `skipped: "unchanged"`; it does not rename or edit that workstream.
Use that returned ID in a **subsequent** request:

```json
{
  "kind": "note_workstream",
  "noteId": "<owned note ID from context>",
  "workstreamId": "<existing or newly returned workstream ID>",
  "assigned": true,
  "dedupeKey": "<stable key for this agreed change>"
}
```

`assigned: false` removes only this link. This is a state-setting action, never a
toggle or replacement of all memberships. It does not change note text, blocks,
notebook/section, Scratch, or meeting triage. Foreign notes/workstreams are refused.
No-ops do not create audit actions. A repeated dedupe key returns the original
action/target IDs without reapplying it, even if the action was subsequently undone.

Migration 052 adds service-only `apply_agent_workstream_action` and signed-in,
owner-only `undo_agent_workstream_action`. Data and audit writes are transactional.
Undo requires membership to still match the recorded resulting state; creation
can only be undone while the workstream is unchanged and has no linked notes.
Undo never deletes notes or other workstream memberships. Membership undo is a
current-state check, not a history of intervening manual edits.

Deploy migration 052 **before** `codex-api` and `executive-assistant-mcp`, then the
web app for activity labels, Undo, and automatic workstream-store refresh. Existing
OAuth connections continue to work; refresh the client's tool definitions if it
still shows the older action instructions.

Run `npm run test:workstreams` (Node 22.13+) to exercise the actual migrations in
isolated PostgreSQL via PGlite, including ownership, no-ops, audit rollback, and Undo.

This integration does not poll and does not call a model. The connected MCP
client decides when to read context or request an agreed workspace change.

## Reusable plugin package

`plugins/executive-assistant` is the publishable ChatGPT/Codex plugin. It binds
the hosted MCP server to the `refresh-morning-workspace` skill so the same
morning-planning behavior is available to every authorized user without a repo
clone or local files.

For pre-publication testing, enable ChatGPT developer mode, add the public
`/mcp` endpoint, and complete OAuth with a test account. Before directory
submission, verify the deployed privacy and terms pages, then place the token
generated by the submission flow at
`public/.well-known/openai-apps-challenge` and redeploy. Each user installs the
approved plugin and grants access to only their own workspace.

## Morning refresh automation

After installing and authenticating the plugin in ChatGPT web, create a weekday
7:30 AM scheduled task that uses the bundled `refresh-morning-workspace` skill.
The web task runs in OpenAI's cloud when the user's computer is off. Keep the
desktop automation only as a fallback; it requires the local computer and Codex
app to be available.

The automation should read `get_workspace_context`, use `search_notes` only when
the normal snapshot points to a specific context gap, and then make one audited
`apply_workspace_actions` request that:

- writes or replaces the current local date's morning briefing;
- refreshes the focus queue with at most five ranked outcomes;
- includes a concise reason and concrete next action for every focus item;
- respects real deadlines, arrived review dates, and genuinely external
  `waiting_on` ownership; and
- does not create or complete tasks unless the available evidence is explicit.

The run should finish with a short conversational summary of what changed and
which uncertainties, if any, need the owner's input. Reruns are safe because the
briefing store is keyed by user, kind, and date, while focus reordering replaces
the current plan and every mutation is audited.

### Save answers in the daily plan

Today leads with the first active item in `profiles.focus_queue`, not a second
backlog ranking. The separate Watchouts sidebar is removed. Real deadlines
remain visible through Work; overdue records are not automatically today's plan.

Use the current morning brief's `stats.dayPlan` for structured decisions shared
with the home screen and `get_workspace_context`. To record a calendar choice,
write `meetingChoices: [{ meetings: [{eventId,title,startAt,endAt},
{eventId,title,startAt,endAt}], selectedEventId }]`. Copy the exact conflicting
occurrence snapshots from context (end = start + duration). This records the
owner's attendance intent, not a cancellation or Outlook edit. The app stops
asking only while both snapshots still match; schedule or title changes
invalidate the answer. Other invites stay visible as "Not attending".

`questions` contains at most three `{id,prompt,taskId?,status}` records, with
status `open` or `resolved`. Capture only concrete, materially relevant gaps;
resolve the stable ID after the owner answers and preserve confirmed task
context. Do not reopen unchanged answered questions or deferred scope. The
home screen shows one unresolved question at a time, answered in Codex.

`brief_write` merges stats and preserves omitted dayPlan fields on reruns.
Use an explicit empty array to clear one field. All writes use the existing
audited brief action and Undo contract. No database migration is required;
deploy the frontend, `codex-api`, and `executive-assistant-mcp` together and
refresh tool discovery. Verify with `npm run test:plan`.

If the agent's sandbox cannot write Git metadata, the owner can run
`codex/deploy-saved-plan.ps1` from normal PowerShell after explicit deployment
approval. It stages only this change's listed files, refuses an existing staged
index or newer remote main, and stops on errors. A successful push starts the
existing Vercel/GitHub deployments; it does not itself establish they succeeded.

### Refinement progress and whole-review archive (migrations 058–059)

The owner tracks refinement follow-ups and story updates in `/refinements` with
Not started, In progress and Complete, and can reopen completed items. These
human decisions live separately from transcript evidence and recorded ADO state.
The app never publishes an ADO change or completes a linked task as a side effect.

Archive refinement hides an entire review from the default Active meeting list;
Archived and All retain access to its evidence and Restore refinement brings it
back. This is one independent `meeting` / `review` progress decision: `complete`
means archived and `not_started` means active. It never completes or resets the
review's individual items. Finishing all items does not automatically archive it.
Structured reviews use their existing source ID across note copies. Earlier
recap-only notes use `legacy-note:<note UUID>`; do not guess a new source identity
for invalid/conflicting structured records, which remain visible for repair.

`get_workspace_context` and `search_notes` return `refinementProgress` with saved
items and explicit availability/completeness metadata. Match `source_id`,
`item_kind` and `item_id`; a note ID is only a source anchor. Keep same-outcome IDs
stable across rereviews. Complete items remain out of follow-up proposals;
`not_started` is an explicit reopen. If progress is unavailable or truncated,
missing rows are unknown: do not infer permission to replay completed intake.
An archived `meeting/review` row keeps the entire matching source out of active
follow-up proposals, including unfinished children. Restoring a review preserves
each child's saved progress. A later conversion of a legacy recap to a new explicit
source ID is a different identity; it does not silently merge archive decisions.

There is no agent progress-write tool. The UI uses owner-only
`set_refinement_progress`, with version conflicts requiring a refresh. OAuth
agents cannot use direct table access or this owner RPC; the bridge has SELECT
only. Apply `2026-11-23_058_refinement_progress.sql` before deploying the frontend,
`codex-api` and `executive-assistant-mcp`. Refresh tool discovery after deployment.
Run `npm run test:refinements`, the calendar/task/plan regressions, Edge type-checks,
lint and build. Local fixtures never use live accounts or provider writes.

For archive activation, apply only `2026-11-30_059_refinement_archive.sql` after
058 is already present, then deploy `codex-api` and `executive-assistant-mcp`
before the frontend can create meeting decisions. An old bridge rejects the new
kind and reports progress unavailable. Refresh MCP discovery afterward. Archive
requires that activation; do not replay migration 058. Migration 059 and the
archive-compatible bridges were activated on November 30 before the frontend push.
