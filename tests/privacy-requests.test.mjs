import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRIVACY_REQUEST_EXAMPLE, PRIVACY_IMPORT_MAX_BYTES, mergePrivacyImport, parsePrivacyImport, serializePrivacyExport, updatePrivacyProgress } from '../src/lib/privacyRequests.ts';
const now = '2026-12-18T17:00:00Z';
// The example leaves steps out (the tracker supplies them). Older tests edit explicit steps, so spell them out here.
const payload = () => { const p = structuredClone(PRIVACY_REQUEST_EXAMPLE); p.requests[0].steps = [{ id: 'review', label: 'Review the exact request and scope' }, { id: 'record-outcome', label: 'Record handling performed elsewhere' }]; return p; };
const parse = value => parsePrivacyImport(JSON.stringify(value), now);
const progress = item => ({ status: item.status, notes: item.notes, completionNote: item.completionNote, steps: item.steps.map(s => ({ ...s })) });

test('fictional example imports with open unchecked requests and no invented deadline', () => {
  const result = parse(payload());
  assert.equal(result.requests.length, 2);
  assert.equal(result.requests[0].status, 'new');
  assert.equal(result.requests[0].dueDate, null);
  assert.equal(result.requests[0].steps.every(s => !s.done), true);
  assert.equal(result.requests[0].history.length, 0);
});
test('invalid JSON, identity collisions, schemas, dates, links and flags fail closed', () => {
  assert.throws(() => parsePrivacyImport('{'));
  for (const change of [
    p => { p.schemaVersion = 2; }, p => { p.requests.push(p.requests[0]); },
    p => { p.requests[0].receivedAt = '2026-02-30T15:00:00Z'; },
    p => { p.requests[0].receivedAt = '2026-12-18T15:00:00'; },
    p => { p.requests[0].dueDate = '2026-02-30'; },
    p => { p.requests[0].sourceUrl = 'javascript:alert(1)'; },
    p => { p.requests[0].sourceUrl = 'https://user:secret@example.test/'; },
    p => { p.requests[0].steps[0].done = 'false'; },
    p => { p.requests[0].steps.push(p.requests[0].steps[0]); },
    p => { p.requests[0].rawEmail = 'Not an allowed field'; },
    p => { p.requests[0].status = 'resolved'; },
    p => { p.requests[0].type = '__proto__'; },
    p => { Object.assign(p.requests[0], { subjectLabel: ' ', firstName: '', lastName: '', subjectEmail: '', subjectPhone: '' }); },
    p => { p.requests[0].subjectEmail = 'not-an-email'; },
  ]) { const p = payload(); change(p); assert.throws(() => parse(p)); }
  assert.throws(() => parsePrivacyImport(' '.repeat(PRIVACY_IMPORT_MAX_BYTES + 1)), /10 MiB/);
});
test('completion requires all steps and an outcome; reopening preserves prior completion history', () => {
  const item = parse(payload()).requests[0], draft = progress(item);
  assert.throws(() => updatePrivacyProgress(item, { ...draft, status: 'completed' }, now), /checklist/);
  const done = { ...draft, status: 'completed', steps: draft.steps.map(s => ({ ...s, done: true })) };
  assert.equal(updatePrivacyProgress(item, done, now).completionNote, 'All checklist steps done.', 'a blank outcome records the default');
  const blankReopened = updatePrivacyProgress(updatePrivacyProgress(item, done, now), { ...done, status: 'in_progress', completionNote: '' }, '2026-12-18T18:00:00Z');
  assert.deepEqual(parsePrivacyImport(serializePrivacyExport([blankReopened], 'all', now)).requests, [blankReopened], 'reopening a default completion still round trips');
  const saved = updatePrivacyProgress(item, { ...done, completionNote: 'Fictional handling reference DEMO-1.' }, now);
  assert.equal(saved.completedAt, now);
  assert.equal(saved.history[0].kind, 'completed');
  assert.equal(saved.history[0].stepChanges.length, 2);
  const reopened = updatePrivacyProgress(saved, { ...progress(saved), status: 'in_progress', completionNote: '' }, '2026-12-18T18:00:00Z');
  assert.equal(reopened.completedAt, null);
  assert.equal(reopened.history[1].kind, 'reopened');
  assert.equal(reopened.history[0].note, 'Fictional handling reference DEMO-1.');
  assert.equal(reopened.steps.every(s => s.done), true, 'reopening does not erase checklist progress');
  assert.equal(updatePrivacyProgress(reopened, progress(reopened), now), reopened, 'no-op does not fabricate history');
});
test('full export round trips ALL open/completed records, identities, dates, notes, flags and history', () => {
  const items = parse(payload()).requests;
  items[0] = updatePrivacyProgress(items[0], { ...progress(items[0]), status: 'completed', completionNote: 'Owner-reported example completion.', notes: 'Evidence reference DEMO-1.', steps: items[0].steps.map(s => ({ ...s, done: true })) }, now);
  items[1] = updatePrivacyProgress(items[1], { ...progress(items[1]), status: 'waiting', notes: 'Waiting for scope clarification.' }, now);
  const full = serializePrivacyExport(items, 'all', now);
  assert.deepEqual(parsePrivacyImport(full).requests, items);
  const complete = parsePrivacyImport(serializePrivacyExport(items, 'completed', now));
  assert.equal(complete.scope, 'completed');
  assert.deepEqual(complete.requests, [items[0]]);
  assert.deepEqual(parsePrivacyImport(serializePrivacyExport([], 'all', now)).requests, []);
  assert.deepEqual(parsePrivacyImport(serializePrivacyExport([items[1]], 'completed', now)).requests, []);
});
test('duplicate imports never overwrite current progress, notes, identity or source evidence', () => {
  const current = parse(payload()).requests;
  current[0] = updatePrivacyProgress(current[0], { ...progress(current[0]), status: 'in_progress', notes: 'Keep this work.' }, now);
  const input = payload(); input.requests[0].subjectLabel = 'Changed imported claim';
  const result = mergePrivacyImport(current, parse(input).requests);
  assert.deepEqual(result.requests, current);
  assert.equal(result.added, 0); assert.equal(result.skipped, 2);
  assert.equal(mergePrivacyImport([], current).added, 2);
});
test('reopening an imported completion with no history preserves its prior outcome and completion time in exports', () => {
  const p = payload();
  Object.assign(p.requests[0], { status: 'completed', completedAt: now, completionNote: 'Imported human-reported outcome.', steps: p.requests[0].steps.map(s => ({ ...s, done: true })) });
  const item = parse(p).requests[0];
  assert.equal(item.history.length, 0);
  const reopened = updatePrivacyProgress(item, { ...progress(item), status: 'in_progress', completionNote: '' }, '2026-12-18T18:00:00Z');
  assert.deepEqual(reopened.history[0].previousCompletion, { at: now, note: 'Imported human-reported outcome.' });
  assert.deepEqual(parsePrivacyImport(serializePrivacyExport([reopened], 'all', now)).requests, [reopened]);
});
test('completed imports cannot silently omit outcome/date/checked steps; partial labels are truthful', () => {
  for (const edit of [p => { p.requests[0].status = 'completed'; }, p => { p.scope = 'completed'; },
    p => { p.requests[0].completedAt = now; }, p => { p.requests[0].completionNote = 'Unexpected completion on open item'; }]) {
    const p = payload(); edit(p); assert.throws(() => parse(p));
  }
  const item = parse(payload()).requests[0], draft = progress(item);
  draft.steps[0].label = 'Changed identity';
  assert.throws(() => updatePrivacyProgress(item, draft, now), /identity/);
});

