# AIFFEL Campus Agent Code Review Templete
- 개발자 : 윤지환
- 리뷰어 : 김경진

# ART(Agent Review Template)
[x]  1. 원하는 기능이 의도한 대로 동작하나요?
- 요청(프롬프트)한 기능이 정상적으로 구현되었는지?
  - 로그인 / 회원가입 / 로그아웃: 구현 완료
  - 할 일 추가 / 목록 보기 / 완료 표시 / 삭제: 구현 완료
  - 마감일 표시 및 "오늘 할 일만 보기" 필터: 구현 완료
  - 태그별 보기 (서버 PRD · 기술 PRD · ASSET · DB 정의서 · 불일치): 구현 완료
  - PRD 항목 가져오기 (중복 방지 포함): 구현 완료
  - 계정 간 데이터 격리 (RLS): 구현 완료
- 실제 실행 화면/결과물을 캡처하여 근거로 첨부

  할 일 추가 화면:
  ![할 일 추가](Review_fig/supabase-1-added.png)

  완료 표시 화면:
  ![완료 표시](Review_fig/supabase-3-completed.png)

  삭제 후 화면:
  ![삭제](Review_fig/supabase-4-deleted.png)

  태그별 보기 (PRD 항목 전체):
  ![태그별 보기](Review_fig/prd-1-all-tags.png)

  불일치 태그만 보기:
  ![불일치 태그](Review_fig/prd-2-mismatch.png)

  계정 B에서 계정 A의 할 일이 보이지 않음 (RLS 격리 확인):
  ![계정 격리](Review_fig/supabase-7-account-b.png)

  B가 A의 할 일 삭제·수정 시도 후에도 데이터 그대로 유지:
  ![RLS 차단](Review_fig/supabase-8-after-b-delete-attempt.png)

[x]  2. 보안 검토를 수행했나요?
- API 키, 비밀번호 등 민감 정보가 코드에 하드코딩되지 않았는지
  - SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY 모두 `.env`에서 환경변수로 관리, 코드 내 하드코딩 없음
  - `.env`와 `todo.db`는 `.gitignore`에 포함되어 커밋되지 않음
  - 시작 시 `checkConfig()`로 service_role/secret 키 사용 여부를 감지하여 차단

  RLS 정책 4개(조회·추가·수정·삭제)가 활성화된 화면:
  ![RLS 정책](Review_fig/supabase-5-rls-policies.jpg)

  Supabase Table Editor — user_id가 행마다 기록됨:
  ![테이블 에디터](Review_fig/supabase-6-table-editor.png)

- 사용자 입력값 검증 등 기본 보안 사항 확인
  - 로그인 토큰을 `httpOnly` 쿠키에 보관 → JavaScript에서 접근 불가 (XSS 방어)
  - `SameSite=Strict` + POST 요청의 Origin 헤더 검사 → CSRF 방어
  - `allowedHosts` 로 DNS 리바인딩 공격 방어
  - `title` 길이(1~200자), 날짜 형식(`YYYY-MM-DD`), 태그 화이트리스트 서버 측 검증
  - ⚠️ 주의: 쿠키에 `secure: false` 설정 → localhost 전용으로는 무방하나, HTTPS 환경에 배포 시 반드시 `true`로 변경 필요
- 외부 데이터/의존성 사용 시 출처와 위험 검토했는지
  - 외부 의존성: `express` v5, `@supabase/supabase-js` v2, `cookie-parser` (모두 공개된 npm 패키지)
  - publishable(anon) 키만 사용하고 service_role 키는 사용하지 않으므로, 키가 노출되어도 RLS가 데이터를 보호함

[x]  3. 에러가 난 부분을 디버깅하여 "문제를 해결한 기록"을 남겼나요?
- 에이전트가 만든 코드의 오류를 어떻게 발견하고 수정했는지
  - SQLite 로컬 판 → Supabase 판으로의 마이그레이션 과정이 커밋 히스토리(`2cc06b5` → 최신)와 README로 기록됨
  - 각 기능 항목에 대한 확인 결과가 README.md "확인 기록" 테이블에 체계적으로 정리됨
  - 불일치 항목 MM-01~12: 기획 문서 간 모순을 발견하고 각각 근거 문서와 함께 상세 기록됨
  - ⚠️ 보완 필요: 코드 오류 발견 → 수정 과정의 직접적인 디버깅 로그나 메모가 별도로 없음. 다음 작업 시 오류 현상·원인·수정 내용을 간략히 기록하면 더 완성도 높은 개발 기록이 됨
