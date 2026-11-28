const sessionCookie = 'commonpage_session';
const inviteLifetime = 7 * 24 * 60 * 60 * 1000;
const sessionLifetime = 30 * 24 * 60 * 60 * 1000;
const opaqueToken = /^[a-f0-9]{64}$/;

const toHex = buffer => Array.from(buffer, byte => byte.toString(16).padStart(2, '0')).join('');
const newToken = () => toHex(crypto.getRandomValues(new Uint8Array(32)));

async function digest(secret) {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))));
}

function sessionValue(request) {
  const cookie = request.headers.get('Cookie') ?? '';
  const pair = cookie.split(';').map(item => item.trim()).find(item => item.startsWith(sessionCookie + '='));
  const value = pair?.slice(sessionCookie.length + 1);
  return opaqueToken.test(value ?? '') ? value : null;
}

function responseWithCookie(response, request, token, age) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  response.headers.append('Set-Cookie', sessionCookie + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age + secure);
  return response;
}

function emailIdentity(value, fail) {
  const address = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (address.length > 254 || !/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/u.test(address) || /[\x00-\x1f\x7f]/.test(address)) {
    fail(422, 'Enter a valid email address.');
  }
  return address;
}

function displayName(value, fallback, fail) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name.length > 80) fail(422, 'Use a name of 80 characters or fewer.');
  return name || fallback;
}

function asMember(row) {
  return { id: row.id, name: row.name, email: row.email };
}

export async function personalContext(request, database) {
  const token = sessionValue(request);
  if (!token) return null;
  const row = await database.prepare(`SELECT members.workspace, members.id, members.name, members.email
    FROM personal_sessions AS sessions JOIN personal_members AS members
      ON members.workspace = sessions.workspace AND members.id = sessions.member
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?`).bind(await digest(token), Date.now()).first();
  return row ? { workspace: row.workspace, member: asMember(row) } : null;
}

export async function authRoute(request, database, route, { fail, json, readJson }) {
  const query = (sql, ...params) => database.prepare(sql).bind(...params);
  const method = request.method;
  if (route === '/api/personal/session' && method === 'GET') {
    return json({ session: await personalContext(request, database) });
  }
  if (route === '/api/personal/session' && method === 'DELETE') {
    await readJson(request);
    const token = sessionValue(request);
    if (token) await query('DELETE FROM personal_sessions WHERE token_hash = ?', await digest(token)).run();
    return responseWithCookie(json({ session: null }), request, '', 0);
  }
  if (route === '/api/personal/key' && method === 'PUT') {
    await readJson(request);
    const context = await personalContext(request, database);
    if (!context) fail(401, 'Open a workspace before creating a sign-in link.');
    const token = newToken();
    await query(`INSERT INTO personal_access_keys (workspace, member, token_hash) VALUES (?, ?, ?)
      ON CONFLICT (workspace, member) DO UPDATE SET token_hash = excluded.token_hash`,
      context.workspace, context.member.id, await digest(token)).run();
    return json({ token });
  }
  if (route === '/api/personal/sign-in' && method === 'POST') {
    const { token } = await readJson(request);
    if (typeof token !== 'string' || !opaqueToken.test(token)) fail(404, 'This sign-in link is unavailable.');
    const keyHash = await digest(token);
    const secret = newToken();
    const sessionHash = await digest(secret);
    const [, { results: [row] }] = await database.batch([
      query(`INSERT INTO personal_sessions (token_hash, workspace, member, expires_at)
        SELECT ?, workspace, member, ? FROM personal_access_keys WHERE token_hash = ?`,
        sessionHash, Date.now() + sessionLifetime, keyHash),
      query(`SELECT members.workspace, members.id, members.name, members.email
        FROM personal_sessions AS sessions JOIN personal_members AS members
          ON members.workspace = sessions.workspace AND members.id = sessions.member
        WHERE sessions.token_hash = ?`, sessionHash)
    ]);
    if (!row) fail(404, 'This sign-in link was replaced or is unavailable.');
    return responseWithCookie(json({ session: { workspace: row.workspace, member: asMember(row) } }),
      request, secret, sessionLifetime / 1000);
  }
  if (route === '/api/personal/workspaces' && method === 'POST') {
    const data = await readJson(request);
    const email = emailIdentity(data.email, fail);
    const name = displayName(data.name, email.split('@')[0].slice(0, 80), fail);
    const workspace = crypto.randomUUID();
    const member = { id: crypto.randomUUID(), name, email };
    const token = newToken();
    await database.batch([
      query('INSERT INTO personal_members (workspace, id, name, email) VALUES (?, ?, ?, ?)',
        workspace, member.id, name, email),
      query('INSERT INTO personal_sessions (token_hash, workspace, member, expires_at) VALUES (?, ?, ?, ?)',
        await digest(token), workspace, member.id, Date.now() + sessionLifetime)
    ]);
    return responseWithCookie(json({ session: { workspace, member } }, 201), request, token, sessionLifetime / 1000);
  }
  if ((route === '/api/personal/invite' || route === '/api/personal/accept') && method === 'POST') {
    const { token } = await readJson(request);
    if (typeof token !== 'string' || !opaqueToken.test(token)) fail(404, 'This invitation is unavailable.');
    const tokenHash = await digest(token);
    const now = Date.now();
    if (route === '/api/personal/invite') {
      const row = await query(`SELECT invitee.email, documents.title, inviter.name AS inviter
        FROM personal_invites AS invites JOIN personal_documents AS documents
          ON documents.workspace = invites.workspace AND documents.id = invites.document_id
        JOIN personal_members AS invitee ON invitee.workspace = invites.workspace AND invitee.id = invites.member
        JOIN personal_members AS inviter ON inviter.workspace = documents.workspace AND inviter.id = documents.owner
        WHERE invites.token_hash = ? AND invites.expires_at > ? AND invites.claimed_session IS NULL`, tokenHash, now).first();
      if (!row) fail(404, 'This invitation has expired, was used, or was removed.');
      return json({ invite: row });
    }
    const secret = newToken();
    const sessionHash = await digest(secret);
    const [, , , { results: [row] }] = await database.batch([
      query(`UPDATE personal_invites SET claimed_session = ?
        WHERE token_hash = ? AND expires_at > ? AND claimed_session IS NULL`, sessionHash, tokenHash, now),
      query(`INSERT OR IGNORE INTO personal_shares (workspace, document_id, member)
        SELECT workspace, document_id, member FROM personal_invites WHERE token_hash = ? AND claimed_session = ?`,
        tokenHash, sessionHash),
      query(`INSERT INTO personal_sessions (token_hash, workspace, member, expires_at)
        SELECT ?, workspace, member, ? FROM personal_invites WHERE token_hash = ? AND claimed_session = ?`,
        sessionHash, now + sessionLifetime, tokenHash, sessionHash),
      query(`SELECT members.workspace, members.id, members.name, members.email, invites.document_id
      FROM personal_invites AS invites JOIN personal_members AS members
        ON members.workspace = invites.workspace AND members.id = invites.member
      WHERE invites.token_hash = ? AND invites.claimed_session = ?`, tokenHash, sessionHash)
    ]);
    if (!row) fail(404, 'This invitation has expired, was used, or was removed.');
    return responseWithCookie(json({
      session: { workspace: row.workspace, member: asMember(row) },
      documentId: row.document_id
    }), request, secret, sessionLifetime / 1000);
  }
  fail(405, 'Method not supported.');
}

