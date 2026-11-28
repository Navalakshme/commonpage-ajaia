import { fontGroups, fontFamilies, fontIdForFamily } from './fonts.js';
import { pagedEditor } from './pagination.js';

const $ = id => document.getElementById(id);
const editor = $('content');
const pagination = pagedEditor(editor);
const title = $('title');
const profile = $('profile');
const status = $('status');
const fontPicker = $('font-family');
for (const [label, choices] of fontGroups) {
  const group = document.createElement('optgroup');
  group.label = label;
  for (const [id, name] of choices) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = name;
    group.append(option);
  }
  fontPicker.append(group);
}
const allowedTags = new Set(['p', 'div', 'br', 'strong', 'em', 'u', 'h2', 'h3', 'ul', 'ol', 'li']);
const aliases = { b: 'strong', i: 'em' };
const demo = new URLSearchParams(location.hash.slice(1));
const linkKind = demo.has('invite') ? 'invite' : 'signIn';
const pendingToken = demo.get(linkKind);
const workspacePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const storedWorkspace = localStorage.getItem('commonpage.workspace');
const workspace = [demo.get('workspace'), storedWorkspace].find(value => workspacePattern.test(value ?? ''))
  ?? crypto.randomUUID();
localStorage.setItem('commonpage.workspace', workspace);
if (demo.has('workspace') || pendingToken) history.replaceState(null, '', location.pathname + location.search);

let user = localStorage.getItem('commonpage.user');
if (![...profile.options].some(option => option.value === user)) user = 'alex';
let people = [];
let documents = [];
let active = null;
let switching = false;
let autosave;
let selection;
let shareBusy = false;
let personalSession = null;
const locationKey = identity => 'commonpage.document.' + (personalSession?.workspace ?? workspace) + '.' + identity;

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

async function request(endpoint, method = 'GET', data, identity = user) {
  const headers = { 'X-Commonpage-Fonts': '1' };
  if (!personalSession) Object.assign(headers, { 'X-Workspace': workspace, 'X-Demo-User': identity });
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/' + endpoint, {
    method,
    headers,
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(payload.error ?? 'Could not reach the workspace. Try again.'), { status: response.status });
  }
  return payload;
}

function setStatus(message, kind = '') {
  status.textContent = message;
  status.dataset.kind = kind;
}

function notice(message, options = {}) {
  $('notice-text').textContent = message;
  $('notice').hidden = !message;
  $('notice').dataset.error = String(Boolean(options.error));
  $('retry').hidden = !options.retry;
  $('reload').hidden = !options.reload;
}

function emptyState(heading, details, canCreate = false) {
  $('empty-title').textContent = heading;
  $('empty-description').textContent = details;
  $('empty-create').hidden = !canCreate;
}

function renderList() {
  for (const [role, id, fallback] of [
    ['owner', 'owned', 'No documents yet'],
    ['editor', 'shared', 'No shared documents yet']
  ]) {
    const section = $(id);
    const items = documents.filter(doc => doc.access === role);
    $(id + '-count').textContent = items.length;
    section.replaceChildren();
    if (!items.length) section.append(createElement('li', 'empty-list', fallback));
    for (const doc of items) {
      const item = createElement('li');
      const button = createElement('button', 'doc-item');
      button.type = 'button';
      button.dataset.id = doc.id;
      if (doc.id === active?.doc.id) button.setAttribute('aria-current', 'page');
      const icon = createElement('span', 'doc-icon');
      icon.setAttribute('aria-hidden', 'true');
      button.append(icon, createElement('span', '', doc.title));
      item.append(button);
      section.append(item);
    }
  }
}

function renderNode(node) {
  if (typeof node === 'string') return document.createTextNode(node);
  const [tag, ...children] = node;
  if (tag === 'font' && fontFamilies.has(children[0])) {
    const span = document.createElement('span');
    span.dataset.font = children[0];
    span.append(...children.slice(1).map(renderNode));
    return span;
  }
  if (!allowedTags.has(tag)) return document.createTextNode('');
  const element = document.createElement(tag);
  element.append(...children.map(renderNode));
  return element;
}

