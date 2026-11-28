import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { makeApp } from '../server/app.mjs';
import { loadAssets } from '../server/assets.mjs';
import { openDatabase } from '../server/sqlite.mjs';

function client(database, workspace = randomUUID(), supportsFonts = true) {
  const app = makeApp(Object.create(null));
  return async (who, route, method = 'GET', payload) => {
    const headers = { 'X-Demo-User': who, 'X-Workspace': workspace };
    if (supportsFonts) headers['X-Commonpage-Fonts'] = '1';
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    const request = new Request('http://localhost/api/' + route, {
      method, headers, body: payload === undefined ? undefined : JSON.stringify(payload)
    });
    const response = await app.fetch(request, { DB: database });
    return { status: response.status, data: await response.json() };
  };
}

test('owner can share a formatted document, editor can save, and revocation blocks access after reopen', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'commonpage-'));
  const filename = join(directory, 'workspace.sqlite');
  const workspace = randomUUID();
  let database = openDatabase(filename);
  try {
    let call = client(database, workspace);
    const { status, data: { document } } = await call('alex', 'documents', 'POST', { title: 'Roadmap' });
    const route = 'documents/' + document.id;
    assert.equal(status, 201);
    assert.equal((await call('priya', route)).status, 404);
    assert.equal((await call('alex', route + '/shares', 'PUT', { member: 'priya' })).status, 200);
    assert.equal((await call('priya', route + '/shares', 'PUT', { member: 'sam' })).status, 403);
    assert.equal((await call('sam', route)).status, 404);
    assert.equal((await client(database)('alex', route)).status, 404);
    const emphasis = ['strong', ['em', ['u', 'Ready']]];
    const content = [['h2', 'Milestones'], ['p', ['font', 'lora', emphasis]], ['ol', ['li', 'Launch']]];
    const saved = await call('priya', route, 'PUT', { title: 'Team roadmap', content, version: document.version });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.data.document.content, content);
    assert.equal((await call('alex', route, 'PUT', { title: 'Stale', content: [], version: document.version })).status, 409);
    database.close();
    database = openDatabase(filename);
    call = client(database, workspace);
    const reopened = (await call('priya', route)).data.document;
    assert.deepEqual(reopened.content, content);
    assert.equal(reopened.title, 'Team roadmap');
    assert.equal(reopened.version, 2);
    const legacy = client(database, workspace, false);
    assert.deepEqual((await legacy('priya', route)).data.document.content[1], ['p', emphasis]);
    assert.equal((await legacy('priya', route, 'PUT', { title: 'Legacy edit', version: 2, content: [] })).status, 409);
    assert.equal((await call('alex', route, 'PUT', { title: 'Invalid font', version: 2, content: [['font', 'unknown', 'Text']] })).status, 422);
    const shared = (await call('priya', 'documents')).data.documents;
    assert.equal(shared.find(item => item.id === document.id).access, 'editor');
    assert.equal((await call('alex', route + '/shares', 'DELETE', { member: 'priya' })).status, 200);
    assert.equal((await call('priya', route)).status, 404);
    assert.equal((await call('priya', route, 'PUT', { title: 'Revoked', content: [], version: 2 })).status, 404);
    assert.equal((await call('priya', 'documents')).data.documents.length, 0);
  } finally {
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('imports safe Markdown syntax and enforces file, title, and content constraints', async () => {
  const database = openDatabase(':memory:');
  try {
    const call = client(database);
    const imported = await call('alex', 'import', 'POST', {
      filename: 'Plan.md', text: '# Plan\n\n- **One**\n- *Two*\n\n1. Three\n\n<img src=x>'
    });
    assert.equal(imported.status, 201);
    assert.equal(imported.data.document.title, 'Plan');
    assert.deepEqual(imported.data.document.content, [
      ['h2', 'Plan'], ['ul', ['li', ['strong', 'One']], ['li', ['em', 'Two']]],
      ['ol', ['li', 'Three']], ['p', '<img src=x>']
    ]);
    const plain = await call('sam', 'import', 'POST', { filename: 'notes.txt', text: '**Literal**\n\nnext line' });
    assert.deepEqual(plain.data.document.content, [['p', '**Literal**'], ['p', ['br']], ['p', 'next line']]);
    assert.equal((await call('alex', 'import', 'POST', { filename: 'bad.pdf', text: 'abc' })).status, 422);
    assert.equal((await call('alex', 'import', 'POST', { filename: 'large.txt', text: 'é'.repeat(32_769) })).status, 413);
    assert.equal((await call('stranger', 'documents')).status, 401);
    assert.equal((await call('alex', 'documents', 'POST', { title: '   ' })).status, 422);
    const route = 'documents/' + imported.data.document.id;
    assert.equal((await call('alex', route, 'PUT', { version: 1, title: 'Plan', content: [['script', 'x']] })).status, 422);
  } finally {
    database.close();
  }
});

test('static app serves an editor with restrictive content headers', async () => {
  const app = makeApp(await loadAssets());
  const response = await app.fetch(new Request('http://localhost/'), {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await response.text(), /aria-label="Document pages"/);
  assert.equal((await app.fetch(new Request('http://localhost/missing'), {})).status, 404);
});
