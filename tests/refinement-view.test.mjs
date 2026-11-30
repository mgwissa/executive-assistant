import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import * as review from '../src/lib/refinementReview.ts';
import * as progress from '../src/lib/refinementProgress.ts';

const nativeRequire = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
function view({ tab = 'followups', filter = 'active', meetingFilter = 'active', query = '', selectedId = null } = {}) {
  const cache = new Map();
  let stateIndex = 0;
  const load = filename => {
    if (cache.has(filename)) return cache.get(filename);
    const module = { exports: {} }; cache.set(filename, module.exports);
    const code = ts.transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    } }).outputText;
    vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {
      if (name === 'react') return { ...React, useState(initial) {
        const overrides = [selectedId, query, tab, filter, meetingFilter];
        const index = stateIndex++;
        return React.useState(index < overrides.length ? overrides[index] : initial);
      } };
      if (name === 'react-markdown') return { default: ReactMarkdown, __esModule: true };
      if (name === 'remark-gfm') return { default: remarkGfm, __esModule: true };
      if (name.endsWith('/refinementReview')) return review;
      if (name.endsWith('/refinementProgress')) return progress;
      if (name.startsWith('.')) {
        const path = resolve(dirname(filename), name);
        return load(existsSync(`${path}.tsx`) ? `${path}.tsx` : `${path}.ts`);
      }
      return nativeRequire(name);
    }, module, module.exports);
    cache.set(filename, module.exports); return module.exports;
  };
  return load(new URL('src/components/RefinementsView.tsx', root).pathname.replace(/^\/([A-Za-z]:)/, '$1')).RefinementsView;
}
const noteId = '00000000-0000-4000-8000-000000000003';
const sourceId = 'fictional:source';
const actions = [
  { id: 'active', title: 'Unfinished follow-up', owner: 'Mike', nextAction: 'Check the existing behavior.', evidence: 'Fictional source', status: 'follow_up' },
  { id: 'recorded-done', title: 'Recorded done evidence', owner: 'Mike', nextAction: 'Recorded at the meeting.', evidence: 'Fictional source', status: 'done' },
];
const story = { id: 'story', title: 'Fictional story', summary: 'Preserve recorded ADO state.', evidence: 'Fictional source',
  workItemId: 12345, state: 'In Development', disposition: 'already_updated', description: 'A copyable fictional draft' };
const model = { warnings: [], meetings: [{ noteId, title: 'Fictional meeting', date: '2026-11-19', updatedAt: '2026-11-23T17:00:00Z', recap: 'Fictional recap.',
  record: { version: 1, sourceId, meetingDate: '2026-11-19', reviewedAt: '2026-11-23T17:00:00Z', summary: 'Fictional summary.',
    source: { fileName: 'Fictional.docx', sha256: 'a'.repeat(64), firstTimestamp: '0:00', lastTimestamp: '1:00', paragraphs: 2, transcriptionComplete: true, timezoneCaveat: '' },
    actions, stories: [story], decisions: [], questions: [] } }] };
const target = (itemKind = 'action', itemId = 'active') => ({ noteId, sourceId, itemKind, itemId });
const saved = (status, itemKind = 'action', itemId = 'active') => ({
  [progress.refinementProgressKey(target(itemKind, itemId))]: { user_id: 'owner', note_id: noteId, source_id: sourceId, item_kind: itemKind, item_id: itemId, status, updated_at: '2026-11-23T17:00:00Z' },
});
const archived = (meeting = model.meetings[0], status = 'complete') => {
  const target = progress.refinementMeetingTarget(meeting);
  return { [progress.refinementProgressKey(target)]: { user_id: 'owner', note_id: target.noteId, source_id: target.sourceId,
    item_kind: 'meeting', item_id: 'review', status, updated_at: '2026-11-23T17:00:00Z' } };
};
const secondMeeting = { ...model.meetings[0], noteId: '00000000-0000-4000-8000-000000000004', title: 'Second active refinement',
  record: { ...model.meetings[0].record, sourceId: 'fictional:second-source', summary: 'Second active summary.' } };
const twoMeetings = { warnings: [], meetings: [...model.meetings, secondMeeting] };
function render(props = {}, state = {}) {
  return renderToStaticMarkup(React.createElement(view(state), { model, timezone: 'America/New_York', loading: false, error: null,
    truncated: false, loadedAt: null, onRefresh() {}, progressReady: true, onProgressChange() {}, ...props }));
}