function serializeNode(node) {
  if (node.nodeType === Node.TEXT_NODE) return [node.data];
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const name = node.localName;
  const tag = aliases[name] ?? name;
  let children = [...node.childNodes].flatMap(serializeNode);
  if (tag === 'br') return [['br']];
  if (name === 'span') {
    if (/bold|[6-9]00/.test(node.style.fontWeight)) children = [['strong', ...children]];
    if (node.style.fontStyle === 'italic') children = [['em', ...children]];
    if (/underline/.test(node.style.textDecoration)) children = [['u', ...children]];
  }
  const font = fontIdForFamily(node.style.fontFamily || node.getAttribute('face')) ?? node.dataset.font;
  if (children.length && fontFamilies.has(font)) children = [['font', font, ...children]];
  return allowedTags.has(tag) ? [[tag, ...children]] : children;
}

function updateWords() {
  const plainText = editor.innerText.trim();
  const count = plainText ? plainText.split(/\s+/u).length : 0;
  $('words').textContent = count + (count === 1 ? ' word' : ' words');
}

function setActive(doc) {
  clearTimeout(autosave);
  selection = undefined;
  active = doc ? { doc, edits: 0, saved: 0, flight: null, conflict: false } : null;
  $('editor-view').hidden = !doc;
  $('empty').hidden = Boolean(doc);
  $('save').hidden = !doc;
  $('share').hidden = doc?.access !== 'owner';
  $('breadcrumb').textContent = doc?.title ?? 'Documents';
  if (doc) {
    localStorage.setItem(locationKey(user), doc.id);
    title.value = doc.title;
    pagination.reset(doc.content.map(renderNode));
    $('badge').textContent = doc.access === 'owner' ? 'Owned by you' : 'Shared with you';
    $('owner-meta').textContent = doc.access === 'owner' ? '' : 'Owner · ' + people.find(person => person.id === doc.owner)?.name;
    setStatus('Saved', 'saved');
    updateWords();
  } else {
    editor.replaceChildren();
    setStatus('');
    emptyState('Start with a document', 'Create a new document, import a file, or open a document shared with this profile.', true);
  }
  renderList();
  updateToolbar();
}

function showSaveFailure(error, session) {
  session.conflict = error.status === 409;
  setStatus(session.conflict ? 'Save conflict' : 'Save failed', 'error');
  notice(error.message, { error: true, reload: session.conflict, retry: !session.conflict });
}

async function persist(session) {
  const edits = session.edits;
  const value = title.value.trim();
  const content = pagination.contentNodes().flatMap(serializeNode);
  setStatus('Saving…');
  try {
    const { document: saved } = await request('documents/' + session.doc.id, 'PUT', {
      title: value, content, version: session.doc.version
    });
    session.doc = saved;
    session.saved = edits;
    documents = documents.map(doc => doc.id === saved.id ? saved : doc)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    $('breadcrumb').textContent = saved.title;
    renderList();
    setStatus(session.saved === session.edits ? 'Saved' : 'Unsaved changes', session.saved === session.edits ? 'saved' : '');
    notice('');
    return true;
  } catch (error) {
    showSaveFailure(error, session);
    return false;
  }
}

async function saveDocument() {
  clearTimeout(autosave);
  const session = active;
  if (!session) return true;
  if (session.conflict) return false;
  while (active === session && session.saved !== session.edits) {
    if (!session.flight) {
      session.flight = persist(session).finally(() => { session.flight = null; });
    }
    if (!await session.flight) return false;
  }
  return true;
}

function edited() {
  if (!active || switching) return;
  active.edits++;
  updateWords();
  if (active.conflict) return;
  setStatus('Unsaved changes');
  clearTimeout(autosave);
  if (title.value.trim()) autosave = setTimeout(saveDocument, 720);
}

async function transition(action, { preserveDraft = true } = {}) {
  if (switching) return;
  switching = true;
  profile.disabled = true;
  $('switch-workspace').disabled = true;
  $('account').disabled = true;
  $('editor-view').inert = true;
  $('create').disabled = true;
  $('import').disabled = true;
  try {
    if (preserveDraft && !await saveDocument() && !confirm('Your changes could not be saved. Leave this document and discard the local draft?')) return;
    notice('');
    await action();
  } catch (error) {
    if (!active) emptyState('Could not open the workspace', 'Refresh the page to reconnect.');
    notice(error.message, { error: true });
  } finally {
    switching = false;
    profile.value = user;
    profile.disabled = false;
    $('switch-workspace').disabled = false;
    $('account').disabled = false;
    $('editor-view').inert = false;
    $('create').disabled = false;
    $('import').disabled = false;
  }
}

