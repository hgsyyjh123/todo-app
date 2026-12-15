-- 할 일에 「어느 문서에서 나왔는지」 태그 칸을 더한다. (schema.sql 을 이미 실행한 프로젝트용, 한 번만)
-- RLS 정책은 행 단위라 그대로 적용된다. 태그가 없는 보통 할 일은 null.
alter table public.todos
  add column if not exists tag text
  check (tag in ('서버 PRD', '기술 PRD', 'ASSET', 'DB 정의서', '불일치'));

create index if not exists todos_user_tag_idx on public.todos (user_id, tag);