test('source done and already-updated labels do not mark owner progress complete', () => {
  const html = render();
  assert.match(html, /0 of 3 complete/);
  assert.match(html, /aria-label="Mark complete: Recorded done evidence"/);
  const stories = render({}, { tab: 'stories' });
  assert.match(stories, /Already updated/);
  assert.match(stories, /In Development/);
  assert.match(stories, /Copy description/);
  assert.match(stories, /aria-label="Mark complete: Fictional story"/);
});

test('saved completion updates counts and leaves only active items by default', () => {
  const html = render({ progress: saved('complete') });
  assert.match(html, /1 of 3 complete/);
  assert.doesNotMatch(html, /aria-label="Mark complete: Unfinished follow-up"/);
  assert.match(html, /aria-label="Mark complete: Recorded done evidence"/);
});

test('completed filter exposes the saved item with Reopen and preserves evidence labels', () => {
  const html = render({ progress: saved('complete') }, { filter: 'completed' });
  assert.match(html, /aria-label="Reopen: Unfinished follow-up"/);
  assert.doesNotMatch(html, /aria-label="Mark complete: Recorded done evidence"/);
  assert.match(html, /Meeting evidence/);
});

test('all filter and in-progress state preserve every item and recorded ADO state', () => {
  const html = render({ progress: { ...saved('complete'), ...saved('in_progress', 'story', 'story') } }, { tab: 'stories', filter: 'all' });
  assert.match(html, /1 of 3 complete · 1 in progress/);
  assert.match(html, /option value="in_progress" selected=""/);
  assert.match(html, /In Development/);
  assert.match(html, /Already updated/);
});

test('unknown progress and failed saves remain visible with disabled persistence controls', () => {
  const html = render({ progressReady: false, progressError: 'Refresh before retrying.', progress: saved('complete') });
  assert.match(html, /Saved progress unavailable/);
  assert.match(html, /Refresh before retrying/);
  assert.match(html, /aria-label="Reopen: Unfinished follow-up"/);
  assert.match(html, /disabled="" aria-label="Reopen: Unfinished follow-up"/);
  assert.match(html, /aria-label="Mark complete: Recorded done evidence"/);
});

test('pending completion stays visible and all progress writes are disabled until the save resolves', () => {
  const html = render({ savingKey: progress.refinementProgressKey(target()) });
  assert.match(html, /Saving…/);
  assert.match(html, /aria-label="Mark complete: Unfinished follow-up"/);
  assert.match(html, /disabled="" aria-label="Mark complete: Recorded done evidence"/);
});

test('active refinements exclude only explicit whole-refinement archives and select a remaining meeting', () => {
  const html = render({ model: twoMeetings, progress: archived() }, { selectedId: noteId });
  assert.doesNotMatch(html, /Fictional meeting/);
  assert.match(html, /Second active refinement/);
  assert.match(html, /aria-label="Archive refinement: Second active refinement"/);
  assert.match(html, /aria-label="Filter refinements"/);
  assert.match(html, /aria-label="Filter items by your progress"/);
});

test('completing every child leaves the refinement active and archive counts exclude child progress', () => {
  const progress = { ...saved('complete'), ...saved('complete', 'action', 'recorded-done'), ...saved('complete', 'story', 'story') };
  const html = render({ progress });
  assert.match(html, /Fictional meeting/);
  assert.match(html, /3 of 3 complete/);
  assert.match(html, /aria-label="Archive refinement: Fictional meeting"/);
  const filters = html.match(/aria-label="Filter refinements">([\s\S]*?)<\/div>/)?.[1].replace(/<[^>]+>/g, '');
  assert.match(filters, /Active\s*1[\s\S]*Archived\s*0[\s\S]*All\s*1/);
  assert.doesNotMatch(html, /Restore refinement/);
});