export async function personalSharing(request, database, context, documentId, { fail, json, readJson }) {
  const { workspace, member: owner } = context;
  const query = (sql, ...params) => database.prepare(sql).bind(...params);
  const method = request.method;
  let invitation;
  if (method === 'PUT') {
    const data = await readJson(request);
    const email = emailIdentity(data.email, fail);
    if (email === owner.email) fail(422, 'Enter another person’s email address.');
    const name = displayName(data.name, email.split('@')[0].slice(0, 80), fail);
    const token = newToken();
    const expires = Date.now() + inviteLifetime;
    await database.batch([
      query('INSERT OR IGNORE INTO personal_members (workspace, id, name, email) VALUES (?, ?, ?, ?)',
        workspace, crypto.randomUUID(), name, email),
      query(`INSERT INTO personal_invites (workspace, document_id, member, token_hash, expires_at)
        SELECT workspace, ?, id, ?, ? FROM personal_members WHERE workspace = ? AND email = ?
        ON CONFLICT (workspace, document_id, member)
        DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, claimed_session = NULL`,
        documentId, await digest(token), expires, workspace, email)
    ]);
    invitation = { email, token, expiresAt: new Date(expires).toISOString() };
  } else if (method === 'DELETE') {
    const { member } = await readJson(request);
    if (typeof member !== 'string' || !/^[a-f0-9-]{36}$/i.test(member) || member === owner.id) {
      fail(422, 'Choose the person whose access you want to remove.');
    }
    await database.batch([
      query('DELETE FROM personal_invites WHERE workspace = ? AND document_id = ? AND member = ?', workspace, documentId, member),
      query('DELETE FROM personal_shares WHERE workspace = ? AND document_id = ? AND member = ?', workspace, documentId, member)
    ]);
  } else if (method !== 'GET') {
    fail(405, 'Method not supported.');
  }
  const { results } = await query(`SELECT members.id, members.name, members.email,
      CASE WHEN shares.member IS NOT NULL THEN 'editor'
        WHEN invites.expires_at <= ? THEN 'expired' ELSE 'pending' END AS access
    FROM personal_invites AS invites JOIN personal_members AS members
      ON members.workspace = invites.workspace AND members.id = invites.member
    LEFT JOIN personal_shares AS shares
      ON shares.workspace = invites.workspace AND shares.document_id = invites.document_id AND shares.member = invites.member
    WHERE invites.workspace = ? AND invites.document_id = ? ORDER BY members.name, members.email`,
    Date.now(), workspace, documentId).all();
  return json({ members: results, invitation });
}
