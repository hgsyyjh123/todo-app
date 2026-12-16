-- Todo 앱: 표와 RLS 정책
-- Supabase 대시보드 > SQL Editor 에 붙여 넣고 Run 하세요. (한 번만 실행)
-- 그다음 003_prd_docs.sql 도 실행하세요 (문서 폴더 · 검토/미결 · 주석).

-- 1) 표
create table if not exists public.todos (
  id         bigint generated always as identity primary key,
  user_id    uuid        not null default auth.uid()
                         references auth.users (id) on delete cascade,
  title      text        not null check (char_length(title) between 1 and 200),
  is_done    boolean     not null default false,
  due_date   date,
  tag        text        check (tag in ('서버 PRD', '기술 PRD', 'ASSET', 'DB 정의서', '불일치')),
  created_at timestamptz not null default now()
);

create index if not exists todos_user_id_idx on public.todos (user_id);
create index if not exists todos_user_tag_idx on public.todos (user_id, tag);

-- 2) RLS 켜기: 정책에 맞지 않는 행은 보이지도, 바뀌지도 않는다
alter table public.todos enable row level security;

-- 로그인하지 않은 요청(anon)은 이 표를 아예 못 쓰게 권한도 뺀다
revoke all on table public.todos from anon;
grant select, insert, update, delete on table public.todos to authenticated;

-- 3) 정책: 로그인한 사용자는 자기 할 일만 조회·추가·수정·삭제
drop policy if exists "todos: 자기 것만 조회" on public.todos;
create policy "todos: 자기 것만 조회"
  on public.todos for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "todos: 자기 것만 추가" on public.todos;
create policy "todos: 자기 것만 추가"
  on public.todos for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "todos: 자기 것만 수정" on public.todos;
create policy "todos: 자기 것만 수정"
  on public.todos for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "todos: 자기 것만 삭제" on public.todos;
create policy "todos: 자기 것만 삭제"
  on public.todos for delete
  to authenticated
  using ((select auth.uid()) = user_id);
