const path = require('node:path');
const express = require('express');
const todos = require('./db');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1'; // 내 컴퓨터에서만 열린다

// DNS 리바인딩 방어: 주소창이 localhost/127.0.0.1 인 요청만 받는다.
// (다른 웹사이트가 자기 도메인을 127.0.0.1로 바꿔 이 앱에 접근하는 것을 막음)
const allowedHosts = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
app.use((req, res, next) => {
  if (!allowedHosts.has(req.headers.host)) return res.status(403).send('Forbidden');
  next();
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// 내 컴퓨터 시간 기준의 오늘 날짜 (YYYY-MM-DD)
function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function parseId(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ error: '잘못된 번호입니다.' });
    return null;
  }
  return id;
}

// 목록 보기 (?today=1 이면 오늘 마감인 것만)
app.get('/api/todos', (req, res) => {
  const t = today();
  const items = req.query.today === '1' ? todos.listTodosDue(t) : todos.listTodos();
  res.json({ today: t, items });
});

// 추가
app.post('/api/todos', (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const due = req.body?.due_date || null;
  if (!title) return res.status(400).json({ error: '할 일을 입력해 주세요.' });
  if (title.length > 200) return res.status(400).json({ error: '할 일은 200자까지 쓸 수 있습니다.' });
  if (due !== null && !isValidDate(due)) {
    return res.status(400).json({ error: '마감일 형식이 올바르지 않습니다.' });
  }
  res.status(201).json(todos.addTodo(title, due));
});

// 완료 표시 / 해제
app.patch('/api/todos/:id', (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  if (typeof req.body?.is_done !== 'boolean') {
    return res.status(400).json({ error: 'is_done 값은 true 또는 false여야 합니다.' });
  }
  const item = todos.setDone(id, req.body.is_done);
  if (!item) return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  res.json(item);
});

// 삭제
app.delete('/api/todos/:id', (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  if (!todos.deleteTodo(id)) return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  res.status(204).end();
});

app.listen(PORT, HOST, () => {
  console.log(`Todo 앱이 켜졌습니다: http://localhost:${PORT}`);
});
