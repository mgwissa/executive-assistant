import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as review from '../src/lib/teamsAlerts.ts';
import { sampleTeamsNote, sampleTeamsRun } from '../src/editor-test/teamsAlertsFixtures.ts';

const nativeRequire = createRequire(import.meta.url);
const plain = value => JSON.parse(JSON.stringify(value));
const note = id => sampleTeamsNote(sampleTeamsRun({ runId: id }), id);
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
function loadStore(respond) {
  const queries = [];
  const client = { from(table) {
    const query = { table, equals: [], orders: [] };
    const chain = {
      select(fields) { query.fields = fields; return chain; },
      eq(k, v) { query.equals.push([k, v]); return chain; },
      ilike(k, v) { query.filter = [k, v]; return chain; },
      order(k, options) { query.orders.push([k, options]); return chain; },
      range(start, end) { query.range = [start, end]; queries.push(query); return respond(query); },
    }; return chain;
  } };
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL('../src/store/useTeamsAlertsStore.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name => name.endsWith('/supabase') ? { supabase: client }
    : name.endsWith('/teamsAlerts') ? review : nativeRequire(name), module, module.exports);
  return { store: module.exports.useTeamsAlertsStore, queries };
}
test('saved digests paginate with exact owner/title scope and newest-first stable ordering', async () => {
  const { store, queries } = loadStore(async q => ({ data: q.range[0] === 0 ? Array.from({ length: 200 }, (_, i) => note(`n-${i}`)) : [note('last')], error: null }));
  await store.getState().fetchAll('owner');
  assert.equal(store.getState().model.runs.length, 201);
  assert.deepEqual(plain(queries.map(q => q.range)), [[0, 199], [200, 399]]);
  for (const q of queries) {
    assert.equal(q.table, 'notes');
    assert.deepEqual(plain(q.equals), [['user_id', 'owner']]);
    assert.deepEqual(plain(q.filter), ['title', 'Teams alert digest%']);
    assert.deepEqual(plain(q.orders), [['created_at', { ascending: false }], ['id', null]]);
  }
});
test('later-page failure retains the last completely loaded saved history and receipt', async () => {
  let fail = false;
  const { store } = loadStore(async q => !fail ? { data: [note('saved')], error: null } : q.range[0] === 0
    ? { data: Array.from({ length: 200 }, (_, i) => note(`partial-${i}`)), error: null } : { data: null, error: { message: 'Second page unavailable' } });
  await store.getState().fetchAll('owner');
  const prior = plain(store.getState().model); const receipt = store.getState().loadedAt;
  fail = true; await store.getState().fetchAll('owner');
  assert.equal(store.getState().error, 'Second page unavailable');
  assert.deepEqual(plain(store.getState().model), prior);
  assert.equal(store.getState().loadedAt, receipt);
});
test('newer requests win and account switch or sign-out prevents old evidence resurrection', async () => {
  const reads = [deferred(), deferred(), deferred()]; let index = 0;
  const { store } = loadStore(() => reads[index++].promise);
  const old = store.getState().fetchAll('owner-a');
  const next = store.getState().fetchAll('owner-b');
  assert.equal(store.getState().model.runs.length, 0);
  reads[1].resolve({ data: [note('new-owner')], error: null }); await next;
  reads[0].resolve({ data: [note('old-owner')], error: null }); await old;
  assert.equal(store.getState().model.runs[0].runId, 'new-owner');
  const pending = store.getState().fetchAll('owner-b'); store.getState().clear();
  reads[2].resolve({ data: [note('late')], error: null }); await pending;
  assert.equal(store.getState().userId, null);
  assert.equal(store.getState().model.runs.length, 0);
  assert.equal(store.getState().loadedAt, null);
});
for (const extra of [false, true]) test(`bounded history uses a sentinel, extra note ${extra}`, async () => {
  const { store, queries } = loadStore(async q => ({ data: q.range[0] === 10_000 ? extra ? [note('sentinel')] : []
    : Array.from({ length: 200 }, (_, i) => note(`${q.range[0]}-${i}`)), error: null }));
  await store.getState().fetchAll('owner');
  assert.equal(queries.length, 51);
  assert.deepEqual(plain(queries.at(-1).range), [10_000, 10_000]);
  assert.equal(store.getState().truncated, extra);
  assert.equal(store.getState().model.runs.length, 10_000);
  assert.equal(store.getState().model.runs.some(r => r.runId === 'sentinel'), false);
});

test('overlapping same-owner refreshes ignore stale errors after the newest successful result', async () => {
  const reads = [deferred(), deferred()]; let index = 0;
  const { store } = loadStore(() => reads[index++].promise);
  const old = store.getState().fetchAll('owner');
  const next = store.getState().fetchAll('owner');
  reads[1].resolve({ data: [note('newest')], error: null }); await next;
  reads[0].resolve({ data: null, error: { message: 'Stale failure' } }); await old;
  assert.equal(store.getState().error, null);
  assert.equal(store.getState().model.runs[0].runId, 'newest');
});

test('null or malformed success responses do not erase saved evidence', async () => {
  let response = { data: [note('saved')], error: null };
  const { store } = loadStore(async () => response);
  await store.getState().fetchAll('owner');
  for (const data of [null, {}, [{ id: 'broken' }]]) {
    response = { data, error: null }; await store.getState().fetchAll('owner');
    assert.match(store.getState().error, /incomplete or malformed/);
    assert.equal(store.getState().model.runs[0].runId, 'saved');
  }
});
