# 할 일(Todo) 앱

브라우저에서 `http://localhost:3000` 으로 여는 할 일 앱입니다.
할 일 추가, 목록 보기, 완료 표시, 삭제 기능이 있고 마감일 표시와 "오늘 할 일만 보기"도 됩니다.

두 가지 판으로 만들었습니다.

| 판 | 저장 위치 | 커밋 |
|---|---|---|
| 로컬 판 | 내 컴퓨터의 SQLite 파일 `todo.db` | `2cc06b5` |
| Supabase 판 (현재) | Supabase(Postgres), 로그인 사용자별 저장 | 최신 |

요구사항은 [PRD.md](PRD.md)에 있습니다.

## 규격 PRD 문서 → 검토 항목 (입력 → 규칙 → 출력)

규격에 맞춘 `.md` 기획 문서를 **PRD 문서 올리기**로 넣으면, 프로그램이 정해진 규칙대로 항목을 뽑아 문서별 폴더에 넣습니다.

- **입력**: `# 제목`, `## 구역`, `- [ ] 항목`, 항목 아래 `> 주석` 으로 쓴 md 문서 ([규격 전체](docs/PRD_체크리스트_규격.md), [예시](prd-checklist/하얀감염/))
- **규칙**: [prd-parser.js](prd-parser.js) 한 곳. 구역 이름에 「미결 · 검토 필요 · 정할 것」이 있으면 **미결**, 아니면 **검토**. `SV-01` 같은 번호로 같은 항목을 알아봄
- **출력**: 문서마다 폴더 하나, 항목마다 검토/미결 표시 · 주석. 체크하면 줄이 그어지고 아래로 내려감
- 넣기 전에 **분석 결과**(검토·미결·이미 끝·주석 수, 건너뛴 줄과 이유)를 보여 주고, 확인을 받은 뒤 넣음
- 같은 제목을 다시 올리면 합침: 새 항목만 더하고, 앱에서 한 체크·주석은 지우지 않음
- **md로 내려받기**: 체크와 주석이 담긴 같은 규격 md. 다시 올려도 같은 결과(시험 `npm test`)
- **zip 으로 그림과 함께 올리기**: md 하나 + 검토용 그림(png · jpg · gif · webp). 폴더의 **원본 문서** 탭에서 표와 그림을 문서 모양 그대로 봄 ([prd-bundle.js](prd-bundle.js), [public/md-view.js](public/md-view.js))

![문서 폴더와 검토·미결 항목](screenshots/prd-folders.jpg)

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
   - 그다음 [supabase/003_prd_docs.sql](supabase/003_prd_docs.sql), [supabase/004_prd_files.sql](supabase/004_prd_files.sql)(원본 문서 칸 · 그림 보관함)을 차례로 실행합니다.
   - 003 은 문서 폴더 표(`prd_docs`)와 항목 종류 · 번호 · 주석 칸이 생깁니다. (예전 태그 판에서 넘어오면 태그가 폴더로 옮겨집니다)

로컬 판을 돌려 보려면 `git checkout 2cc06b5` 후 `npm install`, `npm start` 하면 됩니다. 이 경우 `.env` 없이도 돌아갑니다.

## DB 구조 (Supabase 판)

- `prd_docs` (문서 폴더): `id`, `user_id`, `title`(사용자마다 하나), `file_name`, `created_at`, `updated_at`
- `todos` (할 일 · 항목): `id`, `user_id`, `title`, `is_done`, `due_date`, `doc_id`(폴더, 없으면 내 할 일), `kind`(task · review · pending), `code`(번호), `note`(주석), `section`(구역), `created_at`
  - `(doc_id, user_id)` 가 `prd_docs (id, user_id)` 를 가리켜, 남의 폴더에 항목을 붙일 수 없습니다. 폴더를 지우면 안의 항목도 지워집니다.
  - 옛 `tag` 칸은 남아 있지만 더는 쓰지 않습니다.

RLS 정책: 두 표 모두 로그인한 사용자(`authenticated`)는 `user_id`가 자기 것인 행만 조회·추가·수정·삭제할 수 있습니다. 로그인하지 않은 접근(`anon`)은 표 권한 자체가 없습니다.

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

## 내 PRD를 Todo 앱으로 검증한 기록

게임 「Squad Operation - 하얀감염」의 기획 문서 4편에서 확인해야 할 요구사항을 한 줄씩 뽑아, 이 앱의 할 일로 넣었습니다. 할 일마다 어느 문서에서 나왔는지 태그를 붙이고, 태그별로 모아 볼 수 있게 했습니다.

- 기획 문서 원본(`prd-source/`)은 `.gitignore`에 있어 올리지 않았습니다. 뽑은 목록과 결과만 올립니다.
- 뽑은 방법: Claude가 문서를 읽고 한 줄씩 옮겨 적었습니다. 프로그램이 PDF를 자동으로 읽은 것이 아닙니다.
- 목록: [prd-checklist/하얀감염_요구사항_목록.md](prd-checklist/하얀감염_요구사항_목록.md). 지금은 이것을 문서별 규격 md 4개([prd-checklist/하얀감염/](prd-checklist/하얀감염/))로 나눠, **PRD 문서 올리기**로 넣습니다. 불일치 항목은 앞쪽 문서 폴더의 「미결 사항」에 들어갑니다. (아래 태그 화면은 이전 판의 기록입니다)
- 각 문서의 「미결 사항」(작가님이 정하실 것) 24개는 요구사항이 아니라서 넣지 않았습니다.

