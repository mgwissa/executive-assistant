import { TEAMS_ALERT_MARKER, TEAMS_ALERT_SOURCES } from '../lib/teamsAlerts.ts';
import type { TeamsAlertNote, TeamsAlertRecord, TeamsIssue } from '../lib/teamsAlerts';

// Fictional local fixtures only. Never import the monitor's private local state.
export const sampleTeamsIssue: TeamsIssue = {
  id: 'fictional-coverage-rule:production:example', sourceId: 'business', rule: 'Example buyer coverage below minimum',
  environment: 'Production (source-reported)', entity: 'Fictional buyer', change: 'recurring',
  summary: 'Coverage rose slightly but remains below the stated minimum. No explicit recovery was reported.',
  firstAlertAtUtc: '2026-11-30T14:10:00Z', lastAlertAtUtc: '2026-11-30T16:10:00Z', postCount: 3,
  sourceSeverity: 'Warning', recoveryEvidence: null,
  metrics: [{ label: 'Coverage', observed: '62.8% (previously 62.1%)', threshold: 'Minimum 65%', interval: null }],
  evidence: { messageId: 'fictional-message-one', url: `https://teams.microsoft.com/l/message/${encodeURIComponent(TEAMS_ALERT_SOURCES[4].channelId)}/fictional-message-one` },
};
export function sampleTeamsRun(overrides: Partial<TeamsAlertRecord> = {}): TeamsAlertRecord {
  const endUtc = '2026-11-30T17:00:00Z';
  return {
    version: 1, runId: `fictional:${endUtc}`, startedAtUtc: '2026-11-30T15:50:00Z', endUtc,
    summary: 'Recurring coverage alerts remain below the stated minimum. The available source read is complete for this saved interval; this does not establish system health.',
    attention: 'Check whether the reported coverage population is expected before treating the repeated posts as separate failures.',
    counts: { newPosts: 3, groupedIssues: 1, observedPosts: 3 },
    sources: TEAMS_ALERT_SOURCES.map(source => ({ sourceId: source.id, status: 'complete', fromUtc: '2026-11-30T15:50:00Z', throughUtc: endUtc, checkpointUtc: endUtc, limitations: [] })),
    issues: [sampleTeamsIssue], ...overrides,
  };
}
export function sampleTeamsNote(record = sampleTeamsRun(), id = 'fictional-teams-note'): TeamsAlertNote {
  return { id, title: `Teams alert digest · ${record.endUtc}`, updated_at: record.endUtc,
    content: `${record.summary}\n\n${TEAMS_ALERT_MARKER}\n\x60\x60\x60json\n${JSON.stringify(record)}\n\x60\x60\x60` };
}
export function partialTeamsRun(): TeamsAlertRecord {
  const record = sampleTeamsRun();
  return { ...record, runId: 'fictional:partial', summary: 'Coverage alerts repeat in the available sample. Funnel results were capped and the remaining interval is not completely processed.',
    counts: { newPosts: null, groupedIssues: null, observedPosts: 3 },
    sources: record.sources.map(s => s.sourceId === 'funnel' ? { ...s, status: 'partial', checkpointUtc: '2026-11-30T16:00:00Z',
      limitations: ['100-post result cap; no continuation was returned. Reply completeness is unavailable. Checkpoint retained for later catch-up.'] } : s) };
}