// Detroit Trading process: standard checklists, phone capture, policy deadlines.
import { PRIVACY_STEP_TEMPLATES, nextPrivacyDeadline, privacyDeadlines } from '../src/lib/privacyRequests.ts';
const one = (fields) => parse({ schemaVersion: 1, requests: [{ requestId: 'r-1', receivedAt: '2026-12-03T14:00:00Z', subjectLabel: 'Fictional', summary: 'Example only.', ...fields }] }).requests[0];

test('omitted steps get the standard checklist for the type; supplied steps are kept', () => {
  for (const type of Object.keys(PRIVACY_STEP_TEMPLATES)) {
    assert.deepEqual(one({ type }).steps.map(s => s.id), PRIVACY_STEP_TEMPLATES[type].map(t => t.id));
  }
  assert.ok(one({ type: 'opt_out' }).steps.some(s => s.id === 'block-add'));
  assert.ok(one({ type: 'opt_out_and_deletion' }).steps.some(s => s.id === 'delete-handoff'));
  assert.deepEqual(one({ type: 'opt_out', steps: [{ id: 'custom', label: 'Custom step' }] }).steps, [{ id: 'custom', label: 'Custom step', done: false }]);
});
test('older do_not_sell_share files import as opt-outs; unknown types fail', () => {
  assert.equal(one({ type: 'do_not_sell_share' }).type, 'opt_out');
  assert.throws(() => one({ type: 'unsubscribe' }), /unsupported request type/);
});
test('phone numbers normalize to 10 digits and round trip; junk fails', () => {
  for (const value of ['(313) 555-0100', '313.555.0100', '+1 313 555 0100', '3135550100']) assert.equal(one({ type: 'opt_out', subjectPhone: value }).subjectPhone, '3135550100');
  assert.equal(one({ type: 'opt_out' }).subjectPhone, '');
  for (const value of ['555-0100', '313-555-0100 ext 4', 'call me']) assert.throws(() => one({ type: 'opt_out', subjectPhone: value }), /phone/);
  const item = one({ type: 'opt_out', subjectPhone: '313-555-0100' });
  assert.deepEqual(parsePrivacyImport(serializePrivacyExport([item], 'all', now)).requests, [item]);
});
test('policy deadlines: 15 business days for opt-outs; 10 business days and 45 calendar days for deletion', () => {
  // Received Thu Dec 3, 2026 (9am Eastern). Weekends skipped, counting from the next day.
  assert.deepEqual(privacyDeadlines(one({ type: 'opt_out' })).map(d => [d.label.split(' (')[0], d.date]), [['Opt-out honored', '2026-12-24']]);
  assert.deepEqual(privacyDeadlines(one({ type: 'deletion' })).map(d => d.date), ['2026-12-24', '2027-01-17']);
  assert.deepEqual(privacyDeadlines(one({ type: 'opt_out_and_deletion' })).map(d => d.date), ['2026-12-24', '2027-01-17']);
  assert.deepEqual(privacyDeadlines(one({ type: 'access' })).map(d => d.date), ['2027-01-17']);
  for (const steps of Object.values(PRIVACY_STEP_TEMPLATES)) assert.ok(!steps.some(t => /reply|ack/.test(t.id)), 'consumer contact is out of scope');
  assert.deepEqual(privacyDeadlines(one({ type: 'other' })), []);
  // Late-evening Eastern receipt counts as that Eastern day, not the next UTC day.
  assert.equal(privacyDeadlines(one({ type: 'opt_out', receivedAt: '2026-12-04T03:30:00Z' }))[0].date, '2026-12-24');
  // Received on a Saturday: the first business day counted is Monday.
  assert.equal(privacyDeadlines(one({ type: 'opt_out', receivedAt: '2026-12-05T15:00:00Z' }))[0].date, '2026-12-25');
});
test('a deadline is done when its step is checked, and none remain once complete', () => {
  const item = one({ type: 'opt_out_and_deletion' });
  assert.equal(nextPrivacyDeadline(item).date, '2026-12-24');
  const blocked = updatePrivacyProgress(item, { ...progress(item), status: 'in_progress', steps: item.steps.map(s => ({ ...s, done: s.id === 'block-add' })) }, now);
  assert.equal(nextPrivacyDeadline(blocked).date, '2027-01-17');
  const done = updatePrivacyProgress(item, { ...progress(item), status: 'completed', completionNote: 'Fictional.', steps: item.steps.map(s => ({ ...s, done: true })) }, now);
  assert.equal(nextPrivacyDeadline(done), null);
  const legacy = one({ type: 'deletion', steps: [{ id: 'custom', label: 'Custom' }], dueDate: '2026-12-10' });
  assert.deepEqual(privacyDeadlines(legacy).map(d => [d.date, d.done]), [['2026-12-10', false], ['2026-12-24', false], ['2027-01-17', false]]);
});
test('first/last name fields: label is derived when omitted, older subjectLabel files still import', () => {
  const named = one({ type: 'opt_out', subjectLabel: undefined, firstName: ' Alex ', lastName: 'Fictional' });
  assert.equal(named.firstName, 'Alex'); assert.equal(named.subjectLabel, 'Alex Fictional');
  assert.equal(one({ type: 'opt_out', subjectLabel: undefined, subjectEmail: 'a@example.test' }).subjectLabel, 'a@example.test');
  assert.throws(() => one({ type: 'opt_out', subjectLabel: undefined }), /firstName/);
  const legacy = one({ type: 'opt_out', subjectLabel: 'Legacy label' });
  assert.equal(legacy.firstName, ''); assert.equal(legacy.subjectLabel, 'Legacy label');
  assert.deepEqual(parsePrivacyImport(serializePrivacyExport([named], 'all', now)).requests, [named]);
});

