#!/usr/bin/env bash
# Smoke suite for any deployed copy of the site.
#   ./scripts/smoke.sh --target https://perpaterb.github.io/helperPage/
set -euo pipefail
cd "$(dirname "$0")/.."

TARGET=""
while [ $# -gt 0 ]; do
  case "$1" in
    --target) TARGET="$2"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
[ -n "$TARGET" ] || { echo "usage: $0 --target <url>" >&2; exit 2; }
case "$TARGET" in */) ;; *) TARGET="$TARGET/" ;; esac

docker run --rm --ipc=host -e BASE_URL="$TARGET" -v "$PWD":/src:ro \
  mcr.microsoft.com/playwright:v1.63.0-noble bash -c '
set -e
mkdir -p /work && cd /src && tar --exclude=./node_modules --exclude=./dist --exclude=./.git -cf - . | (cd /work && tar xf -)
cd /work && npm ci --no-audit --no-fund --loglevel=error
npx playwright test --grep @smoke'
