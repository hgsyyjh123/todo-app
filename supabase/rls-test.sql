-- RLS 확인용 (SQL Editor 에서 실행)
-- SQL Editor 는 관리자(postgres)로 돌기 때문에 평소엔 RLS를 건너뛴다.
-- 아래처럼 "B 사용자인 척" 역할을 바꿔야 RLS가 실제로 적용된다.
-- 각 블록 끝에 rollback 이 있어서 실제 데이터는 바뀌지 않는다.
--
-- 사용법
--   1. <B의 UUID>, <A의 UUID> 를 Authentication > Users 에서 복사해 모두 바꾼다.
--   2. SQL Editor 는 마지막 문장의 결과만 보여 주므로,
--      블록 하나(begin ~ rollback)를 드래그해 선택하고 Run 하는 식으로 하나씩 실행한다.

-- ① B로 조회 → A의 할 일은 하나도 나오지 않아야 한다
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"<B의 UUID>","role":"authenticated"}', true);
select id, user_id, title from public.todos;
rollback;

-- ② B로 A의 할 일 삭제 시도 → 결과가 0행(아무것도 안 지워짐)이어야 한다
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"<B의 UUID>","role":"authenticated"}', true);
delete from public.todos where user_id = '<A의 UUID>' returning id, title;
rollback;

-- ③ B가 A 소유인 척 추가 시도 → "new row violates row-level security policy" 오류가 나야 한다
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"<B의 UUID>","role":"authenticated"}', true);
insert into public.todos (title, user_id) values ('가짜', '<A의 UUID>') returning id;
rollback;
