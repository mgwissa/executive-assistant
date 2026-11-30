/** Read-only projection of saved monitor evidence. No Teams client or scheduler. */
export const TEAMS_ALERT_MARKER = '<!-- executive-assistant-teams-alerts:v1 -->';
export const TEAMS_ALERT_SOURCES = [
  { id: 'core-business', name: 'Core Business', teamId: '8e08936d-5d29-4ef3-8b05-2b73f2da8dbf', channelId: '19:QGgMuSlSwCqYy_TPyI7ht3va82HlSlILdfgwPM_Uv9E1@thread.tacv2' },
  { id: 'funnel', name: 'Funnel Alerts', teamId: '2dc60bd6-77bd-4055-93a7-ed4501c35fbd', channelId: '19:70b6a20ab53640bbbe82dfbc1ff2c27a@thread.tacv2' },
  { id: 'synthetic', name: 'Synthetic Monitoring Failure Alerts', teamId: '2dc60bd6-77bd-4055-93a7-ed4501c35fbd', channelId: '19:ea72ad63ceb14764b294fbad123fbdf6@thread.tacv2' },
  { id: 'application', name: 'Clarion Application Monitor', teamId: 'a42ad601-36af-43e7-b08e-0bc5707018f7', channelId: '19:84e2f5766af84fcb99fac43531b5d6af@thread.tacv2' },
  { id: 'business', name: 'Clarion Business Monitor', teamId: 'a42ad601-36af-43e7-b08e-0bc5707018f7', channelId: '19:a3a94cc191de40788c633aae1c834af7@thread.tacv2' },
  { id: 'decision', name: 'Clarion Decision Monitor', teamId: 'a42ad601-36af-43e7-b08e-0bc5707018f7', channelId: '19:f88c766a77be482098c6a4e26e8cd5f3@thread.tacv2' },
] as const;
export type TeamsSourceId = typeof TEAMS_ALERT_SOURCES[number]['id'];
export type TeamsAlertNote = { id: string; title: string; content: string; updated_at: string };
export type TeamsCoverage = {
  sourceId: TeamsSourceId; status: 'complete' | 'partial' | 'failed';
  fromUtc: string; throughUtc: string; checkpointUtc: string | null; limitations: string[];
};
export type TeamsIssue = {
  id: string; sourceId: TeamsSourceId; rule: string; environment: string | null; entity: string | null;
  change: 'new' | 'worsening' | 'recurring' | 'recovered'; summary: string;
  firstAlertAtUtc: string; lastAlertAtUtc: string; postCount: number;
  sourceSeverity: string | null; recoveryEvidence: string | null;
  metrics: { label: string; observed: string; threshold: string | null; interval: string | null }[];
  evidence: { messageId: string; url: string };
};
export type TeamsAlertRecord = {
  version: 1; runId: string; startedAtUtc: string; endUtc: string;
  summary: string; attention: string | null;
  counts: { newPosts: number | null; groupedIssues: number | null; observedPosts: number };
  sources: TeamsCoverage[]; issues: TeamsIssue[];
};
export type TeamsAlertRun = TeamsAlertRecord & { noteIds: string[]; complete: boolean };
export type SavedTeamsIssue = TeamsIssue & { runId: string; noteId: string; savedThroughUtc: string };
export type TeamsAlertsModel = { runs: TeamsAlertRun[]; incidents: SavedTeamsIssue[]; warnings: string[] };
export const emptyTeamsAlertsModel = (): TeamsAlertsModel => ({ runs: [], incidents: [], warnings: [] });

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 2000): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const optionalText = (v: unknown, max = 2000): v is string | null => v === null || text(v, max);
const time = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(v) && Number.isFinite(Date.parse(v));
const count = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const sourceId = (v: unknown): v is TeamsSourceId => TEAMS_ALERT_SOURCES.some(s => s.id === v);

