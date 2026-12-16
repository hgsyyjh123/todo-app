const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const sb = require('./supabase-client');
const { parsePrd, toMarkdown, itemKey, MAX_NOTE, MAX_TITLE } = require('./prd-parser');
const { readBundle, imageRefs, cleanPath, BundleError, MAX_ZIP } = require('./prd-bundle');

const configError = sb.checkConfig();
if (configError) {
  console.error(`설정 오류: ${configError}`);
  process.exit(1);
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// 배포할 때만 PUBLIC_ORIGIN 을 넣는다 (예: https://todo.nators.app).
// 비어 있으면 예전처럼 내 컴퓨터(127.0.0.1)에서만 열린다.
let publicUrl = null;
if (process.env.PUBLIC_ORIGIN) {
  try {
    publicUrl = new URL(process.env.PUBLIC_ORIGIN);
  } catch {
    console.error('설정 오류: PUBLIC_ORIGIN 은 https://todo.nators.app 같은 주소여야 합니다.');
    process.exit(1);
  }
}
const HOST = publicUrl ? '0.0.0.0' : '127.0.0.1';
const IS_HTTPS = publicUrl?.protocol === 'https:';
if (publicUrl) app.set('trust proxy', 1); // 호스팅의 앞단(로드밸런서) 뒤에서 돈다

// 호스팅이 「살아 있나」 확인하는 주소. 주소 검사보다 앞에 둔다.
app.get('/healthz', (req, res) => res.type('text').send('ok'));

// DNS 리바인딩 방어: 정해진 주소로 들어온 요청만 받는다.
// (다른 웹사이트가 자기 도메인을 이 앱의 IP로 바꿔 접근하는 것을 막음)
const allowedHosts = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const allowedOrigins = new Set([...allowedHosts].map((h) => `http://${h}`));
if (publicUrl) {
  allowedHosts.add(publicUrl.host);
  allowedOrigins.add(publicUrl.origin);
}
app.use((req, res, next) => {
  if (!allowedHosts.has(req.headers.host)) return res.status(403).send('Forbidden');
  // 다른 사이트에서 보낸 쓰기 요청 차단 (CSRF 방어, 쿠키의 SameSite=Strict 와 함께)
  const origin = req.headers.origin;
  if (req.method !== 'GET' && origin && !allowedOrigins.has(origin)) {
    return res.status(403).send('Forbidden');
  }
  next();
});

app.use(express.json({ limit: '300kb' })); // PRD 문서 올리기 때문에 조금 넉넉히
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

// ── 로그인 세션 쿠키 ────────────────────────────────────────────
// 토큰은 화면 JS가 읽을 수 없는 httpOnly 쿠키에만 둔다.
// https 로 배포하면 secure 를 켜서 쿠키가 암호화된 연결로만 오가게 한다.
const COOKIE = { httpOnly: true, sameSite: 'strict', secure: IS_HTTPS, path: '/' };
const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

function setSessionCookies(res, session) {
  res.cookie('sb_access', session.access_token, { ...COOKIE, maxAge: THIRTY_DAYS });
  res.cookie('sb_refresh', session.refresh_token, { ...COOKIE, maxAge: THIRTY_DAYS });
}

function clearSessionCookies(res) {
  res.clearCookie('sb_access', COOKIE);
  res.clearCookie('sb_refresh', COOKIE);
}

// Supabase 에 닿지 못한 오류인지 (supabase-js 는 이것을 throw 하지 않고 error 로 돌려준다)
function isNetworkError(error) {
  return error?.name === 'AuthRetryableFetchError' || error?.status === 0;
}

const NETWORK_MSG = 'Supabase 에 연결하지 못했습니다. 인터넷과 SUPABASE_URL 을 확인해 주세요.';

// 로그인한 사용자만 통과. req.db 에 "그 사용자의 토큰을 실은" Supabase 클라이언트를 붙인다.
async function requireAuth(req, res, next) {
  let access = req.cookies.sb_access;
  const refresh = req.cookies.sb_refresh;
  if (!access && !refresh) return res.status(401).json({ error: '로그인이 필요합니다.' });

  if (!access || sb.isExpiringSoon(access)) {
    if (!refresh) return res.status(401).json({ error: '로그인이 필요합니다.' });
    try {
      const { data, error } = await sb.authClient().auth.refreshSession({ refresh_token: refresh });
      if (isNetworkError(error)) return res.status(502).json({ error: NETWORK_MSG });
      if (error || !data.session) {
        clearSessionCookies(res);
        return res.status(401).json({ error: '로그인이 만료되었습니다. 다시 로그인해 주세요.' });
      }
      setSessionCookies(res, data.session);
      access = data.session.access_token;
    } catch (e) {
      return next(e);
    }
  }
  req.accessToken = access;
  req.db = sb.userClient(access);
  next();
}

function readCredentials(req, res) {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) {
    res.status(400).json({ error: '이메일과 비밀번호를 입력해 주세요.' });
    return null;
  }
  return { email, password };
}