test('archived and all refinement filters retain evidence, drafts and independent item progress', () => {
  const rows = { ...archived(), ...saved('complete') };
  const html = render({ model: twoMeetings, progress: rows }, { meetingFilter: 'archived', tab: 'stories', filter: 'all' });
  assert.match(html, /aria-label="Restore refinement: Fictional meeting"/);
  assert.match(html, /Archived/);
  assert.match(html, /1 of 3 complete/);
  assert.match(html, /In Development/);
  assert.match(html, /Copy description/);
  assert.match(html, /aria-label="Mark complete: Fictional story"/);
  assert.doesNotMatch(html, /Second active refinement/);
  const all = render({ model: twoMeetings, progress: rows }, { meetingFilter: 'all' });
  assert.match(all, /Fictional meeting/);
  assert.match(all, /Second active refinement/);
  assert.match(all, /2 active · 1 of 3 complete/);
});

test('archive loading failures show all meetings with unknown counts and disabled archive controls', () => {
  const html = render({ model: twoMeetings, progress: archived(), progressReady: false, progressError: 'Refresh before archiving.' }, { meetingFilter: 'archived' });
  assert.match(html, /Fictional meeting/);
  assert.match(html, /Second active refinement/);
  assert.match(html, /Archive status unavailable; showing all refinements/);
  assert.match(html, /Item progress unavailable/);
  assert.match(html, /disabled="" aria-label="Archive refinement: Fictional meeting"/);
  assert.doesNotMatch(html, /aria-label="Restore refinement/);
  assert.doesNotMatch(html, /0 of 3 complete/);
  assert.match(html, /Filter refinements[\s\S]*?—/);
});

test('healthy legacy recaps can be archived and restored without manufacturing item progress', () => {
  const legacy = { ...model.meetings[0], title: 'Earlier recap', record: null, recap: 'Original legacy notes.' };
  const legacyModel = { warnings: [], meetings: [legacy] };
  assert.match(render({ model: legacyModel }), /aria-label="Archive refinement: Earlier recap"/);
  const html = render({ model: legacyModel, progress: archived(legacy) }, { meetingFilter: 'archived', tab: 'notes' });
  assert.match(html, /aria-label="Restore refinement: Earlier recap"/);
  assert.match(html, /Original legacy notes/);
  assert.doesNotMatch(html, /Your progress across this meeting/);
});

test('unreadable structured records remain active and explain why archiving is disabled', () => {
  const meeting = { ...model.meetings[0], record: null, archiveUnavailableReason: 'Refresh the source review before archiving.' };
  const html = render({ model: { warnings: ['Invalid latest source record.'], meetings: [meeting] }, progress: archived(meeting) });
  assert.match(html, /Fictional meeting/);
  assert.match(html, /Refresh the source review before archiving/);
  assert.match(html, /disabled="" aria-label="Archive refinement: Fictional meeting"/);
});

test('pending archive and restore keep the meeting visible until its saved status changes', () => {
  const key = progress.refinementProgressKey(progress.refinementMeetingTarget(model.meetings[0]));
  const pendingArchive = render({ savingKey: key });
  assert.match(pendingArchive, /Fictional meeting/);
  assert.match(pendingArchive, /Archiving…/);
  assert.match(pendingArchive, /disabled="" aria-label="Mark complete: Unfinished follow-up"/);
  const pendingRestore = render({ progress: archived(), savingKey: key }, { meetingFilter: 'archived' });
  assert.match(pendingRestore, /Fictional meeting/);
  assert.match(pendingRestore, /Restoring…/);
});

test('last active archive has an archive-specific empty state and recovery action', () => {
  const html = render({ progress: archived() });
  assert.match(html, /No active refinements/);
  assert.match(html, /View archived refinements/);
  assert.doesNotMatch(html, /aria-label="Archive refinement: Fictional meeting"/);
  assert.doesNotMatch(html, /aria-label="Restore refinement: Fictional meeting"/);
  assert.match(render({}, { meetingFilter: 'archived' }), /No archived refinements/);
});

test('meeting search combines with the archive filter and distinguishes no matches', () => {
  const props = { model: twoMeetings, progress: archived() };
  const hidden = render(props, { query: '12345', meetingFilter: 'active' });
  assert.match(hidden, /Second active refinement/);
  assert.doesNotMatch(hidden, /Fictional meeting/);
  const match = render(props, { query: 'fictional meeting', meetingFilter: 'archived' });
  assert.match(match, /aria-label="Restore refinement: Fictional meeting"/);
  const none = render(props, { query: 'second active', meetingFilter: 'archived' });
  assert.match(none, /No matching refinements/);
  assert.match(none, /No refinements match the current search and filter/);
  assert.doesNotMatch(none, /View archived refinements/);
});
