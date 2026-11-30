import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TEAMS_ALERT_MARKER, TEAMS_ALERT_SOURCES, buildTeamsAlertsModel, parseTeamsAlertRecord, isTeamsEvidenceUrl } from '../src/lib/teamsAlerts.ts';
import { partialTeamsRun, sampleTeamsIssue, sampleTeamsNote, sampleTeamsRun } from '../src/editor-test/teamsAlertsFixtures.ts';

const model = (...records) => buildTeamsAlertsModel(records.map((r, i) => sampleTeamsNote(r, `note-${i}`)));
test('complete and partial saved runs keep totals distinct from observed samples', () => {
  const complete = model(sampleTeamsRun());
  assert.equal(complete.runs[0].complete, true);
  assert.equal(complete.runs[0].counts.newPosts, 3);
  const partial = model(partialTeamsRun());
  assert.equal(partial.runs[0].complete, false);
  assert.equal(partial.runs[0].counts.newPosts, null);
  assert.equal(partial.runs[0].sources.find(s => s.sourceId === 'funnel').checkpointUtc, '2026-11-30T16:00:00Z');
  assert.equal(partial.incidents[0].metrics[0].interval, null);
});
test('all six sources, limitations, chronology and internally consistent totals are required', () => {
  for (const mutate of [
    r => { r.sources.pop(); },
    r => { r.sources[0] = r.sources[1]; },
    r => { r.sources[0].sourceId = 'unrelated-chat'; },
    r => { r.sources[0].status = 'failed'; },
    r => { r.sources[0].checkpointUtc = '2026-11-30T18:00:00Z'; },
    r => { r.sources[0].throughUtc = '2026-11-30T18:00:00Z'; },
    r => { r.sources[0].fromUtc = '2026-12-01T00:00:00Z'; },
    r => { r.sources[0].limitations = ['Unreadable card']; },
    r => { r.counts.newPosts = -1; },
    r => { r.counts.groupedIssues = 20; },
    r => { r.issues[0].lastAlertAtUtc = '2026-12-01T00:00:00Z'; },
    r => { r.issues.push(r.issues[0]); },
  ]) {
    const record = structuredClone(sampleTeamsRun()); mutate(record);
    assert.throws(() => parseTeamsAlertRecord(sampleTeamsNote(record)));
    assert.equal(model(record).runs.length, 0);
    assert.equal(model(record).warnings.length, 1);
  }
  assert.throws(() => parseTeamsAlertRecord(sampleTeamsNote({ ...partialTeamsRun(), counts: { newPosts: 3, groupedIssues: 1, observedPosts: 3 } })));
});
test('deduplicates stable run IDs, preserves distinct groups and excludes conflicting copies', () => {
  const record = sampleTeamsRun();
  const reordered = Object.fromEntries(Object.entries(record).reverse());
  const duplicate = model(record, reordered);
  assert.equal(duplicate.runs.length, 1);
  assert.deepEqual(duplicate.runs[0].noteIds, ['note-0', 'note-1']);
  assert.equal(duplicate.incidents.length, 1);
  const conflict = model(record, { ...record, summary: 'Conflicting saved evidence.' });
  assert.equal(conflict.runs.length, 0);
  assert.equal(conflict.incidents.length, 0);
  assert.match(conflict.warnings[0], /Conflicting/);
  const separate = model({ ...record, counts: { ...record.counts, groupedIssues: 2 }, issues: [record.issues[0], { ...record.issues[0], id: 'separate-population', entity: 'Different buyer' }] });
  assert.equal(separate.incidents.length, 2);
});
test('zero new posts, omission and failed reads never imply recovery', () => {
  const next = sampleTeamsRun({ runId: 'next', endUtc: '2026-11-30T18:00:00Z', issues: [], counts: { newPosts: 0, groupedIssues: 0, observedPosts: 0 },
    sources: sampleTeamsRun().sources.map(s => ({ ...s, throughUtc: '2026-11-30T18:00:00Z', checkpointUtc: '2026-11-30T18:00:00Z' })) });
  const saved = model(next, sampleTeamsRun());
  assert.equal(saved.runs[0].runId, 'next');
  assert.equal(saved.incidents[0].change, 'recurring');
  assert.equal(saved.incidents[0].savedThroughUtc, sampleTeamsRun().endUtc);
});
test('explicit recovery requires evidence, older catch-up never overwrites a newer issue, and later recurrence reopens it', () => {
  const newer = { ...sampleTeamsIssue, change: 'recovered', lastAlertAtUtc: '2026-11-30T16:20:00Z', recoveryEvidence: 'Human explicitly confirmed recovery in the linked message.' };
  assert.throws(() => parseTeamsAlertRecord(sampleTeamsNote(sampleTeamsRun({ issues: [{ ...newer, recoveryEvidence: null }] }))));
  const recovery = sampleTeamsRun({ issues: [newer] });
  const lateOld = sampleTeamsRun({ runId: 'catch-up', endUtc: '2026-11-30T18:00:00Z', issues: [sampleTeamsIssue],
    sources: sampleTeamsRun().sources.map(s => ({ ...s, throughUtc: '2026-11-30T18:00:00Z', checkpointUtc: '2026-11-30T18:00:00Z' })) });
  assert.equal(model(recovery, lateOld).incidents[0].change, 'recovered');
  assert.equal(model(recovery, { ...lateOld, issues: [{ ...sampleTeamsIssue, lastAlertAtUtc: '2026-11-30T17:20:00Z' }] }).incidents[0].change, 'recurring');
});
test('Teams links are bound to an exact selected source and message, never arbitrary or action links', () => {
  const { url, messageId } = sampleTeamsIssue.evidence;
  assert.equal(isTeamsEvidenceUrl(url, 'business', messageId), true);
  for (const link of ['javascript:alert(1)', 'https://example.com/action', url.replace('teams.microsoft.com', 'teams.microsoft.com.evil.test'),
    url.replace('https://', 'http://'), url.replace('/l/message/', '/l/action/'), url.replace('https://', 'https://user:pass@'), `${url}/extra`, `${url}#take-action`]) {
    assert.equal(isTeamsEvidenceUrl(link, 'business', messageId), false);
  }
  assert.equal(isTeamsEvidenceUrl(url, 'funnel', messageId), false);
  assert.equal(isTeamsEvidenceUrl(url, 'business', 'different-message'), false);
  assert.equal(TEAMS_ALERT_SOURCES.length, 6);
});
test('legacy, malformed, truncated and multiple structured blocks are warnings, not empty all-clears', () => {
  for (const content of ['Original unstructured history.', `${TEAMS_ALERT_MARKER}\n\x60\x60\x60json\n{`, `${sampleTeamsNote().content}\n${TEAMS_ALERT_MARKER}`]) {
    const saved = buildTeamsAlertsModel([{ ...sampleTeamsNote(), content }]);
    assert.equal(saved.runs.length, 0);
    assert.equal(saved.warnings.length, 1);
  }
});

test('failed source reads retain their prior checkpoint and unknown totals', () => {
  const partial = partialTeamsRun();
  const failed = { ...partial, sources: partial.sources.map(s => s.sourceId === 'funnel' ? { ...s, status: 'failed', limitations: ['Access denied; no source posts were read.'] } : s) };
  const saved = model(failed);
  assert.equal(saved.runs[0].complete, false);
  assert.equal(saved.runs[0].counts.newPosts, null);
  assert.equal(saved.runs[0].sources.find(s => s.sourceId === 'funnel').checkpointUtc, '2026-11-30T16:00:00Z');
});

test('stable issue IDs cannot silently merge changed rule or population identities', () => {
  const original = sampleTeamsRun({ runId: 'older' });
  const changed = sampleTeamsRun({ runId: 'newer', issues: [{ ...sampleTeamsIssue, entity: 'Different population', change: 'recovered', recoveryEvidence: 'Only this other population recovered.' }] });
  const saved = model(original, changed);
  assert.equal(saved.incidents.length, 1);
  assert.equal(saved.incidents[0].change, 'recurring');
  assert.match(saved.warnings[0], /changed rule, environment or population/);
});
