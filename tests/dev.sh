#!/bin/bash
# Local dev server: API + static pages (dist/) + render service, using a copy of a finished data dir.
# Usage: tests/dev.sh <dataDir> [port]   — stop with: kill $(cat /tmp/fn-dev.pids)
set -e; cd "$(dirname "$0")/.."; SRC=${1:-/tmp/fn-e2e4}; PORT=${2:-8790}; D=/tmp/fn-dev-data; rm -rf $D; cp -R $SRC $D
export FN_AI_KEY=$(grep '^SAIG27_AI_KEY=' ~/.saig27-ai.env | cut -d= -f2-); B=$(grep '^SAIG27_AI_BASE_URL=' ~/.saig27-ai.env | cut -d= -f2-); export FN_AI_BASE_URL=${B:-https://llm.markyin.com/v1}; export SAIG27_INSECURE_COOKIE=1
FN_RENDER_PORT=8794 python3 render/render.py > /tmp/fn-dev-render.log 2>&1 & echo $! > /tmp/fn-dev.pids
FN_RENDER_URL=http://127.0.0.1:8794 SAIG27_DB=$D/fn.db SAIG27_STATIC=dist PORT=$PORT node server/app.js > /tmp/fn-dev-api.log 2>&1 & echo $! >> /tmp/fn-dev.pids
sleep 1.5; cat /tmp/fn-dev-api.log
