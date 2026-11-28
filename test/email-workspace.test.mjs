import test from 'node:test';
import assert from 'node:assert/strict';
import { makeApp } from '../server/app.mjs';
import { openDatabase } from '../server/sqlite.mjs';

test('an email invite creates one scoped editor session and supports revocation and sign-in recovery', async () => {
  const database = openDatabase(':memory:');
  const app = makeApp(Object.create(null));
  async function call(route, method = 'GET', payload, cookie, extraHeaders = {}) {
    const headers = new Headers(extraHeaders);
    if (cookie) headers.set('Cookie', cookie);
    if (payload !== undefined) headers.set('Content-Type', 'application/json');
    const response = await app.fetch(new Request('https://commonpage.test/api/' + route, {
      method, headers, body: payload === undefined ? undefined : JSON.stringify(payload)
    }), { DB: database });
    const cookieHeader = response.headers.get('set-cookie');
    return { status: response.status, body: await response.json(), cookie: cookieHeader?.split(';')[0], cookieHeader };
  }
  try {
    const owner = await call('personal/workspaces', 'POST', { name: 'Ava Owner', email: ' AVA@example.test ' });
    assert.equal(owner.status, 201);
    assert.match(owner.cookieHeader, /HttpOnly.*SameSite=Lax.*Secure/);
    assert.equal(owner.body.session.member.email, 'ava@example.test');
    const created = await call('documents', 'POST', { title: 'Private roadmap' }, owner.cookie);
    assert.equal(created.status, 201);
    const id = created.body.document.id;
    const doc = 'documents/' + id;
    assert.equal((await call(doc)).status, 401);
    assert.equal((await call(doc, 'GET', undefined, undefined, {
      'X-Workspace': owner.body.session.workspace, 'X-Demo-User': 'alex'
    })).status, 404);
    assert.equal((await call(doc + '/shares', 'PUT', { email: 'bad-address' }, owner.cookie)).status, 422);
    assert.equal((await call(doc + '/shares', 'PUT', { email: 'ava@example.test' }, owner.cookie)).status, 422);
    const invited = await call(doc + '/shares', 'PUT', { email: 'RAVI@example.test', name: 'Ravi Editor' }, owner.cookie);
    assert.equal(invited.status, 200);
    assert.equal(invited.body.invitation.email, 'ravi@example.test');
    assert.equal(invited.body.members[0].access, 'pending');
    const token = invited.body.invitation.token;
    const listed = await call(doc + '/shares', 'GET', undefined, owner.cookie);
    assert(!JSON.stringify(listed.body).includes(token));
    assert.equal((await call('personal/invite', 'POST', { token })).body.invite.title, 'Private roadmap');
    const claimed = await Promise.all([call('personal/accept', 'POST', { token }), call('personal/accept', 'POST', { token })]);
    assert.deepEqual(claimed.map(result => result.status).sort(), [200, 404]);
    const editor = claimed.find(result => result.status === 200);
    assert.equal(editor.body.session.member.email, 'ravi@example.test');
    assert.equal(editor.body.documentId, id);
    assert.equal((await call(doc + '/shares', 'GET', undefined, editor.cookie)).status, 403);
    assert.equal((await call(doc, 'GET', undefined, editor.cookie)).body.document.access, 'editor');
    assert.equal((await call(doc, 'PUT', { title: 'Ravi’s edit', version: 1, content: [['p', 'Ready']] }, editor.cookie)).status, 200);
    assert.equal((await call(doc, 'GET', undefined, owner.cookie)).body.document.title, 'Ravi’s edit');
    assert.equal((await call(doc + '/shares', 'DELETE', { member: editor.body.session.member.id }, owner.cookie)).status, 200);
    assert.equal((await call(doc, 'GET', undefined, editor.cookie)).status, 404);
    assert.equal((await call(doc, 'PUT', { title: 'Revoked', version: 2, content: [] }, editor.cookie)).status, 404);
    const firstKey = await call('personal/key', 'PUT', {}, owner.cookie);
    const secondKey = await call('personal/key', 'PUT', {}, owner.cookie);
    await call('personal/session', 'DELETE', {}, owner.cookie);
    assert.equal((await call(doc, 'GET', undefined, owner.cookie)).status, 401);
    assert.equal((await call('personal/sign-in', 'POST', { token: firstKey.body.token })).status, 404);
    const returned = await call('personal/sign-in', 'POST', { token: secondKey.body.token });
    assert.equal((await call(doc, 'GET', undefined, returned.cookie)).status, 200);

    const expiring = await call(doc + '/shares', 'PUT', { email: 'late@example.test' }, returned.cookie);
    await database.prepare('UPDATE personal_invites SET expires_at = 0 WHERE document_id = ?').bind(id).run();
    assert.equal((await call('personal/accept', 'POST', { token: expiring.body.invitation.token })).status, 404);
  } finally {
    database.close();
  }
});