/** Only an evidence message in the selected channel; never acknowledgement/action URLs. */
export function isTeamsEvidenceUrl(value: unknown, source: TeamsSourceId, messageId: string): value is string {
  if (!text(value, 4096) || /[\s\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    const parts = url.pathname.split('/').map(decodeURIComponent);
    const selected = TEAMS_ALERT_SOURCES.find(s => s.id === source);
    return url.protocol === 'https:' && url.hostname === 'teams.microsoft.com' && !url.port
      && !url.username && !url.password && !url.hash && parts.length === 5
      && parts[1] === 'l' && parts[2] === 'message' && parts[3] === selected?.channelId && parts[4] === messageId;
  } catch { return false; }
}

function validIssue(v: unknown, end: string): v is TeamsIssue {
  if (!object(v) || !text(v.id, 240) || !sourceId(v.sourceId) || !text(v.rule, 300)
    || !optionalText(v.environment, 200) || !optionalText(v.entity, 300)
    || !['new', 'worsening', 'recurring', 'recovered'].includes(String(v.change))
    || !text(v.summary, 4000) || !time(v.firstAlertAtUtc) || !time(v.lastAlertAtUtc)
    || Date.parse(v.firstAlertAtUtc) > Date.parse(v.lastAlertAtUtc) || Date.parse(v.lastAlertAtUtc) > Date.parse(end)
    || !count(v.postCount) || !optionalText(v.sourceSeverity, 100) || !optionalText(v.recoveryEvidence, 2000)
    || (v.change === 'recovered' && !text(v.recoveryEvidence, 2000))
    || !object(v.evidence) || !text(v.evidence.messageId, 200)
    || !isTeamsEvidenceUrl(v.evidence.url, v.sourceId, v.evidence.messageId)
    || !Array.isArray(v.metrics) || v.metrics.length > 25) return false;
  return v.metrics.every(m => object(m) && text(m.label, 300) && text(m.observed, 500)
    && optionalText(m.threshold, 500) && optionalText(m.interval, 500));
}

/** One immutable run per note. Malformed or conflicting evidence is never an all-clear. */
export function parseTeamsAlertRecord(note: TeamsAlertNote): TeamsAlertRecord | null {
  if (!note.content.includes(TEAMS_ALERT_MARKER)) return null;
  if (note.content.split(TEAMS_ALERT_MARKER).length !== 2) throw new Error('Expected one saved run per note.');
  const block = note.content.match(/<!-- executive-assistant-teams-alerts:v1 -->\s*\r?\n```json\s*\r?\n([\s\S]*?)\r?\n```/);
  if (!block || block[1].length > 500_000) throw new Error('Missing or oversized saved run.');
  const v: unknown = JSON.parse(block[1]);
  if (!object(v) || v.version !== 1 || !text(v.runId, 240) || !time(v.startedAtUtc) || !time(v.endUtc)
    || Date.parse(v.startedAtUtc) > Date.parse(v.endUtc) || !text(v.summary, 6000) || !optionalText(v.attention, 2000)
    || !object(v.counts) || !(v.counts.newPosts === null || count(v.counts.newPosts))
    || !(v.counts.groupedIssues === null || count(v.counts.groupedIssues)) || !count(v.counts.observedPosts)
    || !Array.isArray(v.sources) || v.sources.length !== TEAMS_ALERT_SOURCES.length
    || !Array.isArray(v.issues) || v.issues.length > 250) throw new Error('Invalid saved run fields.');
  const seen = new Set<string>();
  for (const s of v.sources) {
    if (!object(s) || !sourceId(s.sourceId) || seen.has(s.sourceId)
      || !['complete', 'partial', 'failed'].includes(String(s.status))
      || !time(s.fromUtc) || !time(s.throughUtc) || Date.parse(s.fromUtc) > Date.parse(s.throughUtc)
      || Date.parse(s.throughUtc) !== Date.parse(v.endUtc)
      || !(s.checkpointUtc === null || time(s.checkpointUtc) && Date.parse(s.checkpointUtc) <= Date.parse(v.endUtc))
      || !Array.isArray(s.limitations) || s.limitations.length > 30 || !s.limitations.every(l => text(l, 2000))
      || (s.status === 'complete' && (s.checkpointUtc === null || Date.parse(String(s.checkpointUtc)) !== Date.parse(v.endUtc) || s.limitations.length > 0))
      || (s.status !== 'complete' && s.limitations.length === 0)) throw new Error('Invalid six-source coverage.');
    seen.add(s.sourceId);
  }
  const complete = v.sources.every(s => object(s) && s.status === 'complete');
  if (Date.parse(v.startedAtUtc) !== Math.min(...v.sources.map(s => Date.parse(String(s.fromUtc))))) throw new Error('Run start must preserve the earliest source catch-up interval.');
  if (!complete && (v.counts.newPosts !== null || v.counts.groupedIssues !== null)) throw new Error('Partial coverage cannot have complete totals.');
  if (complete && (v.counts.newPosts === null || v.counts.groupedIssues === null
    || v.counts.observedPosts !== v.counts.newPosts || v.counts.groupedIssues !== v.issues.length)) throw new Error('Complete totals are inconsistent.');
  const issueIds = new Set<string>();
  for (const issue of v.issues) {
    if (!validIssue(issue, v.endUtc)) throw new Error('Invalid issue fields, recovery evidence or Teams message link.');
    const key = JSON.stringify([issue.sourceId, issue.id]);
    if (issueIds.has(key)) throw new Error('Duplicate issue identity within a run.');
    issueIds.add(key);
  }
  return v as TeamsAlertRecord;
}

// Canonical key ordering prevents harmless JSON field ordering from making a duplicate conflict.
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (object(value)) return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}

