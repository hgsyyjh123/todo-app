# 할 일(Todo) 앱

브라우저에서 `http://localhost:3000` 으로 여는 할 일 앱입니다.
할 일 추가, 목록 보기, 완료 표시, 삭제 기능이 있고 마감일 표시와 "오늘 할 일만 보기"도 됩니다.

두 가지 판으로 만들었습니다.

| 판 | 저장 위치 | 커밋 |
|---|---|---|
| 로컬 판 | 내 컴퓨터의 SQLite 파일 `todo.db` | `2cc06b5` |
| Supabase 판 (현재) | Supabase(Postgres), 로그인 사용자별 저장 | 최신 |

요구사항은 [PRD.md](PRD.md)에 있습니다.

## 구조

- 화면(`public/`)은 백엔드 API(`/api/...`)만 호출합니다. DB나 Supabase를 직접 부르지 않습니다.
- 백엔드(`server.js`)는 Node.js + Express입니다.
  - 로컬 판: `db.js`에서만 SQLite에 접근하고, 모든 값은 파라미터화 쿼리(`?`)로 넣습니다.
  - Supabase 판: `supabase-client.js`에서만 Supabase에 접근합니다. 로그인한 사용자의 토큰으로 호출하므로 RLS가 적용됩니다. service_role(secret) 키는 쓰지 않습니다.
- 로그인 토큰은 화면 JS가 읽을 수 없는 httpOnly 쿠키에 보관합니다.
- `localhost` 외의 주소로 온 요청과 다른 사이트에서 온 쓰기 요청은 거절합니다.
- 비밀값은 `.env`에 두고 커밋하지 않습니다. `.env`, `todo.db`(와 보조 파일), `node_modules`는 `.gitignore`에 있습니다.

## 실행 방법

필요한 것: Node.js 22.13 이상

```powershell
npm install
copy .env.example .env   # 그다음 .env 에 Supabase 값을 채움
npm start
```

Supabase 준비:
1. 대시보드 위쪽 **Connect** 버튼에서 Project URL과 publishable 키를 복사해 `.env`의 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`에 넣습니다.
2. **SQL Editor**에서 [supabase/schema.sql](supabase/schema.sql)을 실행합니다. `todos` 표, RLS, 정책 4개가 만들어집니다.

로컬 판을 돌려 보려면 `git checkout 2cc06b5` 후 `npm install`, `npm start` 하면 됩니다. 이 경우 `.env` 없이도 돌아갑니다.

## DB 구조 (Supabase 판)

`todos` 표 하나: `id`, `user_id`(로그인 사용자, 기본값 `auth.uid()`), `title`, `is_done`, `due_date`, `created_at`

RLS 정책: 로그인한 사용자(`authenticated`)는 `user_id`가 자기 것인 행만 조회·추가·수정·삭제할 수 있습니다. 로그인하지 않은 접근(`anon`)은 표 권한 자체가 없습니다.

## 작동 화면

### 로컬 판 (SQLite)

| 할 일 추가 | 껐다 켠 뒤에도 남음 |
|---|---|
| ![할 일 4개 추가](screenshots/local-1-before-restart.png) | ![서버를 껐다 켠 뒤 같은 목록](screenshots/local-2-after-restart.png) |

| 완료 표시 | 삭제 |
|---|---|
| ![장보기 완료 표시](screenshots/local-3-completed.png) | ![도서관 책 반납 삭제 후 목록](screenshots/local-4-deleted.png) |

### Supabase 판

계정 A로 로그인해서 찍었습니다. 화면 오른쪽 위의 이메일은 "계정 A / 계정 B"로 가렸습니다.

| 할 일 추가 | 껐다 켠 뒤에도 남음 |
|---|---|
| ![계정 A로 할 일 4개 추가](screenshots/supabase-1-added.png) | ![서버를 껐다 켠 뒤 같은 목록](screenshots/supabase-2-after-restart.png) |

| 완료 표시 | 삭제 |
|---|---|
| ![장보기 완료 표시](screenshots/supabase-3-completed.png) | ![도서관 책 반납 삭제 후 목록](screenshots/supabase-4-deleted.png) |

대시보드 Table Editor에 행이 쌓인 화면 (주인 `user_id`가 기록됨, RLS 정책 4개):

![Table Editor의 todos 행](screenshots/supabase-6-table-editor.png)

todos 표의 RLS가 켜져 있고 정책 4개(조회·추가·수정·삭제)가 있는 화면:

![RLS 정책](screenshots/supabase-5-rls-policies.jpg)

### 계정 시험 (A와 B)

계정 B로 로그인한 화면. 계정 A의 할 일 3개가 보이지 않습니다:

![계정 B 화면에는 할 일이 없음](screenshots/supabase-7-account-b.png)

계정 B로 A의 할 일 3개를 삭제·수정하려고 시도한 뒤의 표. 모두 404로 막혔고, 3개가 그대로 남아 있습니다 (장보기는 여전히 완료 상태):

![B의 삭제 시도 후에도 그대로인 표](screenshots/supabase-8-after-b-delete-attempt.png)

## 확인 기록

| 항목 | 결과 | 확인 방법 |
|---|---|---|
| 로컬(SQLite): 껐다 켜도 할 일 남음 | 통과 | 서버를 끄고 다시 켠 뒤 같은 목록 확인 (캡처 1, 2) |
| 로컬(SQLite): 완료·삭제 | 통과 | 화면에서 체크와 삭제 (캡처 3, 4) |
| 로컬: 잘못된 입력 거절 | 통과 | 빈 제목·없는 날짜 → 400, 없는 번호 → 404, `DROP TABLE` 제목은 글자로만 저장 |
| RLS: 켜짐·정책 있음 | 통과 | 대시보드 Policies 화면 (캡처 5), `anon` 조회 권한 없음 |
| Supabase: 껐다 켜도 할 일 남음 | 통과 | 계정 A로 4개 추가 → 서버를 끄고 다시 켠 뒤 같은 목록 (Supabase 캡처 1, 2) |
| Supabase: 완료·삭제 | 통과 | 화면에서 체크와 삭제 (Supabase 캡처 3, 4) |
| Supabase: Table Editor에 행 쌓임 | 통과 | 대시보드에 3행, `user_id`에 계정 A 기록 (캡처 6) |
| RLS: B 계정에서 A 할 일 안 보임 | 통과 | 계정 B로 로그인한 화면이 비어 있음 (캡처 7). SQL Editor 시험에서도 B는 자기 행만 봄 |
| RLS: B가 A 할 일 삭제·수정 시도 | 통과 | 앱을 통해 B로 A의 할 일 3개 삭제·수정 시도 → 모두 404, 표는 그대로 (캡처 8). SQL 시험: 삭제 0행·수정 0행, A 이름으로 추가 → 차단(42501) |
| 로그인 없이 Supabase 직접 조회 | 통과 | publishable 키만으로 `todos` 조회 → 401 permission denied |

RLS를 직접 다시 시험하려면 [supabase/rls-test.sql](supabase/rls-test.sql)을 SQL Editor에서 실행하면 됩니다.
