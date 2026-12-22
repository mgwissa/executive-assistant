import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as model from '../src/lib/privacyRequests.ts';
const nativeRequire = createRequire(import.meta.url);
const normalize = v => JSON.parse(JSON.stringify(v));
function load() {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL('../src/store/usePrivacyRequestsStore.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => name.endsWith('/privacyRequests') ? model : nativeRequire(name), module, module.exports);
  return module.exports.usePrivacyRequestsStore;
}
const input = () => model.parsePrivacyImport(JSON.stringify(model.PRIVACY_REQUEST_EXAMPLE));
test('memory store keeps progress, dedupes imports, validates whole batches and rejects stale saves', () => {
  const store = load(); store.getState().setOwner('owner');
  assert.deepEqual(normalize(store.getState().importRequests('owner', input())), { added: 2, skipped: 0 });
  const item = store.getState().requests[0];
  const draft = { status: 'in_progress', steps: item.steps, notes: 'Fictional progress.', completionNote: '' };
  store.getState().putDraft('owner', item.requestId, draft);
  assert.equal(store.getState().drafts[item.requestId], draft);
  const saved = store.getState().update('owner', item.requestId, item.updatedAt, draft);
  assert.equal(saved.status, 'in_progress'); assert.notEqual(saved.updatedAt, item.updatedAt);
  assert.equal(store.getState().drafts[item.requestId], undefined);
  assert.throws(() => store.getState().update('owner', item.requestId, item.updatedAt, draft), /changed/);
  store.getState().importRequests('owner', input());
  assert.equal(store.getState().requests[0].notes, 'Fictional progress.');
  const before = normalize(store.getState().requests);
  const invalid = input(); invalid.requests[1].type = 'made-up';
  assert.throws(() => store.getState().importRequests('owner', invalid));
  assert.deepEqual(normalize(store.getState().requests), before);
});
test('account changes and sign-out clear all memory and drafts; stale account writes fail', () => {
  const store = load(); store.getState().setOwner('first'); store.getState().importRequests('first', input());
  const item = store.getState().requests[0]; store.getState().putDraft('first', item.requestId, { status: 'waiting', steps: item.steps, notes: 'Draft', completionNote: '' });
  store.getState().setOwner('second');
  assert.deepEqual(normalize(store.getState().requests), []); assert.deepEqual(normalize(store.getState().drafts), {});
  assert.throws(() => store.getState().importRequests('first', input()), /session changed/);
  store.getState().clear(); assert.equal(store.getState().ownerId, null);
});
test('new feature has no database, provider, browser persistence or background intake dependencies', () => {
  for (const file of ['src/store/usePrivacyRequestsStore.ts', 'src/lib/privacyRequests.ts', 'src/components/PrivacyRequestsPage.tsx', 'src/components/PrivacyRequestsView.tsx']) {
    const code = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(code, /from ['"].*supabase|fetch\(|localStorage\.|sessionStorage\.|indexedDB\.|sendBeacon\(/);
  }
});
test('shell keeps the unload warning and owner isolation active outside the tracker route', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /privacyRequestCount = usePrivacyRequestsStore/);
  assert.match(app, /window.addEventListener\('beforeunload', warn\)/);
  assert.match(app, /setPrivacyOwner\(user.id\)/);
  assert.match(app, /clearPrivacyRequests\(\)/);
});

test('store edits contact details with a version check, and the edit survives re-importing the same file', () => {
  const store = load(); store.getState().setOwner('owner');
  store.getState().importRequests('owner', input());
  const item = store.getState().requests[1];
  const subject = { firstName: item.firstName, lastName: item.lastName, subjectEmail: item.subjectEmail, subjectPhone: '555-010-0002' };
  const saved = store.getState().updateSubject('owner', item.requestId, item.updatedAt, subject);
  assert.equal(saved.subjectPhone, '5550100002');
  assert.throws(() => store.getState().updateSubject('owner', item.requestId, item.updatedAt, subject), /changed/);
  assert.throws(() => store.getState().updateSubject('other', item.requestId, saved.updatedAt, subject), /session/);
  store.getState().importRequests('owner', input());
  assert.equal(store.getState().requests[1].subjectPhone, '5550100002');
});
