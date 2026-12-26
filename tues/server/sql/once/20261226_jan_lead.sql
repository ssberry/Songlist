-- 2027년 1월 네 번의 예배인도자와 설교를 화요모임 책임자로 채운다. 한 번만 들어간다(같은 id가 있으면 건너뜀).
-- 이름은 여기 적지 않고 표에 있는 값을 쓴다.
insert into public.tues_docs (kind, id, data)
select 'update', 'once-20261226-lead-' || d, jsonb_build_object(
  'date', d, 'field', 'lineup', 'src', 'form', 'by', '관리자',
  'value', jsonb_build_object('roles', jsonb_build_object('예배인도자', b.data->'lead', '설교', b.data->'lead')),
  'change', '예배인도자: ' || (b.data->'lead'->>0) || ', 설교: ' || (b.data->'lead'->>0),
  'ts', floor(extract(epoch from now()) * 1000), 'at', to_char(now() at time zone 'Asia/Seoul', 'FMMM/FMDD HH24:MI'))
from public.tues_docs b, unnest(array['2027-01-05','2027-01-12','2027-01-19','2027-01-26']) d
where b.kind = 'base'
on conflict (kind, id) do nothing;
