const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const sb = require('./supabase-client');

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

app.use(express.json());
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

function parseId(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ error: '잘못된 번호입니다.' });
    return null;
  }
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
  if (error.code === '42P01' || error.code === 'PGRST205') {
    return res.status(500).json({ error: 'todos 표가 없습니다. supabase/schema.sql 을 먼저 실행해 주세요.' });
  }
  return res.status(500).json({ error: '저장소 요청이 실패했습니다.' });
}

const COLUMNS = 'id, title, is_done, due_date, tag, created_at';

// 할 일이 어느 기획 문서에서 나왔는지 (supabase/002_add_tag.sql 의 check 와 같아야 함)
const TAGS = ['서버 PRD', '기술 PRD', 'ASSET', 'DB 정의서', '불일치'];

// 태그별 개수 (전체 · 태그마다 · 완료 수)
async function tagCounts(db) {
  const { data, error } = await db.from('todos').select('tag, is_done');
  if (error) return { error };
  const counts = { all: { total: data.length, done: 0 } };
  for (const t of TAGS) counts[t] = { total: 0, done: 0 };
  for (const row of data) {
    if (row.is_done) counts.all.done += 1;
    if (row.tag && counts[row.tag]) {
      counts[row.tag].total += 1;
      if (row.is_done) counts[row.tag].done += 1;
    }
  }
  return { counts };
}

// 목록 보기 (?today=1 이면 오늘 마감인 것만, ?tag=서버 PRD 처럼 태그별로)
app.get('/api/todos', requireAuth, async (req, res) => {
  const t = today();
  const tag = req.query.tag;
  if (tag !== undefined && !TAGS.includes(tag)) {
    return res.status(400).json({ error: '없는 태그입니다.' });
  }
  let q = req.db.from('todos').select(COLUMNS);
  if (req.query.today === '1') q = q.eq('due_date', t);
  if (tag) q = q.eq('tag', tag);
  const [{ data, error }, counted] = await Promise.all([
    q.order('is_done', { ascending: true })
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true }),
    tagCounts(req.db),
  ]);
  if (error) return dbError(res, error);
  if (counted.error) return dbError(res, counted.error);
  res.json({ today: t, tags: TAGS, counts: counted.counts, items: data });
});

// 추가 (user_id 는 DB 기본값 auth.uid() 로 채워지고, RLS가 한 번 더 검사)
app.post('/api/todos', requireAuth, async (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const due = req.body?.due_date || null;
  const tag = req.body?.tag || null;
  if (!title) return res.status(400).json({ error: '할 일을 입력해 주세요.' });
  if (title.length > 200) return res.status(400).json({ error: '할 일은 200자까지 쓸 수 있습니다.' });
  if (due !== null && !isValidDate(due)) {
    return res.status(400).json({ error: '마감일 형식이 올바르지 않습니다.' });
  }
  if (tag !== null && !TAGS.includes(tag)) return res.status(400).json({ error: '없는 태그입니다.' });
  const { data, error } = await req.db
    .from('todos')
    .insert({ title, due_date: due, tag })
    .select(COLUMNS)
    .single();
  if (error) return dbError(res, error);
  res.status(201).json(data);
});

// 기획 문서에서 뽑은 요구사항(prd-checklist/items.json)을 로그인한 사용자의 할 일로 넣는다.
// 이미 같은 제목이 있으면 건너뛰므로 여러 번 눌러도 두 번 들어가지 않는다.
const PRD_ITEMS_FILE = path.join(__dirname, 'prd-checklist', 'items.json');

app.post('/api/import/prd', requireAuth, async (req, res, next) => {
  let items;
  try {
    items = JSON.parse(require('node:fs').readFileSync(PRD_ITEMS_FILE, 'utf8')).items;
  } catch (e) {
    return next(Object.assign(e, { userMessage: '요구사항 목록 파일을 읽지 못했습니다.' }));
  }
  const valid = items.filter((i) => TAGS.includes(i.tag) && typeof i.title === 'string'
    && i.title.trim() && i.title.length <= 200);

  const { data: existing, error: readError } = await req.db
    .from('todos').select('title').not('tag', 'is', null);
  if (readError) return dbError(res, readError);
  const have = new Set(existing.map((r) => r.title));
  const rows = valid.filter((i) => !have.has(i.title)).map((i) => ({ title: i.title, tag: i.tag }));

  if (rows.length) {
    const { error } = await req.db.from('todos').insert(rows);
    if (error) return dbError(res, error);
  }
  res.status(201).json({ added: rows.length, skipped: valid.length - rows.length, total: valid.length });
});

// 완료 표시 / 해제
app.patch('/api/todos/:id', requireAuth, async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  if (typeof req.body?.is_done !== 'boolean') {
    return res.status(400).json({ error: 'is_done 값은 true 또는 false여야 합니다.' });
  }
  const { data, error } = await req.db
    .from('todos')
    .update({ is_done: req.body.is_done })
    .eq('id', id)
    .select(COLUMNS);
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

// 예상 못 한 오류 (네트워크 등)
app.use((err, req, res, _next) => {
  console.error(err);
  if (err.userMessage) return res.status(500).json({ error: err.userMessage });
  res.status(502).json({ error: NETWORK_MSG });
});

app.listen(PORT, HOST, () => {
  console.log(`Todo 앱이 켜졌습니다: ${publicUrl ? publicUrl.origin : `http://localhost:${PORT}`}`);
});
