#!/usr/bin/env bash
# Runs the Playwright suite inside the Playwright Docker image, so nothing
# Node-related is installed on the host.
#
#   ./scripts/test.sh                 # whole suite
#   ./scripts/test.sh --grep US-005   # extra args go to `playwright test`
#   ./scripts/test.sh --verify-fails  # breaks the video embed in a throwaway
#                                     # copy and checks that the suite goes red
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=mcr.microsoft.com/playwright:v1.63.0-noble
VERIFY=0
ARGS=()
for a in "$@"; do
  if [ "$a" = "--verify-fails" ]; then VERIFY=1; else ARGS+=("$a"); fi
done

# The repo is mounted read-only and copied, so a sabotaged copy can never
# leak back into the working tree.
INNER='set -e
mkdir -p /work && cd /src && tar --exclude=./node_modules --exclude=./dist --exclude=./.git -cf - . | (cd /work && tar xf -)
cd /work
if [ "$VERIFY" = 1 ]; then
  sed -i "s#youtube-nocookie.com/embed/#youtube-nocookie.com/broken/#" src/youtube.ts
  grep -q "broken/" src/youtube.ts
fi
npm ci --no-audit --no-fund --loglevel=error
npx playwright test "$@"'

set +e
docker run --rm --ipc=host -e VERIFY="$VERIFY" \
  -v "$PWD":/src:ro ${OUT_DIR:+-v "$OUT_DIR":/out} "$IMAGE" bash -c "$INNER" bash "${ARGS[@]}"
code=$?
set -e

if [ "$VERIFY" = 1 ]; then
  if [ "$code" -ne 0 ]; then
    echo "verify-fails: OK, the suite went red on a broken embed URL"
    exit 0
  fi
  echo "verify-fails: FAILED, the suite stayed green with a broken embed URL"
  exit 1
fi
exit "$code"
