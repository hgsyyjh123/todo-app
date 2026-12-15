// 화면은 Supabase를 직접 부르지 않고 백엔드 API(/api/...)에만 요청한다.
// 로그인 토큰은 백엔드가 httpOnly 쿠키로 관리하므로 이 코드에서는 다루지 않는다.
const authView = document.getElementById('auth-view');
const todoView = document.getElementById('todo-view');
const account = document.getElementById('account');
const who = document.getElementById('who');
const authForm = document.getElementById('auth-form');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const authMsg = document.getElementById('auth-msg');
const list = document.getElementById('list');
const tagFilters = document.getElementById('tag-filters');
const importButton = document.getElementById('import-prd');
const importMsg = document.getElementById('import-msg');
let tagView = null; // null 이면 모든 태그
const empty = document.getElementById('empty');
const errorBox = document.getElementById('error');
const form = document.getElementById('add-form');
const titleInput = document.getElementById('title');
const dueInput = document.getElementById('due');
const viewButtons = document.querySelectorAll('.filters button[data-view]');

let view = 'all';

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => ({}));
  if (!res.ok) {
    const isAuthCall = url.startsWith('/api/auth/');
    if (res.status === 401 && !isAuthCall) showLogin(data.error);
    const err = new Error(data.error || `요청이 실패했습니다 (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function showLogin(msg) {
  todoView.hidden = true;
  account.hidden = true;
  authView.hidden = false;
  setAuthMsg(msg || '', false);
  list.replaceChildren();
  tagFilters.replaceChildren();
  importMsg.textContent = '';
  tagView = null;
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
document.getElementById('signup-btn').addEventListener('click', () => submitAuth('signup'));
document.getElementById('logout').addEventListener('click', async () => {
  try { await api('POST', '/api/auth/logout'); } catch { /* 무시 */ }
  showLogin('로그아웃했습니다.');
});

function showError(msg) {
  errorBox.textContent = msg || '';
}

function dueLabel(due, today) {
  if (!due) return null;
  const [, m, d] = due.split('-');
  const text = `${Number(m)}월 ${Number(d)}일`;
  if (due === today) return { text: `오늘 마감 · ${text}`, cls: 'today' };
  if (due < today) return { text: `기한 지남 · ${text}`, cls: 'overdue' };
  return { text: `마감 ${text}`, cls: '' };
}

function render(items, today) {
  list.replaceChildren();
  for (const t of items) {
    const li = document.createElement('li');
    if (t.is_done) li.classList.add('done');

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = !!t.is_done;
    check.setAttribute('aria-label', `${t.title} 완료`);
    check.addEventListener('change', () => toggle(t.id, check.checked));

    const body = document.createElement('div');
    body.className = 'body';
    if (t.tag) {
      const tagEl = document.createElement('span');
      tagEl.className = t.tag === '불일치' ? 'tag mismatch' : 'tag';
      tagEl.textContent = t.tag;
      body.append(tagEl);
    }
    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = t.title;
    body.append(title);

    const due = dueLabel(t.due_date, today);
    if (due) {
      const dueEl = document.createElement('div');
      dueEl.className = `due ${due.cls}`.trim();
      dueEl.textContent = due.text;
      body.append(dueEl);
    }

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'delete';
    del.textContent = '삭제';
    del.setAttribute('aria-label', `${t.title} 삭제`);
    del.addEventListener('click', () => remove(t.id));

    li.append(check, body, del);
    list.append(li);
  }
  empty.hidden = items.length > 0;
  if (tagView) empty.textContent = `「${tagView}」 태그가 붙은 할 일이 없습니다.`;
  else if (view === 'today') empty.textContent = '오늘 마감인 할 일이 없습니다.';
  else empty.textContent = '할 일이 없습니다. 위에서 추가해 보세요.';
}

// 태그별 보기 버튼: 「모든 태그」 + 태그마다 (완료/전체)
function renderTagFilters(tags, counts) {
  const make = (label, value, c, extraClass) => {
    const b = document.createElement('button');
    b.type = 'button';
    if (extraClass) b.className = extraClass;
    b.setAttribute('aria-pressed', String(tagView === value));
    b.append(label);
    if (c) {
      const n = document.createElement('span');
      n.className = 'count';
      n.textContent = `${c.done}/${c.total}`;
      b.append(n);
      b.setAttribute('aria-label', `${label} 태그, ${c.total}개 중 ${c.done}개 완료`);
    }
    b.addEventListener('click', () => { tagView = value; load(); });
    return b;
  };
  const buttons = [make('모든 태그', null)];
  for (const t of tags) {
    if (!counts[t] || counts[t].total === 0) continue; // 비어 있는 태그는 숨김
    buttons.push(make(t, t, counts[t], t === '불일치' ? 'mismatch' : ''));
  }
  tagFilters.replaceChildren(...(buttons.length > 1 ? buttons : []));
}

async function load() {
  const params = new URLSearchParams();
  if (view === 'today') params.set('today', '1');
  if (tagView) params.set('tag', tagView);
  try {
    const { today, tags, counts, items } = await api('GET', `/api/todos${params.size ? `?${params}` : ''}`);
    renderTagFilters(tags, counts);
    render(items, today);
  } catch (e) {
    showError(e.message);
  }
}

importButton.addEventListener('click', async () => {
  importButton.disabled = true;
  importMsg.textContent = '가져오는 중…';
  try {
    const r = await api('POST', '/api/import/prd');
    importMsg.textContent = r.added
      ? `기획 문서 요구사항 ${r.added}개를 넣었습니다.${r.skipped ? ` (이미 있는 ${r.skipped}개는 건너뜀)` : ''}`
      : `이미 모두 들어 있습니다. (${r.total}개)`;
    load();
  } catch (e) {
    importMsg.textContent = '';
    showError(e.message);
  } finally {
    importButton.disabled = false;
  }
});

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
  try {
    await api('POST', '/api/todos', { title, due_date: dueInput.value || null });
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

// 처음 열 때: 이미 로그인돼 있으면 목록, 아니면 로그인 화면
(async () => {
  try {
    const me = await api('GET', '/api/auth/me');
    showTodos(me.email);
  } catch (e) {
    showLogin(e.status === 401 ? '' : e.message);
  }
})();
