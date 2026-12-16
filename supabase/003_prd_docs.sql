-- PRD 문서 폴더 · 항목 종류(검토/미결) · 주석 (이미 schema.sql 을 실행한 프로젝트용, 한 번만)
-- 지금 있는 할 일은 지우지 않는다. 예전 태그(서버 PRD 등)는 같은 이름의 폴더로 옮긴다.

-- 1) 문서(폴더) 표
create table if not exists public.prd_docs (
  id         bigint generated always as identity primary key,
  user_id    uuid        not null default auth.uid()
                         references auth.users (id) on delete cascade,
  title      text        not null check (char_length(title) between 1 and 100),
  file_name  text        check (char_length(file_name) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, title),
  unique (id, user_id)            -- 아래 할 일 → 문서 연결이 「같은 주인」끼리만 되게
);

alter table public.prd_docs enable row level security;
revoke all on table public.prd_docs from anon;
grant select, insert, update, delete on table public.prd_docs to authenticated;

drop policy if exists "prd_docs: 자기 것만 조회" on public.prd_docs;
create policy "prd_docs: 자기 것만 조회" on public.prd_docs for select
  to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "prd_docs: 자기 것만 추가" on public.prd_docs;
create policy "prd_docs: 자기 것만 추가" on public.prd_docs for insert
  to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "prd_docs: 자기 것만 수정" on public.prd_docs;
create policy "prd_docs: 자기 것만 수정" on public.prd_docs for update
  to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "prd_docs: 자기 것만 삭제" on public.prd_docs;
create policy "prd_docs: 자기 것만 삭제" on public.prd_docs for delete
  to authenticated using ((select auth.uid()) = user_id);

-- 2) 할 일에 칸 더하기
alter table public.todos
  add column if not exists doc_id  bigint,
  add column if not exists kind    text not null default 'task',
  add column if not exists code    text,
  add column if not exists note    text,
  add column if not exists section text;

do $$ begin
  alter table public.todos add constraint todos_kind_check check (kind in ('task', 'review', 'pending'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.todos add constraint todos_code_len check (char_length(code) <= 20);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.todos add constraint todos_note_len check (char_length(note) <= 1000);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.todos add constraint todos_section_len check (char_length(section) <= 100);
exception when duplicate_object then null; end $$;
-- 남의 문서에 내 할 일을 붙일 수 없게: (문서 번호, 주인) 둘 다 맞아야 연결된다. 문서를 지우면 항목도 지워진다.
do $$ begin
  alter table public.todos add constraint todos_doc_fk
    foreign key (doc_id, user_id) references public.prd_docs (id, user_id) on delete cascade;
exception when duplicate_object then null; end $$;

create index if not exists todos_user_doc_idx on public.todos (user_id, doc_id);

-- 3) 예전 태그(하얀감염 요구사항 62개)를 문서 폴더로 옮기기
--    폴더 이름은 prd-checklist/하얀감염/*.md 의 제목과 같게 해서, 그 파일을 다시 올리면 같은 폴더에 합쳐진다.
--    불일치 항목은 「[서버 PRD ↔ DB 정의서] …」의 앞쪽 문서 폴더에 미결로 들어간다.
create temp table tag_map (tag text primary key, title text not null);
insert into tag_map values
  ('서버 PRD',  '하얀감염 서버 PRD v0.2'),
  ('기술 PRD',  '하얀감염 기술 PRD v0.2'),
  ('ASSET',     '하얀감염 ASSET 초안 v0.1'),
  ('DB 정의서', '하얀감염 DB 정의서 v0.1');

create temp table old_rows as
select t.id, t.user_id,
       case when t.tag = '불일치'
            then trim(split_part(substring(t.title from '\[([^\]]*)\]'), '↔', 1))
            else t.tag end as src
from public.todos t
where t.tag is not null and t.doc_id is null;

insert into public.prd_docs (user_id, title)
select distinct o.user_id, m.title from old_rows o join tag_map m on m.tag = o.src
on conflict (user_id, title) do nothing;

update public.todos t
set doc_id  = d.id,
    kind    = case when t.tag = '불일치' then 'pending' else 'review' end,
    section = case when t.tag = '불일치' then '미결 사항 (검토 필요)' else '확인할 것' end,
    code    = substring(t.title from '^([A-Z]{2}-\d{2}) '),
    title   = case when t.title ~ '^[A-Z]{2}-\d{2} ' then substr(t.title, 7) else t.title end
from old_rows o
join tag_map m on m.tag = o.src
join public.prd_docs d on d.user_id = o.user_id and d.title = m.title
where t.id = o.id;

drop table old_rows;
drop table tag_map;
