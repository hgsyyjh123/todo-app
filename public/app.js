// 화면은 Supabase를 직접 부르지 않고 백엔드 API(/api/...)에만 요청한다.
// 로그인 토큰은 백엔드가 httpOnly 쿠키로 관리하므로 이 코드에서는 다루지 않는다.
// PRD 문서를 항목으로 바꾸는 규칙은 백엔드(prd-parser.js)에만 있다. 화면은 결과만 보여 준다.
const $ = (id) => document.getElementById(id);
const authView = $('auth-view');
const todoView = $('todo-view');
const account = $('account');
const who = $('who');
const authForm = $('auth-form');
const emailInput = $('email');
const passwordInput = $('password');
const authMsg = $('auth-msg');
const list = $('list');
const empty = $('empty');
const errorBox = $('error');
const infoBox = $('info');
const form = $('add-form');
const titleInput = $('title');
const dueInput = $('due');
const folderList = $('folder-list');
const folderTitle = $('folder-title');
const folderActions = $('folder-actions');
const exportLink = $('export-link');
const uploadBtn = $('upload-btn');
const uploadFile = $('upload-file');
const preview = $('preview');
const viewButtons = document.querySelectorAll('.filters button[data-view]');

const KIND_LABEL = { review: '검토', pending: '미결' };

let view = 'all'; // all | review | pending | today
let folder = 'all'; // all | none | 문서 번호
let docs = []; // [{ id, title, counts }]
let openNote = null; // 주석 칸이 열린 항목 번호
let docTab = 'items'; // 문서 폴더에서: items(항목) | source(원본 문서)
const docTabs = $('doc-tabs');
const sourceView = $('source-view');
const itemsView = $('items-view');

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}

