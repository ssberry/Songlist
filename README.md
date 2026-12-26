# 송폼에디터

화요모임팀 콘티 악보 도구. 악보 이미지에 송폼·구간·세션을 표기하고, 리드시트를 조옮김해 JPG/PDF로 저장한다.

- 주소: https://ssberry.github.io/Songlist/
- 이 저장소에는 코드만 둔다. 악보, 가사, API 키는 넣지 않는다.
- 웹 주소는 처음 열 때 팀 암호를 묻는다. 맞으면 그 기기에 기억하고 다시 묻지 않는다. 페이지 자체는 공개 코드라 이 잠금은 가림막이고, 실제로 막는 것은 분석 서버의 암호 확인이다. 페이지는 악보 조각을 분석 서버(Supabase 함수 `conti-analyze`)로 보내고, 서버가 암호를 확인한 뒤 Anthropic에 대신 묻는다. API 키는 서버에만 있다.

- 보관함: "보관함에 저장"을 누르거나 JPG·PDF로 저장하면 곡의 편집 상태와 악보 이미지가 찬양DB Supabase의 비공개 표 `conti_songs`와 비공개 저장소 `conti`에 남는다. "보관함 열기"로 다시 불러와 반복·송폼만 고쳐 다시 저장한다. 표는 TuesWorship 저장소 `supabase/migrations/030_conti_songs.sql`이 만든다.

## 분석 서버 설정 (한 번만)

저장소 Settings → Secrets and variables → Actions에 세 개를 넣고, Actions 탭에서 "분석 서버 배포"를 실행한다.

- `SUPABASE_ACCESS_TOKEN`: supabase.com → Account → Access Tokens에서 만든 토큰
- `ANTHROPIC_API_KEY`: Claude Console에서 만든 이 용도 전용 키(월 한도를 건 워크스페이스)
- `TEAM_PASS`: 팀원에게 알려 줄 암호(4자 이상)
- `GEMINI_API_KEY` (선택): 유튜브 링크로 송폼을 읽을 때 쓴다. Google AI Studio(aistudio.google.com)에서 만든 키. 없으면 그 기능만 꺼진다

암호나 키를 바꾸면 Secrets를 고치고 "분석 서버 배포"를 다시 실행한다.

## 보관함에 넣기 (Claude가 분석한 곡)

Claude가 대화에서 분석한 곡은 `import/` 폴더에 암호화된 묶음(`.bin`)으로 올라오고, Actions "보관함에 넣기"가 Secrets로 풀어 보관함에 넣는다. 악보는 암호화된 상태로만 저장소를 거치며, 넣은 뒤 묶음은 지운다. 같은 제목이 이미 있으면 편집 상태만 바꾼다.

## 일정 보드 (`tues/`)

화요모임 일정 보드: https://ssberry.github.io/Songlist/tues/

- `tues/index.html`: 화면 전부. 이름과 일정은 들어 있지 않고, 팀 암호를 확인한 서버가 내려준다.
- 화면을 고치면 올리기 전에 `tues/bump.sh`를 돌린다. 열려 있는 기기가 1분 안에 스스로 새로고침한다.
- `tues/server/`: 서버(Supabase Edge Function `tues-board`)와 표 만들기 SQL. 이 폴더를 고쳐 올리면 "일정 보드 서버 배포" 작업이 돈다.
- 자료는 표 `tues_docs`와 비공개 저장소 `tues`에만 있다. 팀 암호는 송폼에디터와 같은 `TEAM_PASS`를 쓴다.
