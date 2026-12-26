-- 조직표를 12/15 공지 기준으로 바꾼다. 표식(sys)이 있으면 다시 적용하지 않는다.
-- 이름은 여기 적지 않고 멤버 목록의 순번으로 가리킨다.
with mark as (
  insert into public.tues_docs (kind, id, data) values ('sys', 'once-20261226-org', '{}') on conflict (kind, id) do nothing returning id
), b as (select data, data->'members' m from public.tues_docs where kind = 'base'),
src(grp, key, idx) as (values
  ('org','음향',array[20,27,14]), ('org','PPT',array[21,22]), ('org','조명',array[21,22]),
  ('org','영상촬영',array[23,19]), ('org','사진촬영',array[19,23]), ('org','영상송출',array[23,19]),
  ('org','행정',array[18,24]), ('org','안내',array[18,24]), ('org','주차',array[25,26]), ('org','시설',array[25,26]),
  ('org','아카이브',array[15,1]), ('org','재정',array[3,4]), ('org','SNS',array[22]),
  ('leads','찬양팀',array[3]), ('leads','행정팀',array[18]), ('leads','엔지니어 & 촬영팀',array[19]),
  ('leads','스탭 & 홍보팀',array[18]), ('leads','중보기도팀',array[11]),
  ('pray','list',array[11,4,18,5,13,24,0])),
r as (select grp, key, (select jsonb_agg(b.m->i order by o) from b, unnest(idx) with ordinality u(i,o)) v from src),
-- 행정팀 안에서만 겸임하는 사람은 괄호를 치지 않는다
mains(i, roles) as (values
  (19,'["영상촬영","사진촬영","영상송출"]'::jsonb), (23,'["영상촬영","사진촬영","영상송출"]'), (21,'["PPT","조명"]'), (22,'["PPT","조명","SNS"]'),
  (18,'["행정","안내"]'), (24,'["행정","안내"]'), (25,'["주차","시설"]'), (26,'["주차","시설"]'), (3,'["찬양인도자"]'), (4,'["찬양인도자"]'))
update public.tues_docs t set updated_at = now(), data = t.data
  || jsonb_build_object('org', (t.data->'org') || (select jsonb_object_agg(key, v) from r where grp = 'org'))
  || jsonb_build_object('leads', (select jsonb_object_agg(key, v) from r where grp = 'leads'))
  || jsonb_build_object('pray', (select v from r where grp = 'pray'))
  || jsonb_build_object('main', (t.data->'main') || (select jsonb_object_agg(b.m->>i, roles) from b, mains))
from mark where t.kind = 'base';
