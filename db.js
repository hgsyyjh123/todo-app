// DB에 접근하는 코드는 이 파일에만 둔다.
// 모든 값은 ? 자리표시자로 넘기는 파라미터화 쿼리로 처리한다.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

const dbFile = path.resolve(__dirname, process.env.DB_FILE || 'todo.db');
const db = new DatabaseSync(dbFile);

db.exec(`
  CREATE TABLE IF NOT EXISTS todos (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT    NOT NULL,
    is_done    INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
    due_date   TEXT,
    created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
  )
`);

const stmt = {
  all: db.prepare(
    `SELECT * FROM todos
     ORDER BY is_done, due_date IS NULL, due_date, id`
  ),
  byDue: db.prepare(
    `SELECT * FROM todos WHERE due_date = ?
     ORDER BY is_done, id`
  ),
  get: db.prepare('SELECT * FROM todos WHERE id = ?'),
  insert: db.prepare('INSERT INTO todos (title, due_date) VALUES (?, ?)'),
  setDone: db.prepare('UPDATE todos SET is_done = ? WHERE id = ?'),
  remove: db.prepare('DELETE FROM todos WHERE id = ?'),
};

function listTodos() {
  return stmt.all.all();
}

function listTodosDue(date) {
  return stmt.byDue.all(date);
}

function getTodo(id) {
  return stmt.get.get(id);
}

function addTodo(title, dueDate) {
  const { lastInsertRowid } = stmt.insert.run(title, dueDate);
  return getTodo(lastInsertRowid);
}

function setDone(id, done) {
  const { changes } = stmt.setDone.run(done ? 1 : 0, id);
  return changes ? getTodo(id) : undefined;
}

function deleteTodo(id) {
  return stmt.remove.run(id).changes > 0;
}

module.exports = { listTodos, listTodosDue, getTodo, addTodo, setDone, deleteTodo };
