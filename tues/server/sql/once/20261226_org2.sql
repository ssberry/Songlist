-- 12/19 공지의 조직표로 맞춘다(싱어, 아카이브, 재정). 표식이 있으면 다시 적용하지 않는다. 이름은 멤버 순번으로 가리킨다.
with mark as (
  insert into public.tues_docs (kind, id, data) values ('sys', 'once-20261226-org2', '{}') on conflict (kind, id) do nothing returning id
)
update public.tues_docs t set updated_at = now(), data = t.data
  || jsonb_build_object('org', (t.data->'org') || jsonb_build_object(
    '싱어 여', jsonb_build_array(t.data->'members'->12, t.data->'members'->17, t.data->'members'->13, t.data->'members'->8),
    '아카이브', jsonb_build_array(t.data->'members'->15),
    '재정', jsonb_build_array(t.data->'members'->3)))
  || jsonb_build_object('main', (t.data->'main') - (t.data->'members'->>11))
from mark where t.kind = 'base';
