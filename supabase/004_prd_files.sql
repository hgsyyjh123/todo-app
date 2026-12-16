-- PRD 원본 문서 보기와 검토용 그림 (003 다음에 한 번만)
-- 1) 문서 폴더에 원본 md 를 담는 칸
alter table public.prd_docs
  add column if not exists source_md text;
do $$ begin
  alter table public.prd_docs add constraint prd_docs_source_len check (char_length(source_md) <= 400000);
exception when duplicate_object then null; end $$;

-- 2) 그림 보관함: 공개하지 않음. 그림 한 장 10MB, 그림 종류만.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prd-files', 'prd-files', false, 10485760,
        array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 3) 경로 맨 앞 폴더가 내 사용자 번호인 파일만 조회·올리기·바꾸기·지우기
drop policy if exists "prd-files: 자기 것만 조회" on storage.objects;
create policy "prd-files: 자기 것만 조회" on storage.objects for select to authenticated
  using (bucket_id = 'prd-files' and (storage.foldername(name))[1] = (select auth.uid()::text));
drop policy if exists "prd-files: 자기 것만 올리기" on storage.objects;
create policy "prd-files: 자기 것만 올리기" on storage.objects for insert to authenticated
  with check (bucket_id = 'prd-files' and (storage.foldername(name))[1] = (select auth.uid()::text));
drop policy if exists "prd-files: 자기 것만 바꾸기" on storage.objects;
create policy "prd-files: 자기 것만 바꾸기" on storage.objects for update to authenticated
  using (bucket_id = 'prd-files' and (storage.foldername(name))[1] = (select auth.uid()::text))
  with check (bucket_id = 'prd-files' and (storage.foldername(name))[1] = (select auth.uid()::text));
drop policy if exists "prd-files: 자기 것만 지우기" on storage.objects;
create policy "prd-files: 자기 것만 지우기" on storage.objects for delete to authenticated
  using (bucket_id = 'prd-files' and (storage.foldername(name))[1] = (select auth.uid()::text));

select id, public, file_size_limit from storage.buckets where id = 'prd-files';