test('editing details completes a missing phone, keeps old and new values in history, and round trips', async () => {
  const { updatePrivacySubject } = await import('../src/lib/privacyRequests.ts');
  const [item] = parse(PRIVACY_REQUEST_EXAMPLE).requests.slice(1);
  assert.equal(item.subjectPhone, '');
  const edited = updatePrivacySubject(item, { firstName: 'Sam', lastName: 'Fictional', subjectEmail: 'sam@example.test', subjectPhone: '1 (555) 010-0002' }, '2026-12-19T12:00:00Z');
  assert.equal(edited.subjectPhone, '5550100002', 'phone is stored as 10 digits');
  assert.equal(edited.history.at(-1).kind, 'edited');
  assert.match(edited.history.at(-1).note, /Phone: \(blank\) → \(555\) 010-0002/);
  assert.deepEqual(edited.steps, item.steps, 'progress is untouched');
  assert.equal(updatePrivacySubject(edited, { firstName: 'Sam', lastName: 'Fictional', subjectEmail: 'sam@example.test', subjectPhone: '5550100002' }, '2026-12-19T13:00:00Z'), edited, 'no change, no history');
  const renamed = updatePrivacySubject(edited, { firstName: 'Samantha', lastName: 'Fictional', subjectEmail: 'sam@example.test', subjectPhone: '5550100002' }, '2026-12-19T13:00:00Z');
  assert.equal(renamed.subjectLabel, 'Samantha Fictional', 'a label derived from the name follows the name');
  assert.deepEqual(parsePrivacyImport(serializePrivacyExport([renamed], 'all', now)).requests, [renamed]);
  assert.throws(() => updatePrivacySubject(item, { ...item, subjectPhone: '555-0100' }, now), /10-digit/);
  assert.throws(() => updatePrivacySubject(item, { ...item, subjectEmail: 'not an email' }, now), /valid email/);
  assert.throws(() => updatePrivacySubject(item, { firstName: '', lastName: '', subjectEmail: '', subjectPhone: '' }, now), /at least/);
});