async function openWorkspace(identity, preferred, requestedLink = false) {
  const list = await request('documents', 'GET', undefined, identity);
  const next = [preferred, localStorage.getItem(locationKey(identity)), list.documents[0]?.id]
    .find(id => list.documents.some(doc => doc.id === id));
  const record = next ? (await request('documents/' + next, 'GET', undefined, identity)).document : null;
  user = identity;
  if (!personalSession) localStorage.setItem('commonpage.user', user);
  localStorage.setItem('commonpage.mode', personalSession ? 'email' : 'demo');
  people = list.people;
  documents = list.documents;
  profile.value = user;
  updateIdentity();
  setActive(record);
  if (requestedLink && preferred !== next) {
    notice('This profile cannot open the linked document. Choose the invited profile in the sidebar.');
  }
}

function toggleSidebar(open) {
  $('sidebar').classList.toggle('open', open);
  $('sidebar-toggle').setAttribute('aria-expanded', String(open));
  $('sidebar-toggle').setAttribute('aria-label', open ? 'Close documents' : 'Open documents');
}

function createDocument() {
  return transition(async () => {
    const { document: doc } = await request('documents', 'POST', {});
    documents.unshift(doc);
    setActive(doc);
    toggleSidebar(false);
  }).then(() => {
    if (active?.doc.title === 'Untitled document' && !switching) title.select();
  });
}

function rememberSelection() {
  const current = window.getSelection();
  if (current.rangeCount && editor.contains(current.getRangeAt(0).commonAncestorContainer)) {
    selection = current.getRangeAt(0).cloneRange();
  }
}

function updateToolbar() {
  const current = window.getSelection();
  const inside = current.rangeCount && editor.contains(current.getRangeAt(0).commonAncestorContainer);
  for (const button of document.querySelectorAll('[data-toggle]')) {
    button.setAttribute('aria-pressed', String(Boolean(inside && document.queryCommandState(button.dataset.command))));
  }
  const block = inside ? String(document.queryCommandValue('formatBlock')).toLowerCase() : '';
  $('block-style').value = ['h2', 'h3'].includes(block) ? block : 'p';
  if (document.activeElement !== fontPicker) {
    fontPicker.value = inside ? (fontIdForFamily(document.queryCommandValue('fontName')) ?? 'default') : '';
  }
}

function command(name, value) {
  if (!active || switching) return;
  const container = selection?.startContainer;
  const target = (container?.nodeType === Node.ELEMENT_NODE ? container : container?.parentElement)?.closest('.editor');
  (target && editor.contains(target) ? target : pagination.focusPage())?.focus();
  if (selection && editor.contains(selection.commonAncestorContainer)) {
    const current = window.getSelection();
    current.removeAllRanges();
    current.addRange(selection);
  }
  document.execCommand(name, false, value);
  if (name !== 'fontName' || !window.getSelection().isCollapsed) pagination.reflow();
  rememberSelection();
  updateToolbar();
  if (name === 'formatBlock' || name.startsWith('insert') || name === 'undo' || name === 'redo' || !window.getSelection().isCollapsed) edited();
}

function renderMembers(members) {
  const owner = people.find(person => person.id === user);
  $('share-owner').replaceChildren(
    createElement('span', 'avatar', owner.initials),
    createElement('strong', '', owner.name),
    createElement('span', 'person-role', 'Owner')
  );
  $('members').replaceChildren();
  $('member-select').replaceChildren();
  for (const person of people.filter(person => person.id !== user)) {
    if (members.includes(person.id)) {
      const row = createElement('li', 'person-row');
      const revoke = createElement('button', 'outline compact', 'Remove');
      revoke.type = 'button';
      revoke.dataset.member = person.id;
      revoke.setAttribute('aria-label', 'Remove access for ' + person.name);
      row.append(createElement('span', 'avatar', person.initials), createElement('span', '', person.name),
        createElement('span', 'person-role', 'Editor'), revoke);
      $('members').append(row);
    } else {
      const option = createElement('option', '', person.name);
      option.value = person.id;
      $('member-select').append(option);
    }
  }
  $('share-form').hidden = !$('member-select').options.length;
}

