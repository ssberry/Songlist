-- 화요모임 일정 보드 저장소. 여러 번 돌려도 같은 결과다.
-- 읽기·쓰기는 Edge Function tues-board가 팀 암호를 확인한 뒤 서비스 키로만 한다. 공개 키로는 막는다.
create table if not exists public.tues_docs (
  kind text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (kind, id)
);
alter table public.tues_docs enable row level security;
revoke all on public.tues_docs from anon, authenticated;
grant select, insert, update, delete on public.tues_docs to service_role;

insert into storage.buckets (id, name, public) values ('tues', 'tues', false) on conflict (id) do nothing;
notify pgrst, 'reload schema';
