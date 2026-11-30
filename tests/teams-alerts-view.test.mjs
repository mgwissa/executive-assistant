import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as review from '../src/lib/teamsAlerts.ts';
import { partialTeamsRun, sampleTeamsNote, sampleTeamsRun } from '../src/editor-test/teamsAlertsFixtures.ts';

const nativeRequire = createRequire(import.meta.url);
function render(overrides = {}, { tab = 'digest', filter = 'unresolved', query = '' } = {}) {
  let state = 0;
  const module = { exports: {} };
  const source = ts.transpileModule(readFileSync(new URL('../src/components/TeamsAlertsView.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${source}\n})`)(name => {
    if (name === 'react') return { ...React, useState(initial) { const values = [null, tab, filter, query, 30]; return React.useState(state < values.length ? values[state++] : initial); } };
    if (name.endsWith('/teamsAlerts')) return review;
    if (name.endsWith('/EmptyState')) return { EmptyState: ({ title, message }) => React.createElement('section', null, React.createElement('h3', null, title), React.createElement('p', null, message)) };
    return nativeRequire(name);
  }, module, module.exports);
  return renderToStaticMarkup(React.createElement(module.exports.TeamsAlertsView, {
    model: review.buildTeamsAlertsModel([sampleTeamsNote()]), loading: false, error: null, truncated: false,
    loadedAt: '2026-11-30T17:01:00Z', onRefresh() {}, onOpenNote() {}, ...overrides,
  }));
}
test('complete digests show counts, metrics, Eastern times and direct evidence', () => {
  const html = render();
  assert.match(html, /6 \/ 6/);
  assert.match(html, /12:00 PM EST/);
  assert.match(html, /62.8%/);
  assert.match(html, /Measurement interval: Not stated/);
  assert.match(html, /3 alert posts observed/);
  assert.match(html, /https:\/\/teams.microsoft.com\/l\/message\//);
  assert.doesNotMatch(html, /Take Action|Acknowledge|Mark resolved/);
});
test('partial samples and refresh failures cannot render a complete zero-alert total', () => {
  const partial = render({ model: review.buildTeamsAlertsModel([sampleTeamsNote(partialTeamsRun())]) });
  assert.match(partial, /Complete post and issue totals are unknown/);
  assert.match(partial, /Incomplete source coverage/);
  assert.doesNotMatch(partial, /Complete saved coverage/);
  const failed = render({ error: 'Permission denied' });
  assert.match(failed, /Previously loaded evidence remains visible/);
  assert.match(failed, /Saved history incomplete/);
  assert.doesNotMatch(failed, /6 \/ 6/);
});
test('source coverage names every source and preserves capped intervals and checkpoints', () => {
  const html = render({ model: review.buildTeamsAlertsModel([sampleTeamsNote(partialTeamsRun())]) }, { tab: 'coverage' });
  for (const source of review.TEAMS_ALERT_SOURCES) assert.ok(html.includes(source.name));
  assert.match(html, /100-post result cap/);
  assert.match(html, /Last successful checkpoint/);
  assert.match(html, /11:00 AM EST/);
  assert.match(html, /page never advances them/);
});
test('issue history remains independent of a no-change selected digest and filters recovery/search', () => {
  const older = sampleTeamsRun({ runId: 'previous', endUtc: '2026-11-30T16:30:00Z', sources: sampleTeamsRun().sources.map(s => ({ ...s, throughUtc: '2026-11-30T16:30:00Z', checkpointUtc: '2026-11-30T16:30:00Z' })) });
  const latest = sampleTeamsRun({ issues: [], counts: { newPosts: 0, groupedIssues: 0, observedPosts: 0 } });
  const model = review.buildTeamsAlertsModel([sampleTeamsNote(latest), sampleTeamsNote(older, 'old')]);
  assert.match(render({ model }, { tab: 'issues' }), /Example buyer coverage below minimum/);
  assert.match(render({ model }, { tab: 'issues', filter: 'recovered' }), /No saved issues match/);
  assert.match(render({ model }, { tab: 'issues', query: 'not-in-any-rule' }), /No saved issues match/);
});
test('empty and malformed-history states do not claim zero alerts, and untrusted text is escaped', () => {
  assert.match(render({ model: review.emptyTeamsAlertsModel() }), /Your Teams alert history will live here/);
  assert.match(render({ model: { runs: [], incidents: [], warnings: ['Invalid source'] } }), /Saved monitoring evidence unavailable/);
  const record = sampleTeamsRun({ summary: '<img src=x onerror=alert(1)> Untrusted body' });
  const html = render({ model: review.buildTeamsAlertsModel([sampleTeamsNote(record)]) });
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img src=x/);
});