function shareFeedback(message, error = false) {
  $('share-feedback').textContent = message;
  $('share-feedback').dataset.error = String(error);
}

async function shareAction(method, data) {
  if (shareBusy || active?.doc.access !== 'owner') return false;
  shareBusy = true;
  const dialog = $('share-dialog');
  const buttons = [...dialog.querySelectorAll('button:not(#close-share)')];
  buttons.forEach(button => { button.disabled = true; });
  try {
    const { members, invitation } = await request('documents/' + active.doc.id + '/shares', method, data);
    if (personalSession) {
      renderPersonalMembers(members);
      presentInvite(invitation);
      if (data) shareFeedback(method === 'PUT' ? 'Invite ready to send.' : 'Access removed.');
    } else {
      renderMembers(members);
      if (data) shareFeedback(method === 'PUT' ? 'Editor access granted.' : 'Access removed.');
    }
    return true;
  } catch (error) {
    shareFeedback(error.message, true);
    return false;
  } finally {
    shareBusy = false;
    buttons.forEach(button => { button.disabled = false; });
  }
}

$('documents').addEventListener('click', event => {
  const button = event.target.closest('[data-id]');
  if (!button) return;
  if (button.dataset.id === active?.doc.id) {
    toggleSidebar(false);
    return;
  }
  transition(async () => {
    const { document: doc } = await request('documents/' + button.dataset.id);
    setActive(doc);
    toggleSidebar(false);
  });
});
profile.addEventListener('change', () => {
  const selected = profile.value;
  transition(() => openWorkspace(selected, active?.doc.id));
});
$('sidebar-toggle').addEventListener('click', () => toggleSidebar(!$('sidebar').classList.contains('open')));
$('create').addEventListener('click', createDocument);
$('empty-create').addEventListener('click', createDocument);
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  transition(async () => {
    if (!/\.(txt|md)$/i.test(file.name)) throw new Error('Choose a .txt or .md file.');
    if (file.size > 65_536) throw new Error('Files must be 64 KB or smaller.');
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      throw new Error('Save the file as UTF-8 and try again.');
    }
    const { document: doc } = await request('import', 'POST', { filename: file.name, text });
    documents.unshift(doc);
    setActive(doc);
    toggleSidebar(false);
    notice('Imported ' + file.name + ' as a new document.');
  });
});
title.addEventListener('input', edited);
title.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    saveDocument();
    pagination.focusPage()?.focus();
  }
});
function editedPage() {
  pagination.reflow();
  rememberSelection();
  edited();
}

editor.addEventListener('input', event => {
  if (!event.isComposing) editedPage();
});
editor.addEventListener('compositionend', editedPage);
editor.addEventListener('keydown', event => {
  if (pagination.edge(event)) editedPage();
});
let pageWidth;
new ResizeObserver(entries => {
  const width = entries[0].contentRect.width;
  if (width && width !== pageWidth) {
    pageWidth = width;
    if (active) pagination.reflow();
  }
}).observe(editor);
editor.addEventListener('paste', event => {
  event.preventDefault();
  document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
});
editor.addEventListener('drop', event => event.preventDefault());
document.addEventListener('selectionchange', () => {
  rememberSelection();
  if (document.activeElement !== $('block-style')) updateToolbar();
});
for (const button of document.querySelectorAll('[data-command]')) {
  button.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('click', () => command(button.dataset.command));
}
$('block-style').addEventListener('change', event => command('formatBlock', event.target.value));
fontPicker.addEventListener('change', () => {
  const family = fontFamilies.get(fontPicker.value);
  if (family) command('fontName', family);
});
document.fonts.addEventListener('loadingdone', () => {
  if (active) pagination.reflow();
});
$('save').addEventListener('click', saveDocument);
$('retry').addEventListener('click', saveDocument);
$('reload').addEventListener('click', () => {
  if (confirm('Reload the saved copy and discard this local draft?')) {
    transition(async () => {
      const { document: doc } = await request('documents/' + active.doc.id);
      setActive(doc);
    }, { preserveDraft: false });
  }
});
$('close-notice').addEventListener('click', () => notice(''));
document.addEventListener('keydown', event => {
  if (active && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    saveDocument();
  }
});
window.addEventListener('beforeunload', event => {
  if (active && active.edits !== active.saved) {
    event.preventDefault();
    event.returnValue = true;
  }
});
$('share').addEventListener('click', async () => {
  if (switching || !await saveDocument() || active?.doc.access !== 'owner') return;
  $('share-title').textContent = active.doc.title;
  $('members').replaceChildren();
  $('share-owner').replaceChildren();
  $('share-form').hidden = true;
  $('invite-form').hidden = true;
  $('invite-form').reset();
  $('demo-link-row').hidden = Boolean(personalSession);
  presentInvite(null);
  shareFeedback('Loading access…');
  $('share-dialog').showModal();
  await shareAction('GET');
  if ($('share-feedback').textContent === 'Loading access…') shareFeedback('');
});
$('close-share').addEventListener('click', () => $('share-dialog').close());
$('share-form').addEventListener('submit', event => {
  event.preventDefault();
  shareAction('PUT', { member: $('member-select').value });
});
$('members').addEventListener('click', event => {
  const button = event.target.closest('[data-member]');
  if (button) shareAction('DELETE', { member: button.dataset.member });
});
$('copy-link').addEventListener('click', async () => {
  const url = new URL(location.pathname, location.origin);
  url.hash = new URLSearchParams({ workspace, doc: active.doc.id }).toString();
  try {
    await navigator.clipboard.writeText(url.href);
    shareFeedback('Review link copied.');
  } catch {
    window.prompt('Copy this review link', url.href);
  }
});

