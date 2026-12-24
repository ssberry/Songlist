# 카톡 콘티 악보 → 송폼에디터 보관함 (작업 도구)

팀이 카톡에 올린 콘티 악보(BPM과 송폼 줄이 적힌 이미지)에서 옛 송폼 줄만 지우고
편집기의 송폼 줄로 다시 써서 보관함에 넣는 데 쓴 도구다. 악보나 가사는 이 폴더에 없다.

- `setup.sh` 새 작업 공간에서 환경 차리기 (시험용 편집기 = 저장소의 index.html + 작업 함수 열기)
- `kit.py` `grid`(실제 픽셀 눈금 이미지), `build`(spec → 편집기 상태·결과 이미지)
- `AGENT.md` 하위 작업자 지침
- `worklist.py` `assign.py` `inject.py` 드라이브 목록에서 곡별 작업 목록 만들기
- `merge.py` `push.sh` 결과를 묶어 `tools/import_pack.py` 통로로 보관함에 넣기
