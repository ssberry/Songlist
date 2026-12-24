#!/bin/bash
# work/pack.json 을 암호화해 넣기 통로로 올리고, 결과를 확인한 뒤 묶음 파일을 지운다
set -e
cd /home/claude/songlist && git pull -q origin main
PK=$(gh run view 51509759570 -R ssberry/Songlist --log 2>&1 | grep -o "CONTI_PUBKEY=[A-Za-z0-9+/=]*" | head -1 | cut -d= -f2-); [ ${#PK} -eq 44 ] || { echo "no pubkey"; exit 1; }
N=pack-$(date +%Y%m%d-%H%M%S).bin
mkdir -p import && python3 tools/import_pack.py seal "$PK" /home/claude/work/pack.json import/$N
git add import && git commit -qm "보관함에 넣을 묶음(암호화)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011aEhURoVZmpqcUz66cSFVQ" && git -c push.negotiate=true push -q origin main
SHA=$(git rev-parse HEAD); sleep 30
for i in $(seq 1 30); do R=$(gh run list -R ssberry/Songlist -w import.yml -L 5 --json databaseId,status,conclusion,headSha -q ".[]|select(.headSha==\"$SHA\")|\"\(.databaseId) \(.status) \(.conclusion)\""); case "$R" in *completed*) break;; esac; sleep 10; done
echo "RUN $R"; gh run view ${R%% *} -R ssberry/Songlist --log 2>&1 | grep -o "##\[notice\].*\|##\[error\].*" > /home/claude/work/push.log || true
cat /home/claude/work/push.log | cut -c1-90
git rm -q import/$N && git commit -qm "넣은 묶음 지움

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011aEhURoVZmpqcUz66cSFVQ" && git -c push.negotiate=true push -q origin main
case "$R" in *success*) python3 - <<'P'
import json,os
p='/home/claude/work/pushed.json'; d=json.load(open(p)) if os.path.exists(p) else {}
log=open('/home/claude/work/push.log',encoding='utf-8').read()
for r in json.load(open('/home/claude/work/pack.list.json')):
    if r['db'] in log: d[r['db']]={'id':r['id'],'file':r['file']}
json.dump(d,open(p,'w'),ensure_ascii=False,indent=0); print('넣은 곡 누계',len(d))
P
;; *) echo "FAILED";; esac