function updateIdentity() {
  const member = personalSession?.member;
  $('demo-identity').hidden = Boolean(member);
  $('private-identity').hidden = !member;
  $('account').hidden = !member;
  $('switch-workspace').textContent = member ? 'Back to demo' : 'Email workspace';
  $('identity-person').textContent = member?.name ?? '';
  $('identity-mail').textContent = member?.email ?? '';
  $('identity-mail').title = member?.email ?? '';
  $('avatar').textContent = member ? initials(member.name) : people.find(person => person.id === user)?.initials ?? 'AM';
}

function initials(name) {
  return name.trim().split(/\s+/u).slice(0, 2).map(part => part[0]).join('').toUpperCase();
}

function noticeText(id, message, error = false) {
  $(id).textContent = message;
  $(id).dataset.error = String(error);
}

async function changeWorkspace(session, preferred) {
  const previous = personalSession;
  personalSession = session;
  try {
    const identity = session ? session.member.id : (localStorage.getItem('commonpage.user') || 'alex');
    await openWorkspace(identity, preferred);
  } catch (error) {
    personalSession = previous;
    throw error;
  }
}

function browserLink(key, token) {
  const link = new URL('/', location.origin);
  link.hash = new URLSearchParams({ [key]: token }).toString();
  return link.href;
}

async function copyField(id, report, success) {
  const field = $(id);
  try {
    await navigator.clipboard.writeText(field.value);
    report(success);
  } catch {
    field.focus();
    field.select();
    report('Link selected. Press Ctrl+C or Command+C to copy.');
  }
}

function presentInvite(invitation) {
  $('invite-output').hidden = !invitation;
  $('invite-link').value = invitation ? browserLink('invite', invitation.token) : '';
  $('open-email').removeAttribute('href');
  if (!invitation) return;
  $('invite-link-label').textContent = 'Invitation for ' + invitation.email;
  const subject = 'Commonpage invitation';
  const body = 'I invited you to edit a document in Commonpage. Open this link within seven days to accept:\n\n' + $('invite-link').value;
  const address = encodeURIComponent(invitation.email).replace('%40', '@');
  $('open-email').href = 'mailto:' + address + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}

function contactEntry(person, role, canRemove = false) {
  const row = createElement(canRemove ? 'li' : 'div', 'person-row');
  const labels = createElement('div', 'person-detail');
  labels.append(createElement('strong', '', person.name), createElement('span', '', person.email));
  row.append(createElement('span', 'avatar', initials(person.name)), labels, createElement('span', 'person-role', role));
  if (canRemove) {
    const remove = createElement('button', 'outline compact', 'Remove');
    remove.type = 'button';
    remove.dataset.member = person.id;
    remove.setAttribute('aria-label', 'Remove access for ' + person.email);
    row.append(remove);
  }
  return row;
}