export function buildTeamsAlertsModel(notes: TeamsAlertNote[]): TeamsAlertsModel {
  const model = emptyTeamsAlertsModel();
  const records = new Map<string, { record: TeamsAlertRecord; fingerprint: string; noteIds: string[] }>();
  const conflicts = new Set<string>();
  for (const note of notes) {
    try {
      const record = parseTeamsAlertRecord(note);
      if (!record) { model.warnings.push(`Saved note “${note.title}” has no structured run; open it in Notes for the original evidence.`); continue; }
      const fingerprint = stable(record);
      const previous = records.get(record.runId);
      if (previous && previous.fingerprint !== fingerprint) conflicts.add(record.runId);
      else if (previous) previous.noteIds.push(note.id);
      else records.set(record.runId, { record, fingerprint, noteIds: [note.id] });
    } catch {
      model.warnings.push(`Saved note “${note.title}” could not be validated. History and totals may be incomplete; review the original in Notes.`);
    }
  }
  for (const [runId, entry] of records) {
    if (conflicts.has(runId)) { model.warnings.push(`Conflicting copies of run “${runId}” were excluded. Review the saved notes.`); continue; }
    model.runs.push({ ...entry.record, noteIds: entry.noteIds.sort(), complete: entry.record.sources.every(s => s.status === 'complete') });
  }
  model.runs.sort((a, b) => Date.parse(b.endUtc) - Date.parse(a.endUtc) || a.runId.localeCompare(b.runId));
  const incidents = new Map<string, SavedTeamsIssue>();
  // Omission, no new posts and source failure never close an unresolved issue.
  for (const run of [...model.runs].reverse()) for (const issue of run.issues) {
    const key = JSON.stringify([issue.sourceId, issue.id]);
    const previous = incidents.get(key);
    if (previous && (previous.rule !== issue.rule || previous.environment !== issue.environment || previous.entity !== issue.entity)) {
      model.warnings.push(`Issue identity “${issue.id}” changed rule, environment or population. Conflicting update excluded; review the source notes.`);
      continue;
    }
    if (!previous || Date.parse(issue.lastAlertAtUtc) >= Date.parse(previous.lastAlertAtUtc)) {
      incidents.set(key, { ...issue,
        firstAlertAtUtc: previous && Date.parse(previous.firstAlertAtUtc) < Date.parse(issue.firstAlertAtUtc) ? previous.firstAlertAtUtc : issue.firstAlertAtUtc,
        runId: run.runId, noteId: run.noteIds[0], savedThroughUtc: run.endUtc });
    }
  }
  model.incidents = [...incidents.values()].sort((a, b) => Date.parse(b.lastAlertAtUtc) - Date.parse(a.lastAlertAtUtc));
  return model;
}
