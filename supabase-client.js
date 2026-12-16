// Supabase 에 접근하는 코드는 백엔드의 이 파일에만 둔다.
// - 키는 publishable(또는 legacy anon) 키만 쓴다. service_role/secret 키는 쓰지 않는다.
// - 할 일을 읽고 쓸 때는 항상 "로그인한 사용자의 토큰"으로 호출해서 RLS가 적용되게 한다.
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;

function decodeJwtPayload(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

// 시작할 때 설정을 검사한다. 문제가 있으면 이유를 돌려준다.
function checkConfig() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return '.env 에 SUPABASE_URL 과 SUPABASE_PUBLISHABLE_KEY 를 넣어 주세요. (.env.example 참고)';
  }
  if (!/^https:\/\/.+/.test(SUPABASE_URL)) {
    return 'SUPABASE_URL 은 https:// 로 시작하는 Project URL 이어야 합니다.';
  }
  const payload = SUPABASE_KEY.startsWith('eyJ') ? decodeJwtPayload(SUPABASE_KEY) : null;
  if (SUPABASE_KEY.startsWith('sb_secret_') || payload?.role === 'service_role') {
    return 'SUPABASE_PUBLISHABLE_KEY 에 secret/service_role 키가 들어 있습니다. publishable(또는 anon) 키로 바꿔 주세요.';
  }
  return null;
}

const baseOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

// 로그인·회원가입·토큰 갱신용 (사용자 토큰 없음)
function authClient() {
  return createClient(SUPABASE_URL, SUPABASE_KEY, baseOptions);
}

// 할 일 읽기/쓰기용: 로그인한 사용자의 access token 을 실어 보낸다 → RLS 적용
function userClient(accessToken) {
  return createClient(SUPABASE_URL, SUPABASE_KEY, {
    ...baseOptions,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

// access token 이 곧(60초 안에) 만료되는지
function isExpiringSoon(accessToken) {
  const payload = decodeJwtPayload(accessToken || '');
  if (!payload?.exp) return true;
  return payload.exp * 1000 - Date.now() < 60_000;
}

module.exports = { checkConfig, authClient, userClient, isExpiringSoon, decodeJwtPayload };
