import { fontFamilies } from '../public/fonts.js';
import { authRoute, personalContext, personalSharing } from './personal.mjs';

const people = [
  { id: 'alex', name: 'Alex Morgan', initials: 'AM' },
  { id: 'priya', name: 'Priya Shah', initials: 'PS' },
  { id: 'sam', name: 'Sam Rivera', initials: 'SR' }
];

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const documentId = /^(welcome|[a-f0-9-]{36})$/i;
const allowedTags = new Set(['p', 'div', 'br', 'strong', 'em', 'u', 'h2', 'h3', 'ul', 'ol', 'li']);
const maxBodyBytes = 300_000;
const maxFileBytes = 65_536;

const sample = [
  ['h2', 'Launch brief'],
  ['p', 'Use this page to align the team before a project kicks off.'],
  ['h3', 'What we’re shipping'],
  ['p', 'A shared workspace for short documents that move projects forward.'],
  ['h3', 'Before kickoff'],
  ['ul', ['li', 'Agree on the first milestone'], ['li', 'Assign an owner to each action item'], ['li', 'Share this brief with your team']]
];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new HttpError(status, message);
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

async function readJson(request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    fail(415, 'Send this request as JSON.');
  }
  if (Number(request.headers.get('content-length')) > maxBodyBytes) {
    fail(413, 'This document is too large.');
  }
  const reader = request.body?.getReader();
  if (!reader) fail(400, 'Supply a JSON object.');
  const decoder = new TextDecoder();
  let bytes = 0;
  let value = '';
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > maxBodyBytes) {
      await reader.cancel();
      fail(413, 'This document is too large.');
    }
    value += decoder.decode(chunk.value, { stream: true });
  }

  let parsed;
  try {
    parsed = JSON.parse(value + decoder.decode());
  } catch {
    fail(400, 'Invalid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail(400, 'Supply a JSON object.');
  return parsed;
}

function titleOf(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120) {
    fail(422, 'Enter a title between 1 and 120 characters.');
  }
  return value.trim();
}

function documentContent(content) {
  if (!Array.isArray(content)) fail(422, 'Invalid document content.');
  let visited = 0;
  let chars = 0;
  function visit(node, depth) {
    visited++;
    if (visited > 8000 || depth > 32) fail(422, 'This document has too many formatting elements.');
    if (typeof node === 'string') {
      chars += node.length;
      if (chars > 150_000) fail(422, 'This document is too long.');
      return;
    }
    if (Array.isArray(node) && node[0] === 'font') {
      if (!fontFamilies.has(node[1])) fail(422, 'Unsupported font in this document.');
      for (const child of node.slice(2)) visit(child, depth + 1);
      return;
    }
    if (!Array.isArray(node) || !allowedTags.has(node[0]) || (node[0] === 'br' && node.length !== 1)) {
      fail(422, 'Unsupported formatting in this document.');
    }
    for (const child of node.slice(1)) visit(child, depth + 1);
  }
  for (const node of content) visit(node, 0);
  return content;
}

function mdInline(line) {
  const result = [];
  const syntax = /(\*\*|__)([^\n]+?)\1|\*([^*\n]+?)\*|_([^_\n]+?)_/g;
  let end = 0;
  for (const match of line.matchAll(syntax)) {
    if (match.index > end) result.push(line.slice(end, match.index));
    result.push(match[2] === undefined ? ['em', match[3] ?? match[4]] : ['strong', match[2]]);
    end = match.index + match[0].length;
  }
  if (end < line.length) result.push(line.slice(end));
  return result;
}