test('stage follows the checklist: block, then send to Steve/Travis, then with them, then done', async () => {
  const { createPrivacyRequest, privacyStage } = await import('../src/lib/privacyRequests.ts');
  const item = createPrivacyRequest({ type: 'deletion', receivedAt: '2026-12-18T15:00:00Z', firstName: 'Pat', lastName: '', subjectEmail: '', subjectPhone: '', summary: 'x', sourceUrl: '' }, now);
  const check = ids => ({ ...item, steps: item.steps.map(s => ({ ...s, done: ids.includes(s.id) })) });
  assert.equal(privacyStage(item), 'block');
  assert.equal(privacyStage(check(['block-check', 'block-contacts', 'block-add'])), 'block', 'unconfirmed block is still blocking work');
  assert.equal(privacyStage(check(['block-check', 'block-contacts', 'block-add', 'block-confirm'])), 'handoff');
  assert.equal(privacyStage(check(['block-check', 'block-contacts', 'block-add', 'block-confirm', 'delete-handoff'])), 'deletion');
  assert.equal(privacyStage({ ...check(item.steps.map(s => s.id)), status: 'completed' }), 'done');
  const optOut = createPrivacyRequest({ type: 'opt_out', receivedAt: '2026-12-18T15:00:00Z', firstName: 'Pat', lastName: '', subjectEmail: '', subjectPhone: '', summary: 'x', sourceUrl: '' }, now);
  assert.equal(privacyStage({ ...optOut, steps: optOut.steps.map(s => ({ ...s, done: true })) }), 'other', 'an opt-out never goes to Steve/Travis');
});

