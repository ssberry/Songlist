#!/bin/bash
# 새 작업 공간에서 '카톡 콘티 → 보관함' 도구를 다시 차린다.
# 전제: 이 저장소가 /home/claude/songlist 에 있다 (없으면 경로만 맞춰 복사).
set -e
mkdir -p /home/claude/kit /home/claude/work /home/claude/demo/fonts /home/claude/conti-editor
cp /home/claude/songlist/tools/kit/*.py /home/claude/songlist/tools/kit/*.md /home/claude/songlist/tools/kit/push.sh /home/claude/kit/
cp /home/claude/songlist/index.html /home/claude/conti-editor/index.html
cp /home/claude/songlist/tools/kit/mk.py /home/claude/demo/mk.py
cd /tmp && for p in "@fontsource/anton@5.3.1:fontsource-anton-5.3.1" "@fontsource/black-han-sans@5.3.1:fontsource-black-han-sans-5.3.1" "jspdf@2.5.1:jspdf"; do
  pkg=${p%%:*}; dir=${p##*:}; rm -rf package; npm pack "$pkg" >/dev/null 2>&1; tar xzf $(ls -t *.tgz | head -1); rm -rf /home/claude/demo/fonts/$dir; mv package /home/claude/demo/fonts/$dir; done
pip install --break-system-packages -q playwright pillow numpy cryptography 2>/dev/null || true
cd /home/claude/demo && python3 mk.py && grep -c "fn:{paint" index.html
echo "준비 끝. 지침은 /home/claude/kit/AGENT.md, 묶음 넣기는 kit/merge.py --make N 다음 kit/push.sh"