// ── 인증 API ────────────────────────────────────────────────────
app.post('/api/auth/login', async (req, res, next) => {
  const cred = readCredentials(req, res);
  if (!cred) return;
  try {
    const { data, error } = await sb.authClient().auth.signInWithPassword(cred);
    if (isNetworkError(error)) return res.status(502).json({ error: NETWORK_MSG });
    if (error || !data.session) {
      const msg = error?.code === 'email_not_confirmed'
        ? '이메일 인증이 아직 안 됐습니다. 받은 메일의 링크를 눌러 주세요.'
        : '이메일 또는 비밀번호가 맞지 않습니다.';
      return res.status(401).json({ error: msg });
    }
    setSessionCookies(res, data.session);
    res.json({ email: data.user.email });
  } catch (e) {
    next(e);
  }
});

app.post('/api/auth/signup', async (req, res, next) => {
  const cred = readCredentials(req, res);
  if (!cred) return;
  if (cred.password.length < 8) {
    return res.status(400).json({ error: '비밀번호는 8자 이상으로 해 주세요.' });
  }
  try {
    const { data, error } = await sb.authClient().auth.signUp(cred);
    if (isNetworkError(error)) return res.status(502).json({ error: NETWORK_MSG });
    if (error) return res.status(400).json({ error: `가입하지 못했습니다: ${error.message}` });
    if (data.session) {
      setSessionCookies(res, data.session);
      return res.status(201).json({ email: data.user.email });
    }
    // 이메일 인증이 켜져 있으면 세션 없이 돌아온다
    res.status(202).json({ message: '확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인해 주세요.' });
  } catch (e) {
    next(e);
  }
});

app.post('/api/auth/logout', async (req, res) => {
  const { sb_access: access, sb_refresh: refresh } = req.cookies;
  if (access && refresh) {
    // Supabase 쪽 세션(refresh token)도 끊는다. 실패해도 쿠키는 지운다.
    try {
      const client = sb.authClient();
      await client.auth.setSession({ access_token: access, refresh_token: refresh });
      await client.auth.signOut({ scope: 'local' });
    } catch { /* 무시 */ }
  }
  clearSessionCookies(res);
  res.status(204).end();
});

app.get('/api/auth/me', requireAuth, async (req, res, next) => {
  try {
    const { data, error } = await sb.authClient().auth.getUser(req.accessToken);
    if (isNetworkError(error)) return res.status(502).json({ error: NETWORK_MSG });
    if (error || !data.user) {
      clearSessionCookies(res);
      return res.status(401).json({ error: '로그인이 필요합니다.' });
    }
    res.json({ email: data.user.email });
  } catch (e) {
    next(e);
  }
});

// ── 할 일 API (모두 로그인한 사용자의 토큰으로 호출 → RLS가 "자기 것만" 보장) ──
// 백엔드는 일부러 user_id 로 거르지 않는다. 남의 할 일을 막는 일은 RLS가 한다.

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

