#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 scripts/build.py
node --check src/core.js
node --check src/model.js
node --check src/ui.js
node --test tests/*.test.cjs