- 새로운 시도 및 추가 실험이 기록되어 있는지
  - 두 가지 판(SQLite / Supabase) 비교 개발을 시도하고 차이점을 README에 정리함
  - RLS 직접 검증을 위한 `supabase/rls-test.sql` 작성 및 계정 A/B 교차 시험 수행



# 참고 링크 및 코드 개선

## 1.리뷰 시 참고한 링크가 있다면 링크와 간략한 설명을 첨부합니다.

(작성 예정)

## 2.리뷰를 통해 개선을 제안할 부분이 있다면 내용과 간략한 설명을 첨부합니다.

### 개선 1 — `package.json` description 불일치

`package.json`의 description이 SQLite → Supabase로 마이그레이션된 이후에도 업데이트되지 않았습니다.

```json
// 현재
"description": "내 컴퓨터에서 도는 Todo 앱 (Node + SQLite)"

// 제안
"description": "내 컴퓨터에서 도는 Todo 앱 (Node + Supabase)"
```

---

### 개선 2 — 쿠키 `secure: false` 설정 (`server.js:36`)

현재 localhost 전용이라 무방하지만, HTTPS 환경에 배포 시 쿠키가 평문 http로도 전송되어 탈취 위험이 생깁니다.

```js
// 현재
const COOKIE = { httpOnly: true, sameSite: 'strict', secure: false, path: '/' };

// 제안
const COOKIE = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' };
```

---

### 개선 3 — 태그 목록 중복 정의 (`server.js:204`, `supabase/schema.sql:12`)

`TAGS` 배열이 `server.js`와 `supabase/schema.sql` 두 곳에 나뉘어 정의되어 있습니다. 태그를 추가하거나 수정할 때 두 파일을 동시에 고쳐야 하는데, 한쪽만 수정하면 서버와 DB 간 불일치가 발생합니다.

```js
// server.js
const TAGS = ['서버 PRD', '기술 PRD', 'ASSET', 'DB 정의서', '불일치'];
```

```sql
-- supabase/schema.sql
check (tag in ('서버 PRD', '기술 PRD', 'ASSET', 'DB 정의서', '불일치'))
```

`server.js`에는 "schema.sql의 check와 항상 동일해야 함"이라는 주석이 있지만, 반대쪽 `schema.sql`에는 없습니다. 양쪽 모두에 상호 참조 주석을 추가하거나, 태그를 별도 설정 파일로 분리하는 것을 제안합니다.

---

### 개선 4 — 완료 토글 실패 시 UX (`public/app.js:209-217`)

API 실패 시에도 `load()`가 항상 호출되어, 체크박스가 순간 바뀌었다가 원래대로 돌아오는 깜빡임이 발생합니다.

```js
// 현재 — 성공/실패 모두 load() 호출
async function toggle(id, done) {
  try {
    await api('PATCH', `/api/todos/${id}`, { is_done: done });
    showError('');
  } catch (e) {
    showError(e.message);
  }
  load();
}

// 제안 — 실패 시 체크박스 즉시 되돌리고, load()는 성공 시에만
async function toggle(id, done, checkEl) {
  try {
    await api('PATCH', `/api/todos/${id}`, { is_done: done });
    showError('');
    load();
  } catch (e) {
    checkEl.checked = !done;
    showError(e.message);
  }
}
```

# 총평

전반적으로 완성도가 높은 프로젝트입니다. 단순한 Todo 앱임에도 httpOnly 쿠키, DNS 리바인딩 방어, CSRF 방어, RLS를 통한 계정 간 데이터 격리까지 보안 계층을 체계적으로 구축했으며, 각 기능에 대한 확인 기록과 스크린샷이 꼼꼼하게 남아 있어 신뢰할 수 있는 개발 과정을 보여줍니다.

특히 SQLite에서 Supabase로의 마이그레이션 과정, 그리고 기획 문서 간 불일치(MM-01~12)를 직접 발굴하고 체계적으로 정리한 점이 인상적입니다.

보완이 필요한 부분은 쿠키의 `secure` 옵션과 같이 배포 환경을 고려한 설정, 그리고 코드 오류 발견·수정 과정의 직접적인 디버깅 기록입니다. 이 두 가지를 보완하면 더 완성도 높은 결과물이 될 것입니다.