function toId(v) {
  const id = Number(v);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function parseId(req, res) {
  const id = toId(req.params.id);
  if (id === null) res.status(400).json({ error: '잘못된 번호입니다.' });
  return id;
}

// Supabase 오류를 화면용 응답으로 바꾼다
function dbError(res, error) {
  console.error('Supabase 오류:', error.code, error.message);
  if (error.code === 'PGRST301' || /jwt/i.test(error.message)) {
    clearSessionCookies(res);
    return res.status(401).json({ error: '로그인이 만료되었습니다. 다시 로그인해 주세요.' });
  }
  if (error.code === '42501') {
    return res.status(403).json({ error: '권한이 없습니다.' });
  }
  if (['42P01', 'PGRST205', '42703', 'PGRST204'].includes(error.code)) {
    return res.status(500).json({ error: '표가 최신이 아닙니다. supabase/003_prd_docs.sql 을 먼저 실행해 주세요.' });
  }
  return res.status(500).json({ error: '저장소 요청이 실패했습니다.' });
}

const COLUMNS = 'id, title, is_done, due_date, kind, code, note, section, doc_id, created_at';
const KINDS = ['task', 'review', 'pending'];

// 목록 보기
//   ?doc=번호 → 그 문서 폴더만 / ?doc=none → 문서 없는 내 할 일만
//   ?kind=review|pending → 검토할 것 / 미결만,  ?today=1 → 오늘 마감만
// 정렬: 안 끝난 것 먼저(끝난 것은 아래로) → 미결 → 검토 → 내 할 일 → 마감일 → 번호
app.get('/api/todos', requireAuth, async (req, res) => {
  const t = today();
  const { doc, kind } = req.query;
  let q = req.db.from('todos').select(COLUMNS);
  if (doc === 'none') q = q.is('doc_id', null);
  else if (doc !== undefined) {
    const id = toId(doc);
    if (id === null) return res.status(400).json({ error: '잘못된 문서 번호입니다.' });
    q = q.eq('doc_id', id);
  }
  if (kind !== undefined) {
    if (!KINDS.includes(kind)) return res.status(400).json({ error: '없는 종류입니다.' });
    q = q.eq('kind', kind);
  }
  if (req.query.today === '1') q = q.eq('due_date', t);
  const { data, error } = await q
    .order('is_done', { ascending: true })
    .order('kind', { ascending: true }) // pending < review < task
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('id', { ascending: true });
  if (error) return dbError(res, error);
  res.json({ today: t, items: data });
});

// 문서 폴더 목록과 폴더마다 개수
app.get('/api/docs', requireAuth, async (req, res) => {
  const [docs, rows] = await Promise.all([
    req.db.from('prd_docs').select('id, title, file_name, updated_at').order('created_at', { ascending: true }),
    req.db.from('todos').select('doc_id, kind, is_done'),
  ]);
  if (docs.error) return dbError(res, docs.error);
  if (rows.error) return dbError(res, rows.error);
  const blank = () => ({ total: 0, done: 0, review: 0, pending: 0, pendingOpen: 0 });
  const all = blank();
  const none = blank();
  const byDoc = new Map(docs.data.map((d) => [d.id, blank()]));
  for (const r of rows.data) {
    for (const c of [all, r.doc_id ? byDoc.get(r.doc_id) : none]) {
      if (!c) continue;
      c.total += 1;
      if (r.is_done) c.done += 1;
      if (r.kind === 'review') c.review += 1;
      if (r.kind === 'pending') {
        c.pending += 1;
        if (!r.is_done) c.pendingOpen += 1;
      }
    }
  }
  res.json({
    all,
    none,
    docs: docs.data.map((d) => ({ ...d, counts: byDoc.get(d.id) })),
  });
});

// 문서 폴더 지우기 (안의 항목도 함께 지워진다)
app.delete('/api/docs/:id', requireAuth, async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const { data, error } = await req.db.from('prd_docs').delete().eq('id', id).select('id');
  if (error) return dbError(res, error);
  if (data.length === 0) return res.status(404).json({ error: '문서를 찾을 수 없습니다.' });
  const uid = userIdOf(req);
  if (uid) await removeDocFiles(req.db, uid, id); // 그림도 지운다 (실패해도 폴더는 이미 지워짐)
  res.status(204).end();
});

// 원본 문서 (올린 md 그대로). 화면이 표 · 그림을 그려 보여 준다.
app.get('/api/docs/:id/source', requireAuth, async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const { data: doc, error } = await req.db.from('prd_docs')
    .select('id, title, file_name, source_md').eq('id', id).maybeSingle();
  if (error) return dbError(res, error);
  if (!doc) return res.status(404).json({ error: '문서를 찾을 수 없습니다.' });
  res.json({ id: doc.id, title: doc.title, file_name: doc.file_name, md: doc.source_md });
});