async function api(method, url, body, extraHeaders) {
  const isFile = body instanceof Blob; // zip 은 바이트 그대로 보낸다
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': isFile ? 'application/zip' : 'application/json', ...extraHeaders } : undefined,
    body: body ? (isFile ? body : JSON.stringify(body)) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => ({}));
  if (!res.ok) {
    const isAuthCall = url.startsWith('/api/auth/');
    if (res.status === 401 && !isAuthCall) showLogin(data.error);
    const err = new Error(data.error || `요청이 실패했습니다 (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// ── 로그인 ─────────────────────────────────────────────────────
function showLogin(msg) {
  todoView.hidden = true;
  account.hidden = true;
  authView.hidden = false;
  setAuthMsg(msg || '', false);
  list.replaceChildren();
  folderList.replaceChildren();
  closePreview();
  folder = 'all';
}

function showTodos(email) {
  authView.hidden = true;
  todoView.hidden = false;
  account.hidden = false;
  who.textContent = email;
  passwordInput.value = '';
  load();
}

function setAuthMsg(msg, isInfo) {
  authMsg.textContent = msg;
  authMsg.classList.toggle('info', !!isInfo);
}

async function submitAuth(kind) {
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  if (!email || !password) return setAuthMsg('이메일과 비밀번호를 입력해 주세요.');
  if (kind === 'signup' && password.length < 8) return setAuthMsg('비밀번호는 8자 이상으로 해 주세요.');
  try {
    const data = await api('POST', `/api/auth/${kind}`, { email, password });
    if (data.email) showTodos(data.email);
    else setAuthMsg(data.message, true);
  } catch (e) {
    setAuthMsg(e.message);
  }
}

authForm.addEventListener('submit', (e) => {
  e.preventDefault();
  submitAuth('login');
});
$('signup-btn').addEventListener('click', () => submitAuth('signup'));
$('logout').addEventListener('click', async () => {
  try { await api('POST', '/api/auth/logout'); } catch { /* 무시 */ }
  showLogin('로그아웃했습니다.');
});

function showError(msg) { errorBox.textContent = msg || ''; }
function showInfo(msg) { infoBox.textContent = msg || ''; }

// ── 폴더 ───────────────────────────────────────────────────────
function countText(c) {
  return `${c.done}/${c.total}`;
}

function renderFolders(data) {
  const item = (value, label, c, sub) => {
    const pressed = String(folder === value);
    const b = el('button', { type: 'button', 'aria-pressed': pressed, onclick: () => selectFolder(value) },
      el('span', { class: 'name' }, label),
      el('span', { class: 'count' }, countText(c)),
      c.pendingOpen ? el('span', { class: 'pending-badge', title: '남은 미결' }, `미결 ${c.pendingOpen}`) : null);
    b.setAttribute('aria-label', `${label}, ${c.total}개 중 ${c.done}개 끝${c.pendingOpen ? `, 미결 ${c.pendingOpen}개 남음` : ''}`);
    if (sub) b.classList.add('doc');
    return b;
  };
  const nodes = [item('all', '모든 할 일', data.all), item('none', '내 할 일', data.none)];
  if (data.docs.length) nodes.push(el('p', { class: 'folder-label' }, '문서 폴더'));
  for (const d of data.docs) nodes.push(item(d.id, d.title, d.counts, true));
  folderList.replaceChildren(...nodes);
}

function selectFolder(value) {
  folder = value;
  docTab = 'items';
  openNote = null;
  showInfo('');
  load();
}

function currentDoc() {
  return typeof folder === 'number' ? docs.find((d) => d.id === folder) : null;
}

function renderFolderHead() {
  const doc = currentDoc();
  if (typeof folder === 'number' && !doc) folder = 'all'; // 지워진 폴더
  folderTitle.textContent = doc ? doc.title : folder === 'none' ? '내 할 일' : '모든 할 일';
  folderActions.hidden = !doc;
  if (doc) exportLink.href = `/api/docs/${doc.id}/export`;
  titleInput.placeholder = doc ? `「${doc.title}」에 검토할 것 더하기` : '할 일을 입력하세요';
  if (!doc) docTab = 'items';
  docTabs.hidden = !doc;
  docTabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === docTab)));
  itemsView.hidden = docTab !== 'items';
  sourceView.hidden = docTab !== 'source';
}

docTabs.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
  docTab = b.dataset.tab;
  renderFolderHead();
  if (docTab === 'source') loadSource();
}));

// 원본 문서 보기: 올린 md 를 표 · 그림 그대로 그린다 (md-view.js)
async function loadSource() {
  const doc = currentDoc();
  if (!doc) return;
  sourceView.replaceChildren(el('p', { class: 'muted' }, '불러오는 중…'));
  try {
    const r = await api('GET', `/api/docs/${doc.id}/source`);
    if (folder !== doc.id || docTab !== 'source') return;
    sourceView.replaceChildren(r.md
      ? window.renderMarkdown(r.md, { docId: doc.id })
      : el('p', { class: 'empty' }, '이 폴더에는 원본 문서가 없습니다. 원본 보기 기능 전에 넣은 폴더라면, 같은 문서를 다시 올리면 원본이 생깁니다. (앱의 체크·주석은 그대로)'));
  } catch (e) {
    sourceView.replaceChildren();
    showError(e.message);
  }
}

$('delete-doc').addEventListener('click', async () => {
  const doc = currentDoc();
  if (!doc) return;
  if (!confirm(`「${doc.title}」 폴더와 안의 항목 ${doc.counts.total}개를 지울까요? 되돌릴 수 없습니다.`)) return;
  try {
    await api('DELETE', `/api/docs/${doc.id}`);
    showInfo(`「${doc.title}」 폴더를 지웠습니다.`);
    folder = 'all';
    load();
  } catch (e) {
    showError(e.message);
  }
});

// ── 목록 ───────────────────────────────────────────────────────
function dueLabel(due, today) {
  if (!due) return null;
  const [, m, d] = due.split('-');
  const text = `${Number(m)}월 ${Number(d)}일`;
  if (due === today) return { text: `오늘 마감 · ${text}`, cls: 'today' };
  if (due < today) return { text: `기한 지남 · ${text}`, cls: 'overdue' };
  return { text: `마감 ${text}`, cls: '' };
}

function noteEditor(t) {
  const area = el('textarea', { rows: '3', maxlength: '1000', 'aria-label': `${t.title} 주석` });
  area.value = t.note || '';
  const save = async () => {
    try {
      await api('PATCH', `/api/todos/${t.id}`, { note: area.value });
      openNote = null;
      showError('');
      load();
    } catch (e) {
      showError(e.message);
    }
  };
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
    if (e.key === 'Escape') { openNote = null; load(); }
  });
  setTimeout(() => area.focus(), 0);
  return el('div', { class: 'note-edit' }, area,
    el('div', { class: 'note-buttons' },
      el('button', { type: 'button', class: 'primary', onclick: save }, '주석 저장'),
      el('button', { type: 'button', onclick: () => { openNote = null; load(); } }, '취소')));
}

// 주석 보여 주기. 「고를 수 있는 것: 가 … · 나 … · 다 …」 처럼 「 · 」로 이어진 선택지는 한 줄에 하나씩.
// 저장된 글은 바꾸지 않고 화면에서만 나눈다.
function renderNote(note) {
  const box = el('div', { class: 'note' });
  for (const line of note.split('\n')) {
    const m = line.match(/^([^:：]{1,20})[:：]\s*(.+)$/);
    const label = m ? m[1].trim() : null;
    const rest = m ? m[2] : line;
    const options = rest.split(/\s+·\s+/).map((o) => o.trim()).filter(Boolean);
    if (options.length >= 2) {
      box.append(el('div', { class: 'note-line' }, label ? `${label}:` : null),
        el('ul', { class: 'note-options' }, ...options.map((o) => el('li', {}, o))));
    } else {
      box.append(el('div', { class: 'note-line' }, line));
    }
  }
  return box;
}

function render(items, today) {
  const docName = new Map(docs.map((d) => [d.id, d.title]));
  list.replaceChildren(...items.map((t) => {
    const check = el('input', { type: 'checkbox', 'aria-label': `${t.title} ${t.kind === 'pending' ? '결정됨' : '완료'}` });
    check.checked = !!t.is_done;
    check.addEventListener('change', () => toggle(t.id, check.checked));

    const meta = el('div', { class: 'meta' },
      KIND_LABEL[t.kind] ? el('span', { class: `kind ${t.kind}` }, KIND_LABEL[t.kind]) : null,
      t.code ? el('span', { class: 'code' }, t.code) : null,
      folder === 'all' && t.doc_id ? el('span', { class: 'doc-name' }, docName.get(t.doc_id) || '') : null);

    const due = dueLabel(t.due_date, today);
    const body = el('div', { class: 'body' },
      meta.childNodes.length ? meta : null,
      el('div', { class: 'title' }, t.title),
      due ? el('div', { class: `due ${due.cls}`.trim() }, due.text) : null,
      openNote === t.id ? noteEditor(t) : t.note ? renderNote(t.note) : null);

    const actions = el('div', { class: 'actions' },
      el('button', {
        type: 'button', class: 'note-btn', 'aria-label': `${t.title} 주석 ${t.note ? '고치기' : '달기'}`,
        onclick: () => { openNote = openNote === t.id ? null : t.id; load(); },
      }, t.note ? '주석 고치기' : '주석'),
      el('button', { type: 'button', class: 'delete', 'aria-label': `${t.title} 삭제`, onclick: () => remove(t.id) }, '삭제'));

    const li = el('li', { class: [t.is_done ? 'done' : '', t.kind].join(' ').trim() }, check, body, actions);
    return li;
  }));
  empty.hidden = items.length > 0;
  empty.textContent = view === 'pending' ? '미결 항목이 없습니다.'
    : view === 'review' ? '검토할 항목이 없습니다.'
      : view === 'today' ? '오늘 마감인 할 일이 없습니다.'
        : '할 일이 없습니다. 위에서 추가하거나 PRD 문서를 올려 보세요.';
}

async function load() {
  const params = new URLSearchParams();
  if (folder !== 'all') params.set('doc', String(folder));
  if (view === 'review' || view === 'pending') params.set('kind', view);
  if (view === 'today') params.set('today', '1');
  try {
    const [d, { today, items }] = await Promise.all([
      api('GET', '/api/docs'),
      api('GET', `/api/todos${params.size ? `?${params}` : ''}`),
    ]);
    docs = d.docs;
    renderFolders(d);
    renderFolderHead();
    render(items, today);
  } catch (e) {
    showError(e.message);
  }
}

async function toggle(id, done) {
  try {
    await api('PATCH', `/api/todos/${id}`, { is_done: done });
    showError('');
  } catch (e) {
    showError(e.message);
  }
  load();
}

async function remove(id) {
  try {
    await api('DELETE', `/api/todos/${id}`);
    showError('');
  } catch (e) {
    showError(e.message);
  }
  load();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = titleInput.value.trim();
  if (!title) return showError('할 일을 입력해 주세요.');
  const doc = currentDoc();
  try {
    await api('POST', '/api/todos', { title, due_date: dueInput.value || null, doc_id: doc ? doc.id : null });
    titleInput.value = '';
    dueInput.value = '';
    showError('');
    titleInput.focus();
    load();
  } catch (err) {
    showError(err.message);
  }
});

titleInput.addEventListener('input', () => showError(''));

viewButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    view = btn.dataset.view;
    viewButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    load();
  });
});

// ── PRD 문서 올리기: 고르기 → 미리보기(규칙대로 뽑은 결과) → 넣기 ──────────
let upload = null; // md: { file_name, text } · zip: { file_name, zip: File }

function sendUpload(url) {
  return upload.zip
    ? api('POST', url, upload.zip, { 'X-File-Name': encodeURIComponent(upload.file_name) })
    : api('POST', url, { file_name: upload.file_name, text: upload.text });
}

function closePreview() {
  preview.hidden = true;
  preview.replaceChildren();
  upload = null;
  uploadFile.value = '';
}

uploadBtn.addEventListener('click', () => uploadFile.click());

uploadFile.addEventListener('change', async () => {
  const file = uploadFile.files[0];
  if (!file) return;
  showError('');
  showInfo('');
  const isZip = /\.zip$/i.test(file.name);
  if (file.size > (isZip ? 30 * 1024 * 1024 : 300 * 1024)) {
    closePreview();
    return showError(isZip ? 'zip 은 30MB까지 올릴 수 있습니다.' : '문서가 너무 큽니다. 300KB 아래로 나눠 올려 주세요.');
  }
  upload = isZip ? { file_name: file.name, zip: file } : { file_name: file.name, text: await file.text() };
  try {
    showPreview(await sendUpload('/api/prd/preview'));
  } catch (e) {
    closePreview();
    showError(e.message);
  }
});

function showPreview(r) {
  const c = r.counts;
  const stat = (label, n, cls) => el('div', { class: `stat ${cls || ''}`.trim() }, el('b', {}, String(n)), label);
  const sample = r.items.slice(0, 8).map((i) => el('li', {},
    el('span', { class: `kind ${i.kind}` }, KIND_LABEL[i.kind]),
    i.is_done ? el('span', { class: 'code' }, '끝') : null,
    ` ${i.code ? `${i.code} ` : ''}${i.title}`,
    i.note ? el('span', { class: 'has-note' }, ' · 주석') : null));
  const mergeText = r.exists
    ? `같은 이름의 폴더가 있어 합칩니다: 새 항목 ${r.merge.new}개를 더하고, 이미 있는 ${r.merge.existing}개는 앱의 체크·주석을 지키며 비어 있는 것만 채웁니다.`
    : `새 폴더 「${r.title}」를 만듭니다.`;

  preview.replaceChildren(...[
    el('h3', {}, `분석 결과 — ${r.title}`),
    el('p', { class: 'muted' }, `파일: ${upload.file_name}`),
    el('div', { class: 'stats' },
      stat('검토', c.review), stat('미결', c.pending, 'pending'), stat('이미 끝', c.done), stat('주석', c.notes)),
    sample.length ? el('ul', { class: 'sample' }, ...sample,
      r.items.length > sample.length ? el('li', { class: 'muted' }, `… 외 ${r.items.length - sample.length}개`) : null) : null,
    r.skipped.length ? el('div', { class: 'skipped' },
      el('b', {}, `건너뛴 줄 ${r.skipped.length}개`),
      el('ul', {}, ...r.skipped.slice(0, 10).map((s) => el('li', {}, `${s.line}째 줄: ${s.reason}`)))) : null,
    bundleInfo(r.bundle),
    el('p', {}, mergeText),
    el('div', { class: 'preview-buttons' },
      el('button', { type: 'button', class: 'primary', onclick: confirmImport }, `${r.items.length}개 넣기`),
      el('button', { type: 'button', onclick: closePreview }, '취소')),
  ].filter(Boolean));
  preview.hidden = false;
  preview.scrollIntoView({ block: 'nearest' });
}

// zip 으로 올렸을 때: 그림 몇 장, 문서가 부르는데 없는 그림, 받지 않은 파일
function bundleInfo(b) {
  if (!b || (!b.images && !b.missing.length && !b.skipped.length)) return null;
  return el('div', { class: 'bundle' },
    el('p', {}, `그림 ${b.images}장을 함께 넣습니다.${b.unused ? ` (문서가 부르지 않는 그림 ${b.unused}장 포함)` : ''}`),
    b.missing.length ? el('div', { class: 'skipped' },
      el('b', {}, `문서가 부르는데 없는 그림 ${b.missing.length}개`),
      el('ul', {}, ...b.missing.slice(0, 10).map((m) => el('li', {}, m)))) : null,
    b.skipped.length ? el('div', { class: 'skipped' },
      el('b', {}, `받지 않은 파일 ${b.skipped.length}개`),
      el('ul', {}, ...b.skipped.slice(0, 10).map((s) => el('li', {}, `${s.name}: ${s.reason}`)))) : null);
}

async function confirmImport() {
  if (!upload) return;
  try {
    const r = await sendUpload('/api/prd/import');
    closePreview();
    const parts = [`새 항목 ${r.added}개`];
    if (r.updated) parts.push(`체크·주석 채움 ${r.updated}개`);
    if (!r.created) parts.push(`그대로 ${r.kept}개`);
    if (r.notInFile) parts.push(`파일에 없는 앱 항목 ${r.notInFile}개(지우지 않음)`);
    if (r.imagesSaved) parts.push(`그림 ${r.imagesSaved}장`);
    if (r.imageErrors?.length) parts.push(`저장 못 한 그림 ${r.imageErrors.length}장`);
    showInfo(`「${r.title}」 ${r.created ? '폴더를 만들었습니다' : '폴더에 합쳤습니다'}: ${parts.join(' · ')}`);
    folder = r.doc_id;
    view = 'all';
    viewButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === 'all')));
    load();
  } catch (e) {
    showError(e.message);
  }
}

// 처음 열 때: 이미 로그인돼 있으면 목록, 아니면 로그인 화면
(async () => {
  try {
    const me = await api('GET', '/api/auth/me');
    showTodos(me.email);
  } catch (e) {
    showLogin(e.status === 401 ? '' : e.message);
  }
})();