function renderPersonalMembers(members) {
  $('share-owner').replaceChildren(...contactEntry(personalSession.member, 'Owner').children);
  const roles = { editor: 'Editor', pending: 'Pending', expired: 'Expired' };
  $('members').replaceChildren(...members.map(person => contactEntry(person, roles[person.access], true)));
  $('invite-form').hidden = false;
}

function showAccount() {
  $('account-email').textContent = personalSession.member.email;
  $('key-output').hidden = true;
  $('key-link').value = '';
  noticeText('account-feedback', '');
  $('account-dialog').showModal();
}

async function showLinkGate(kind, token) {
  const isInvite = kind === 'invite';
  const dialog = $('link-dialog');
  const opener = $('open-link');
  $('link-heading').textContent = isInvite ? 'Open a shared document' : 'Sign in to Commonpage';
  $('link-description').textContent = isInvite ? 'Checking your invitation…' : 'Use your private link to open this workspace.';
  noticeText('link-feedback', '');
  opener.hidden = true;
  dialog.showModal();
  try {
    if (isInvite) {
      const { invite } = await request('personal/invite', 'POST', { token });
      $('link-description').textContent = invite.inviter + ' invited ' + invite.email + ' to edit “' + invite.title + '”.';
    }
    opener.textContent = isInvite ? 'Accept invitation' : 'Open workspace';
    opener.hidden = false;
    opener.onclick = () => transition(async () => {
      opener.disabled = true;
      try {
        const result = await request(isInvite ? 'personal/accept' : 'personal/sign-in', 'POST', { token });
        await changeWorkspace(result.session, result.documentId);
        dialog.close();
        if (isInvite) notice('Invitation accepted. You can edit this document.');
      } catch (error) {
        noticeText('link-feedback', error.message, true);
      } finally {
        opener.disabled = false;
      }
    });
  } catch (error) {
    $('link-description').textContent = '';
    noticeText('link-feedback', error.message, true);
  }
}

$('switch-workspace').addEventListener('click', () => transition(async () => {
  if (personalSession) {
    await changeWorkspace(null);
    return;
  }
  const { session } = await request('personal/session');
  if (session) {
    await changeWorkspace(session);
  } else {
    noticeText('workspace-feedback', '');
    $('workspace-dialog').showModal();
  }
}));

$('workspace-form').addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const details = Object.fromEntries(new FormData(form));
  transition(async () => {
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const { session } = await request('personal/workspaces', 'POST', details);
      await changeWorkspace(session);
      $('workspace-dialog').close();
      form.reset();
      notice('Workspace created. Open Account to save a private sign-in link.');
    } catch (error) {
      noticeText('workspace-feedback', error.message, true);
    } finally {
      button.disabled = false;
    }
  });
});

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => $(button.dataset.close).close());
}

$('account').addEventListener('click', showAccount);
$('generate-key').addEventListener('click', async () => {
  $('generate-key').disabled = true;
  try {
    const { token } = await request('personal/key', 'PUT', {});
    $('key-link').value = browserLink('signIn', token);
    $('key-output').hidden = false;
    noticeText('account-feedback', 'Your private sign-in link is ready.');
  } catch (error) {
    noticeText('account-feedback', error.message, true);
  } finally {
    $('generate-key').disabled = false;
  }
});
$('copy-key').addEventListener('click', () => copyField('key-link', message => noticeText('account-feedback', message), 'Sign-in link copied.'));
$('sign-out').addEventListener('click', () => {
  if (!confirm('Sign out of this workspace? A saved sign-in link lets you return later.')) return;
  transition(async () => {
    await request('personal/session', 'DELETE', {});
    $('account-dialog').close();
    await changeWorkspace(null);
  });
});

$('invite-form').addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  shareAction('PUT', Object.fromEntries(new FormData(form))).then(ok => {
    if (ok) form.reset();
  });
});
$('copy-invite').addEventListener('click', () => copyField('invite-link', shareFeedback, 'Invite link copied.'));

transition(async () => {
  if (localStorage.getItem('commonpage.mode') === 'email' && !pendingToken) {
    const { session } = await request('personal/session');
    if (session) {
      await changeWorkspace(session);
      return;
    }
  }
  await openWorkspace(user, demo.get('doc'), demo.has('doc'));
}).then(() => {
  if (pendingToken) showLinkGate(linkKind, pendingToken);
});
