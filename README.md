# 콘티 악보 편집기

화요모임팀 콘티 악보 도구. 악보 이미지에 송폼·구간·세션을 표기하고, 리드시트를 조옮김해 JPG/PDF로 저장한다.

- 주소: https://ssberry.github.io/Songlist/
- 이 저장소에는 코드만 둔다. 악보, 가사, API 키는 넣지 않는다.
- 자동 분석은 "팀 암호"를 넣은 사람만 쓴다. 페이지는 악보 조각을 분석 서버(Supabase 함수 `conti-analyze`)로 보내고, 서버가 암호를 확인한 뒤 Anthropic에 대신 묻는다. API 키는 서버에만 있다.

## 분석 서버 설정 (한 번만)

저장소 Settings → Secrets and variables → Actions에 세 개를 넣고, Actions 탭에서 "분석 서버 배포"를 실행한다.

- `SUPABASE_ACCESS_TOKEN`: supabase.com → Account → Access Tokens에서 만든 토큰
- `ANTHROPIC_API_KEY`: Claude Console에서 만든 이 용도 전용 키(월 한도를 건 워크스페이스)
- `TEAM_PASS`: 팀원에게 알려 줄 암호(4자 이상)

암호나 키를 바꾸면 Secrets를 고치고 "분석 서버 배포"를 다시 실행한다.
