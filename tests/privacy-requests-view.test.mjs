import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as model from '../src/lib/privacyRequests.ts';
const nativeRequire = createRequire(import.meta.url);
function render({ requests = [], selected = null, filter = 'open', drafts = {} } = {}) {
  let hook = 0, imported = 0;
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL('../src/components/PrivacyRequestsView.tsx', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => {
    if (name === 'react') return { ...React, useState(initial) { const i = hook++; return React.useState(i === 4 ? filter : i === 6 ? selected : initial); } };
    return name.endsWith('/privacyRequests') ? model : nativeRequire(name);
  }, module, module.exports);
  const html = renderToStaticMarkup(React.createElement(module.exports.PrivacyRequestsView, { requests, timezone: 'America/New_York', revision: 1, drafts, onDraftChange() {}, onImport() { imported++; return { added: 0, skipped: 0 }; }, onUpdate: item => item }));
  assert.equal(imported, 0, 'rendering never imports data'); return html;
}
test('empty page explains no persistence, fictional example, full versus completed-only export', () => {
  const html = render();
  assert.match(html, /Nothing is uploaded or saved to a database/);
  assert.match(html, /Export all · full backup/); assert.match(html, /Export completed only/);
  assert.match(html, /Nothing has been imported/); assert.match(html, /Validate &amp; preview/);
  assert.match(html, /Download fictional example/); assert.match(html, /Refresh|Refreshing/);
});
test('selected record renders exact scope, checklist, completion actions and safe source link', () => {
  const items = model.parsePrivacyImport(JSON.stringify(model.PRIVACY_REQUEST_EXAMPLE)).requests;
  const html = render({ requests: items, selected: items[0].requestId });
  assert.match(html, /Handling progress/); assert.match(html, /Mark complete/);
  assert.match(html, /Save local progress/); assert.match(html, /example.test\/requests\/001/);
  assert.match(html, /rel="noopener noreferrer"/); assert.match(html, /does not|never sends/);
  assert.match(html, /Progress history/);
});
test('completed view and reopened history never disappear from full exports; content is escaped', () => {
  const item = model.parsePrivacyImport(JSON.stringify(model.PRIVACY_REQUEST_EXAMPLE)).requests[0];
  const done = model.updatePrivacyProgress(item, { status: 'completed', notes: '<img src=x onerror=alert(1)>', completionNote: 'Fictional handling recorded.', steps: item.steps.map(s => ({ ...s, done: true })) }, '2026-12-18T18:00:00Z');
  const html = render({ requests: [done], selected: done.requestId, filter: 'completed' });
  assert.match(html, /Reopen request/); assert.match(html, /Marked complete/);
  assert.match(html, /&lt;img/); assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /Fictional handling recorded/);
});
test('unsaved drafts block exports and can be resumed after route navigation', () => {
  const item = model.parsePrivacyImport(JSON.stringify(model.PRIVACY_REQUEST_EXAMPLE)).requests[0];
  const html = render({ requests: [item], drafts: { [item.requestId]: { status: 'waiting', notes: 'Draft', completionNote: '', steps: item.steps } } });
  assert.match(html, /Resume unsaved form/); assert.match(html, /unsaved request forms/);
  assert.match(html, /disabled="">Export all/);
});
test('DT process: overdue deadline badge, phone, missing-contact warning and Copilot instructions render', () => {
  const [item] = model.parsePrivacyImport(JSON.stringify({ schemaVersion: 1, requests: [{ requestId: 'r-1', type: 'opt_out', receivedAt: '2026-01-05T15:00:00Z', subjectLabel: 'Fictional', subjectPhone: '313-555-0100', summary: 'Example only.' }] })).requests;
  const html = render({ requests: [item], selected: item.requestId });
  assert.match(html, /Overdue \d+d/); assert.match(html, /Opt-out honored/);
  assert.match(html, /past a policy deadline/); assert.match(html, /\(313\) 555-0100/);
  assert.match(html, /needs both email and phone/); assert.match(html, /ConsumerBlockMgmt/);
  assert.match(html, /Instructions for Copilot/);
});
test('opt-outs and deletions render the DBAM ConsumerBlockMgmt layout with Search/Change rows, Add and reasons; access does not', () => {
  const [optOut, deletion] = model.parsePrivacyImport(JSON.stringify({ schemaVersion: 1, requests: [
    { requestId: 'r-1', type: 'opt_out', receivedAt: '2026-12-18T15:00:00Z', firstName: 'Alex', lastName: 'Fictional', subjectEmail: 'alex@example.test', subjectPhone: '(313) 555-0100', summary: 'Example only.' },
    { requestId: 'r-2', type: 'access', receivedAt: '2026-12-18T15:00:00Z', firstName: 'Sam', summary: 'Example only.' }] })).requests;
  const html = render({ requests: [optOut], selected: optOut.requestId });
  for (const label of ['FirstName Search', 'LastName Search', 'Email Search', 'Phone Search', 'FirstName Change', 'Phone Change', 'Block Change Type', 'Change Reason', 'Add Per Consumer OptOut', 'Lending Tree Request']) assert.match(html, new RegExp(label));
  assert.match(html, />3135550100</);
  assert.doesNotMatch(render({ requests: [deletion], selected: deletion.requestId }), /ConsumerBlockMgmt/);
});
test('saving re-syncs the form from the saved record, so a defaulted outcome does not leave it dirty', () => {
  const code = readFileSync(new URL('../src/components/PrivacyRequestsView.tsx', import.meta.url), 'utf8');
  assert.match(code, /const saved = onUpdate\([^\n]*\n(?:[^\n]*\/\/[^\n]*\n)*\s*setDraft\(\{ status: saved\.status, steps: saved\.steps[^\n]*completionNote: saved\.completionNote \}\)/);
});
test('requests can be added by hand, and a selected request offers to edit its name, email or phone', () => {
  const items = model.parsePrivacyImport(JSON.stringify(model.PRIVACY_REQUEST_EXAMPLE)).requests;
  assert.match(render(), /Add a request by hand/);
  const html = render({ requests: items, selected: items[1].requestId });
  assert.match(html, /Edit name, email or phone/);
  assert.match(html, /Send to Steve\/Travis \(0\)/); assert.match(html, /Needs DBAM block \(2\)/);
  const blocked = { ...items[1], steps: items[1].steps.map(s => ({ ...s, done: s.id.startsWith('block-') })) };
  const tab = render({ requests: [items[0], blocked], filter: 'handoff' });
  assert.match(tab, /Send to Steve\/Travis \(1\)/); const list = tab.slice(tab.indexOf('aria-label="Privacy request list"')); assert.match(list, /sam.example.test/); assert.doesNotMatch(list, /alex.example.test/);
});
