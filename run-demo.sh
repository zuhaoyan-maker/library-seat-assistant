#!/bin/bash
# 期末演示启动脚本（参数已经调好，直接跑）
cd "$(dirname "$0")" || exit 1
VIDEO="${1:-$HOME/Movies/seat-demo/room.mp4}"

if [ ! -f "$VIDEO" ]; then
  echo "找不到视频：$VIDEO"
  echo "用法：./run-demo.sh [视频路径]"
  exit 1
fi

exec python3 run.py \
  --source "$VIDEO" \
  --fast \
  --person 0.28 \
  --belonging 0.14