// 원본 문서의 그림. 저장소를 화면에 직접 열지 않고 백엔드가 로그인한 사용자의 권한으로 꺼내 준다.
app.get('/api/docs/:id/files/*path', requireAuth, async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const raw = Array.isArray(req.params.path) ? req.params.path.join('/') : String(req.params.path || '');
  const path = cleanPath(raw);
  const ext = path ? path.slice(path.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!path || !MIME[ext]) return res.status(400).json({ error: '잘못된 그림 경로입니다.' });
  const uid = userIdOf(req);
  if (!uid) return res.status(401).json({ error: '로그인이 필요합니다.' });
  const { data, error } = await req.db.storage.from(BUCKET).download(fileKey(uid, id, path));
  if (error || !data) return res.status(404).json({ error: '그림을 찾을 수 없습니다.' });
  res.set({
    'Content-Type': MIME[ext],
    'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
  });
  res.send(Buffer.from(await data.arrayBuffer()));
});

// 문서 폴더를 규격 md 로 내려받기 (체크와 주석이 담긴다 → 다시 올리면 같은 결과)
app.get('/api/docs/:id/export', requireAuth, async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const { data: doc, error } = await req.db.from('prd_docs').select('id, title').eq('id', id).maybeSingle();
  if (error) return dbError(res, error);
  if (!doc) return res.status(404).json({ error: '문서를 찾을 수 없습니다.' });
  const { data: rows, error: e2 } = await req.db.from('todos').select(COLUMNS).eq('doc_id', id).order('id');
  if (e2) return dbError(res, e2);
  const name = `${doc.title.replace(/[\\/:*?"<>|]/g, '_')}.md`;
  res.set('Content-Disposition', `attachment; filename="prd.md"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.type('text/markdown; charset=utf-8').send(toMarkdown(doc, rows));
});

// 추가 (user_id 는 DB 기본값 auth.uid() 로 채워지고, RLS가 한 번 더 검사)
// doc_id 를 주면 그 폴더의 「검토할 것」으로 들어간다.
app.post('/api/todos', requireAuth, async (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const due = req.body?.due_date || null;
  const docId = req.body?.doc_id == null ? null : toId(req.body.doc_id);
  if (!title) return res.status(400).json({ error: '할 일을 입력해 주세요.' });
  if (title.length > MAX_TITLE) return res.status(400).json({ error: `할 일은 ${MAX_TITLE}자까지 쓸 수 있습니다.` });
  if (due !== null && !isValidDate(due)) {
    return res.status(400).json({ error: '마감일 형식이 올바르지 않습니다.' });
  }
  if (req.body?.doc_id != null && docId === null) return res.status(400).json({ error: '잘못된 문서 번호입니다.' });
  const row = { title, due_date: due, kind: docId ? 'review' : 'task', doc_id: docId };
  const { data, error } = await req.db.from('todos').insert(row).select(COLUMNS).single();
  if (error) {
    if (error.code === '23503') return res.status(404).json({ error: '문서를 찾을 수 없습니다.' });
    return dbError(res, error);
  }
  res.status(201).json(data);
});

// 완료 표시 / 해제, 주석 달기 (둘 중 하나 또는 둘 다)
app.patch('/api/todos/:id', requireAuth, async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const change = {};
  if (req.body?.is_done !== undefined) {
    if (typeof req.body.is_done !== 'boolean') {
      return res.status(400).json({ error: 'is_done 값은 true 또는 false여야 합니다.' });
    }
    change.is_done = req.body.is_done;
  }
  if (req.body?.note !== undefined) {
    if (req.body.note !== null && typeof req.body.note !== 'string') {
      return res.status(400).json({ error: '주석은 글이어야 합니다.' });
    }
    const note = (req.body.note || '').trim();
    if (note.length > MAX_NOTE) return res.status(400).json({ error: `주석은 ${MAX_NOTE}자까지 쓸 수 있습니다.` });
    change.note = note || null;
  }
  if (!Object.keys(change).length) return res.status(400).json({ error: '바꿀 것이 없습니다.' });
  const { data, error } = await req.db.from('todos').update(change).eq('id', id).select(COLUMNS);
  if (error) return dbError(res, error);
  // 남의 할 일이면 RLS 때문에 0행이 바뀐다 → 없는 것과 똑같이 404
  if (data.length === 0) return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  res.json(data[0]);
});

// 삭제
app.delete('/api/todos/:id', requireAuth, async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const { data, error } = await req.db.from('todos').delete().eq('id', id).select('id');
  if (error) return dbError(res, error);
  if (data.length === 0) return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  res.status(204).end();
});

// ── 규격 PRD 문서 올리기 ─────────────────────────────────────────
// 규칙은 prd-parser.js 한 곳에만 있다. 미리보기와 넣기가 같은 규칙을 쓴다.
const zipBody = express.raw({ type: 'application/zip', limit: MAX_ZIP });

// 올린 것 읽기: JSON { text, file_name } (md 하나) 또는 zip 바이트 (md 하나 + 그림)
function readUpload(req, res) {
  let text = '';
  let fileName = '';
  let images = [];
  let bundleSkipped = [];
  if (Buffer.isBuffer(req.body)) {
    try { fileName = decodeURIComponent(req.get('x-file-name') || '').slice(0, 200); } catch { fileName = ''; }
    try {
      const b = readBundle(req.body);
      text = b.mdText;
      images = b.images;
      bundleSkipped = b.skipped;
      if (!fileName) fileName = b.mdName;
    } catch (e) {
      if (e instanceof BundleError) { res.status(400).json({ error: e.message }); return null; }
      throw e;
    }
  } else {
    text = typeof req.body?.text === 'string' ? req.body.text : '';
    fileName = typeof req.body?.file_name === 'string' ? req.body.file_name.slice(0, 200) : '';
  }
  if (!text.trim()) {
    res.status(400).json({ error: '문서 내용이 비어 있습니다.' });
    return null;
  }
  const parsed = parsePrd(text, fileName.replace(/\.zip$/i, ''));
  if (parsed.items.length === 0) {
    res.status(422).json({ error: '뽑을 항목이 없습니다. 「- [ ] 내용」 줄이나, 첫 칸이 TC-01 같은 번호인 표, 「미결 사항」 구역이 있는지 규격을 확인해 주세요.', parsed });
    return null;
  }
  const have = new Set(images.map((i) => i.path));
  const refs = imageRefs(text);
  const bundle = {
    images: images.length,
    missing: refs.filter((r) => !have.has(r)), // 문서가 부르는데 zip 에 없는 그림
    unused: images.filter((i) => !refs.includes(i.path)).length, // zip 에 있는데 문서가 부르지 않는 그림
    skipped: bundleSkipped,
  };
  return { fileName, text, images, parsed, bundle };
}

// ── 원본 문서 그림 보관 (Supabase Storage, 공개 안 함) ──────────────────
// 경로: <사용자 번호>/<문서 번호>/<그림 경로를 base64url 로 바꾼 것>
// (한글 · 띄어쓰기 파일 이름도 저장소가 받게 하려고 이름을 바꿔 둔다)
const BUCKET = 'prd-files';
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

function userIdOf(req) {
  const sub = sb.decodeJwtPayload(req.accessToken)?.sub;
  return typeof sub === 'string' && /^[0-9a-f-]{36}$/i.test(sub) ? sub : null;
}

function fileKey(uid, docId, path) {
  return `${uid}/${docId}/${Buffer.from(path, 'utf8').toString('base64url')}`;
}

async function removeDocFiles(db, uid, docId) {
  const store = db.storage.from(BUCKET);
  for (let round = 0; round < 10; round += 1) {
    const { data, error } = await store.list(`${uid}/${docId}`, { limit: 100 });
    if (error) { console.error('그림 목록 오류:', error.message); return; }
    if (!data?.length) return;
    const { error: e } = await store.remove(data.map((f) => `${uid}/${docId}/${f.name}`));
    if (e) { console.error('그림 지우기 오류:', e.message); return; }
  }
}

// 미리보기: 저장하지 않고 규칙대로 뽑은 결과와, 같은 이름 폴더가 있으면 무엇이 바뀔지 돌려준다
app.post('/api/prd/preview', requireAuth, zipBody, async (req, res) => {
  const up = readUpload(req, res);
  if (!up) return;
  const { data: doc, error } = await req.db.from('prd_docs').select('id').eq('title', up.parsed.title).maybeSingle();
  if (error) return dbError(res, error);
  let merge = null;
  if (doc) {
    const { data: rows, error: e2 } = await req.db.from('todos').select('code, title').eq('doc_id', doc.id);
    if (e2) return dbError(res, e2);
    const have = new Set(rows.map(itemKey));
    const fresh = up.parsed.items.filter((i) => !have.has(itemKey(i))).length;
    merge = { new: fresh, existing: up.parsed.items.length - fresh };
  }
  res.json({ ...up.parsed, exists: !!doc, merge, bundle: up.bundle });
});

// 넣기. 같은 이름의 폴더가 이미 있으면 합친다:
//   새 항목은 더하고, 파일에서 [x] 인 것은 체크하고, 앱에 주석이 없을 때만 파일 주석을 넣는다.
//   앱에서 한 체크와 주석은 지우지 않고, 파일에서 빠진 항목도 지우지 않는다.
app.post('/api/prd/import', requireAuth, zipBody, async (req, res) => {
  const up = readUpload(req, res);
  if (!up) return;
  const { title, items } = up.parsed;

  let { data: doc, error } = await req.db.from('prd_docs').select('id').eq('title', title).maybeSingle();
  if (error) return dbError(res, error);
  const created = !doc;
  if (created) {
    ({ data: doc, error } = await req.db.from('prd_docs')
      .insert({ title, file_name: up.fileName || null, source_md: up.text }).select('id').single());
    if (error) return dbError(res, error);
  } else {
    const { error: e } = await req.db.from('prd_docs')
      .update({ file_name: up.fileName || null, source_md: up.text, updated_at: new Date().toISOString() }).eq('id', doc.id);
    if (e) return dbError(res, e);
  }

  const { data: rows, error: e2 } = await req.db.from('todos').select('id, code, title, is_done, note').eq('doc_id', doc.id);
  if (e2) return dbError(res, e2);
  const byKey = new Map(rows.map((r) => [itemKey(r), r]));

  const toInsert = [];
  const toUpdate = [];
  for (const i of items) {
    const old = byKey.get(itemKey(i));
    if (!old) {
      toInsert.push({
        doc_id: doc.id, title: i.title, code: i.code, kind: i.kind,
        is_done: i.is_done, note: i.note, section: i.section,
      });
      continue;
    }
    const change = {};
    if (i.is_done && !old.is_done) change.is_done = true;
    if (i.note && !old.note) change.note = i.note;
    if (Object.keys(change).length) toUpdate.push({ id: old.id, change });
  }

  if (toInsert.length) {
    const { error: e3 } = await req.db.from('todos').insert(toInsert);
    if (e3) {
      if (created) await req.db.from('prd_docs').delete().eq('id', doc.id);
      return dbError(res, e3);
    }
  }
  for (const u of toUpdate) {
    const { error: e4 } = await req.db.from('todos').update(u.change).eq('id', u.id);
    if (e4) return dbError(res, e4);
  }
  // 그림 올리기 (같은 경로면 바꿔 넣음)
  let imagesSaved = 0;
  const imageErrors = [];
  const uid = userIdOf(req);
  if (up.images.length && !uid) imageErrors.push(...up.images.map((i) => i.path));
  else if (up.images.length) {
    for (const img of up.images) {
      const { error: e5 } = await req.db.storage.from(BUCKET)
        .upload(fileKey(uid, doc.id, img.path), img.data, { contentType: img.mime, upsert: true });
      if (e5) {
        console.error('그림 저장 오류:', e5.message);
        imageErrors.push(img.path);
      } else imagesSaved += 1;
    }
  }
  const inFile = new Set(items.map(itemKey));
  res.status(created ? 201 : 200).json({
    imagesSaved,
    imageErrors,
    doc_id: doc.id,
    title,
    created,
    added: toInsert.length,
    updated: toUpdate.length,
    kept: items.length - toInsert.length - toUpdate.length,
    notInFile: rows.filter((r) => !inFile.has(itemKey(r))).length,
  });
});

// 예상 못 한 오류 (네트워크 등)
app.use((err, req, res, _next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: '파일이 너무 큽니다. md 는 300KB, zip 은 10MB까지 올릴 수 있습니다.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: '요청 형식이 올바르지 않습니다.' });
  console.error(err);
  if (err.userMessage) return res.status(500).json({ error: err.userMessage });
  res.status(502).json({ error: NETWORK_MSG });
});

app.listen(PORT, HOST, () => {
  console.log(`Todo 앱이 켜졌습니다: ${publicUrl ? publicUrl.origin : `http://localhost:${PORT}`}`);
});
