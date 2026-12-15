// 화면은 DB를 직접 건드리지 않고 백엔드 API(/api/todos)에만 요청한다.
const list = document.getElementById('list');
const empty = document.getElementById('empty');
const errorBox = document.getElementById('error');
const form = document.getElementById('add-form');
const titleInput = document.getElementById('title');
const dueInput = document.getElementById('due');
const viewButtons = document.querySelectorAll('.filters button');

let view = 'all';

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `요청이 실패했습니다 (${res.status})`);
  }
  return res.status === 204 ? null : res.json();
}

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
  empty.textContent = view === 'today' ? '오늘 마감인 할 일이 없습니다.' : '할 일이 없습니다. 위에서 추가해 보세요.';
}

async function load() {
  try {
    const { today, items } = await api('GET', view === 'today' ? '/api/todos?today=1' : '/api/todos');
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

load();