function importedContent(filename, text) {
  if (typeof filename !== 'string' || !/\.(txt|md)$/i.test(filename) || filename.length > 255) {
    fail(422, 'Choose a .txt or .md file.');
  }
  if (typeof text !== 'string' || !text.trim() || text.includes('\0')) fail(422, 'Choose a nonempty UTF-8 text file.');
  if (new TextEncoder().encode(text).length > maxFileBytes) fail(413, 'Files must be 64 KB or smaller.');
  const markdown = /\.md$/i.test(filename);
  const output = [];
  let list;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const heading = markdown && /^(#{1,6})\s+(.+)$/.exec(line);
    const item = markdown && /^(?:([-*+])|(\d+)\.)\s+(.+)$/.exec(line);
    if (item) {
      const tag = item[1] ? 'ul' : 'ol';
      if (!list || list[0] !== tag) {
        list = [tag];
        output.push(list);
      }
      list.push(['li', ...mdInline(item[3])]);
      continue;
    }
    list = undefined;
    if (heading) {
      output.push([heading[1].length === 1 ? 'h2' : 'h3', ...mdInline(heading[2])]);
    } else if (line) {
      output.push(['p', ...(markdown ? mdInline(line) : [line])]);
    } else if (!markdown) {
      output.push(['p', ['br']]);
    }
  }
  const stem = filename.replace(/\.(txt|md)$/i, '').trim().slice(0, 120).trim();
  return { title: stem || 'Imported document', content: documentContent(output) };
}

function hasFontMarks(nodes) {
  return nodes.some(node => Array.isArray(node) && (node[0] === 'font' || hasFontMarks(node.slice(1))));
}

function withoutFontMarks(nodes) {
  return nodes.flatMap(node => {
    if (typeof node === 'string') return [node];
    if (node[0] === 'font') return withoutFontMarks(node.slice(2));
    return [[node[0], ...withoutFontMarks(node.slice(1))]];
  });
}

function dto(row, user, withContent = true, supportsFonts = true) {
  const content = withContent ? JSON.parse(row.content) : null;
  return {
    id: row.id,
    title: row.title,
    owner: row.owner,
    access: row.owner === user ? 'owner' : 'editor',
    version: row.version,
    updatedAt: row.updated_at,
    ...(withContent ? { content: supportsFonts ? content : withoutFontMarks(content) } : {})
  };
}

