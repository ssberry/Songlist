#!/bin/sh
# 화면을 고쳐 올리기 전에 돌린다. 열려 있는 모든 기기가 새 번호를 보고 스스로 새로고침한다.
cd "$(dirname "$0")" && v=$(date -u +%Y%m%d%H%M%S) && sed -i "s/^const BUILD='[^']*';/const BUILD='$v';/" index.html && printf %s "$v" > version.txt && echo "$v"