### 뽑은 항목 수: 62개

| 태그 | 개수 | 뽑은 곳 |
|---|---|---|
| 서버 PRD | 14 | 서버 PRD v0.2 3절 SV-01 ~ SV-14 |
| 기술 PRD | 16 | 기술 PRD v0.2 2절 TC-01 ~ TC-16 |
| ASSET | 8 | ASSET 초안 v0.1 1절 AS-01 ~ AS-08 |
| DB 정의서 | 12 | 데이터 표(DB) 정의서 v0.1. 번호 붙은 요구사항이 없어 표마다 「정의대로 만들었는지」 한 줄씩 |
| 불일치 | 12 | 문서끼리 서로 맞지 않는 곳 |
| **합계** | **62** | |

### 불일치 항목 (12)

| 번호 | 걸린 문서 | 맞지 않는 곳 |
|---|---|---|
| MM-01 | 서버 PRD ↔ DB 정의서 | 서버가 보관할 계정 번호·온라인 캐릭터와 가방·판 결과(SV-05·06·11)를 담을 표가 DB 정의서에 없음 |
| MM-02 | 서버 PRD ↔ 기술 PRD | 자료 지문이 SV-08에서는 P0, 같은 기능인 TC-08에서는 P1 |
| MM-03 | 서버 PRD ↔ 기술 PRD | 조작 한 통로 TC-11은 P1·「확인 못 함」인데 서버 판정 SV-01·SV-09(P0)가 여기에 기댐 |
| MM-04 | 기술 PRD ↔ DB 정의서 | TC-07은 DB 표를 9개라고 적었지만 DB 정의서는 글 표까지 10개 |
| MM-05 | 기술 PRD ↔ DB 정의서 | 지금 자료 파일은 RON·JSON5 12개, DB 정의서는 CSV 표 10개. 서로 대조되지 않음 |
| MM-06 | ASSET ↔ DB 정의서 | 게임 안 글은 영어 기본 + 한국어인데 DB 글 표에는 한국어 칸만 있음 |
| MM-07 | ASSET ↔ DB 정의서 | 캐릭터 그림이 ASSET은 3종(도트·큰 초상화·작은 얼굴), DB 캐릭터 명부는 2칸 |
| MM-08 | ASSET ↔ DB 정의서 | 파일 이름 끝에 낱장 크기를 적는 ASSET 규칙과 DB 예시 파일 이름이 다름 |
| MM-09 | ASSET ↔ DB 정의서 | 세력 수: DB는 여섯, ASSET은 세력 조끼 4장·세력 초상화 3장 |
| MM-10 | ASSET ↔ DB 정의서 | 아이템 표가 가리키는 「그림 번호」 표가 없고, ASSET 자리 표와 잇는 방법이 없음 |
| MM-11 | ASSET ↔ DB 정의서 | 첫 캐릭터 수: DB는 6명 제안, ASSET은 정해지지 않은 수로 적음 |
| MM-12 | 기술 PRD ↔ PRD 초안 | 자료 값이 틀렸을 때 시작할지를 두 문서가 다르게 적음 (기술 PRD가 스스로 밝힘. PRD 초안 원문은 폴더에 없어 보지 못함) |

### 화면

모든 태그 보기. 위쪽 단추로 태그별로 모아 보고, 단추마다 「완료/전체」 수가 나옵니다:

![PRD 항목을 넣은 뒤 모든 태그 보기](screenshots/prd-1-all-tags.png)

「불일치」 태그만 모아 본 화면:

![불일치 태그만 보기](screenshots/prd-2-mismatch.png)

### 확인한 것

| 항목 | 결과 |
|---|---|
| 가져오기 버튼으로 62개가 들어감 | 통과. 「기획 문서 요구사항 62개를 넣었습니다」 |
| 태그별 개수 | 통과. 서버 PRD 14 · 기술 PRD 16 · ASSET 8 · DB 정의서 12 · 불일치 12 |
| 두 번 눌러도 중복되지 않음 | 통과. 「이미 모두 들어 있습니다 (62개)」 |
| 태그별 보기 | 통과. 「불일치」를 누르면 MM-01 ~ MM-12만 보임 |
| 다른 계정에서 보이지 않음 | 이번에 따로 시험하지 않음. 태그가 붙어도 같은 `todos` 표의 행이라, 위 계정 시험에서 확인한 RLS 규칙이 그대로 적용됨 |

62개는 아직 하나도 완료 표시하지 않았습니다. 확인한 항목을 하나씩 체크하면 태그 단추의 「완료/전체」 수로 진행 상황을 볼 수 있습니다.