test('exports carry a check per request; an edit after export (e.g. by Copilot) is flagged, a copy is not', async () => {
  const { privacyCheck } = await import('../src/lib/privacyRequests.ts');
  const items = parse(PRIVACY_REQUEST_EXAMPLE).requests;
  const exported = JSON.parse(serializePrivacyExport(items, 'all', now));
  assert.equal(exported.requests[0].check, privacyCheck(items[0]));
  assert.equal(parsePrivacyImport(JSON.stringify(exported), now).changed, undefined, 'an exact copy is clean');
  const copilot = structuredClone(exported);
  copilot.requests[1].steps[0].done = true;
  copilot.requests.push({ requestId: 'mail-20261222T000000Z-new.example.test', type: 'opt_out', receivedAt: '2026-12-22T00:00:00Z', firstName: 'New', subjectEmail: 'new@example.test', summary: 'x', dueDate: null });
  const result = parsePrivacyImport(JSON.stringify(copilot), now);
  assert.deepEqual(result.changed, [items[1].requestId]);
  assert.equal(result.requests.length, 3);
  assert.deepEqual(parsePrivacyImport(serializePrivacyExport(result.requests, 'all', now), now).requests, result.requests, 'round trips with checks');
});

test('a request added by hand gets a manual id, the standard checklist and deadlines', async () => {
  const { createPrivacyRequest, PRIVACY_STEP_TEMPLATES, privacyDeadlines } = await import('../src/lib/privacyRequests.ts');
  const item = createPrivacyRequest({ type: 'opt_out_and_deletion', receivedAt: '2026-12-18T15:00:00Z', firstName: 'Pat', lastName: 'Fictional', subjectEmail: 'Pat@Example.test', subjectPhone: '', summary: 'Named in a legal notice.', sourceUrl: '' }, '2026-12-21T16:30:05.123Z');
  assert.equal(item.requestId, 'manual-20261221T163005Z-pat.example.test');
  assert.equal(item.subjectLabel, 'Pat Fictional');
  assert.deepEqual(item.steps.map(s => s.id), PRIVACY_STEP_TEMPLATES.opt_out_and_deletion.map(t => t.id));
  assert.equal(privacyDeadlines(item).length, 2);
  assert.equal(createPrivacyRequest({ type: 'opt_out', receivedAt: '2026-12-18T15:00:00Z', firstName: 'Jo', lastName: 'Ann', subjectEmail: '', subjectPhone: '', summary: 'x', sourceUrl: '' }, now).requestId, 'manual-20261218T170000Z-jo-ann');
  assert.throws(() => createPrivacyRequest({ type: 'opt_out', receivedAt: '2026-12-18T15:00:00Z', firstName: '', lastName: '', subjectEmail: '', subjectPhone: '', summary: 'x', sourceUrl: '' }, now), /firstName/);
  assert.throws(() => createPrivacyRequest({ type: 'opt_out', receivedAt: '2026-12-18T15:00:00Z', firstName: 'A', lastName: '', subjectEmail: '', subjectPhone: '', summary: '  ', sourceUrl: '' }, now), /summary/);
});

test('Copilot instructions explain every checklist step id and the stages, so exports stay readable', async () => {
  const { PRIVACY_COPILOT_INSTRUCTIONS, PRIVACY_STEP_TEMPLATES, PRIVACY_STAGES } = await import('../src/lib/privacyRequests.ts');
  for (const id of new Set(Object.values(PRIVACY_STEP_TEMPLATES).flat().map(t => t.id))) assert.match(PRIVACY_COPILOT_INSTRUCTIONS, new RegExp(`(^|[^a-z-])${id}([^a-z-]|$)`), `instructions explain ${id}`);
  for (const stage of ['block', 'handoff', 'deletion']) assert.ok(PRIVACY_COPILOT_INSTRUCTIONS.includes(PRIVACY_STAGES[stage]), stage);
  assert.match(PRIVACY_COPILOT_INSTRUCTIONS, /manual-/); assert.match(PRIVACY_COPILOT_INSTRUCTIONS, /"edited"/);
});