export async function api(request, database) {
  try {
    const route = new URL(request.url).pathname;
    const method = request.method;
    if (request.headers.get('sec-fetch-site') === 'cross-site' && method !== 'GET') {
      fail(403, 'Use the Commonpage workspace to make changes.');
    }
    if (route === '/api/health' && method === 'GET') {
      await database.prepare('SELECT 1 FROM documents LIMIT 1').first();
      return json({ status: 'ok' });
    }

    const authHelpers = { fail, json, readJson };
    if (route.startsWith('/api/personal/')) {
      return await authRoute(request, database, route, authHelpers);
    }

    const demoUser = request.headers.get('x-demo-user');
    const personal = demoUser === null ? await personalContext(request, database) : null;
    const workspace = personal?.workspace ?? request.headers.get('x-workspace');
    const user = personal?.member.id ?? demoUser;
    if (!personal && (!uuid.test(workspace ?? '') || !people.some(person => person.id === user))) {
      fail(401, 'Open a workspace to continue.');
    }

    const docTable = personal ? 'personal_documents' : 'documents';
    const shareTable = personal ? 'personal_shares' : 'shares';
    const query = (sql, ...params) => database.prepare(sql).bind(...params);
    const accessSQL = `(${docTable}.owner = ? OR EXISTS (
      SELECT 1 FROM ${shareTable} WHERE workspace = ${docTable}.workspace
        AND document_id = ${docTable}.id AND member = ?
    ))`;

    async function visible(id) {
      const row = await query(`SELECT * FROM ${docTable} WHERE workspace = ? AND id = ? AND ${accessSQL}`,
        workspace, id, user, user).first();
      if (!row) fail(404, 'This document is unavailable to your profile.');
      return row;
    }

    async function create(fields) {
      const row = await query(`INSERT INTO ${docTable} (workspace, id, owner, title, content, updated_at)
        VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
        workspace, crypto.randomUUID(), user, fields.title, JSON.stringify(fields.content), new Date().toISOString()).first();
      return json({ document: dto(row, user) }, 201);
    }

    if (route === '/api/documents' && method === 'GET') {
      if (!personal) {
        await query(`INSERT OR IGNORE INTO documents (workspace, id, owner, title, content, updated_at)
          VALUES (?, 'welcome', 'alex', 'Launch brief', ?, ?)`, workspace, JSON.stringify(sample), new Date().toISOString()).run();
      }
      const rows = await query(`SELECT id, owner, title, version, updated_at FROM ${docTable}
        WHERE workspace = ? AND ${accessSQL} ORDER BY updated_at DESC, id`, workspace, user, user).all();
      const visiblePeople = personal ? (await query(`SELECT DISTINCT members.id, members.name
        FROM personal_members AS members JOIN personal_documents
          ON members.workspace = personal_documents.workspace AND members.id = personal_documents.owner
        WHERE personal_documents.workspace = ? AND ${accessSQL}`, workspace, user, user).all()).results : people;
      return json({ documents: rows.results.map(row => dto(row, user, false)), people: visiblePeople });
    }

    if (route === '/api/documents' && method === 'POST') {
      const fields = await readJson(request);
      return await create({ title: titleOf(fields.title ?? 'Untitled document'), content: [] });
    }

    if (route === '/api/import' && method === 'POST') {
      const { filename, text } = await readJson(request);
      return await create(importedContent(filename, text));
    }

    const match = /^\/api\/documents\/([^/]+)(\/shares)?$/.exec(route);
    if (!match || !documentId.test(match[1])) fail(404, 'Page not found.');
    const [, id, sharing] = match;
    const row = await visible(id);

    const supportsFonts = request.headers.get('x-commonpage-fonts') === '1';
    if (!sharing && method === 'GET') return json({ document: dto(row, user, true, supportsFonts) });

    if (!sharing && method === 'PUT') {
      if (!supportsFonts && hasFontMarks(JSON.parse(row.content))) {
        fail(409, 'Refresh this browser tab before editing a document with custom fonts.');
      }
      const fields = await readJson(request);
      const title = titleOf(fields.title);
      const content = documentContent(fields.content);
      if (!Number.isSafeInteger(fields.version) || fields.version < 1) fail(422, 'A valid document version is required.');
      const updated = await query(`UPDATE ${docTable} SET title = ?, content = ?, version = version + 1, updated_at = ?
        WHERE workspace = ? AND id = ? AND version = ? AND ${accessSQL} RETURNING *`,
        title, JSON.stringify(content), new Date().toISOString(), workspace, id, fields.version, user, user).first();
      if (!updated) {
        await visible(id);
        fail(409, 'A newer version was saved. Copy your draft before reloading the document.');
      }
      return json({ document: dto(updated, user) });
    }

    if (sharing) {
      if (row.owner !== user) fail(403, 'Only the owner can manage access.');
      if (personal) return await personalSharing(request, database, personal, id, authHelpers);
      if (method === 'PUT' || method === 'DELETE') {
        const { member } = await readJson(request);
        if (member === user || !people.some(person => person.id === member)) fail(422, 'Choose another demo profile.');
        const statement = method === 'PUT'
          ? 'INSERT OR IGNORE INTO shares (workspace, document_id, member) VALUES (?, ?, ?)'
          : 'DELETE FROM shares WHERE workspace = ? AND document_id = ? AND member = ?';
        await query(statement, workspace, id, member).run();
      } else if (method !== 'GET') {
        fail(405, 'Method not supported.');
      }
      const shares = await query('SELECT member FROM shares WHERE workspace = ? AND document_id = ? ORDER BY member', workspace, id).all();
      return json({ members: shares.results.map(share => share.member) });
    }

    fail(405, 'Method not supported.');
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error('Commonpage API error', error);
    return json({ error: 'The workspace could not save or load your request. Try again.' }, 500);
  }
}
