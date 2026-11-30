#!/usr/bin/env bash
# Runs the Playwright suite inside the Playwright Docker image, so nothing
# Node-related is installed on the host.
#
#   ./scripts/test.sh                 # whole suite
#   ./scripts/test.sh --grep US-005   # extra args go to `playwright test`
#   ./scripts/test.sh --verify-fails  # breaks features one at a time in a
#                                     # throwaway copy; each must turn its tests red
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=mcr.microsoft.com/playwright:v1.63.0-noble
VERIFY=0
ARGS=()
for a in "$@"; do
  if [ "$a" = "--verify-fails" ]; then VERIFY=1; else ARGS+=("$a"); fi
done

# Each sabotage is: file | sed expression | tests that must go red. They are
# applied one at a time to a throwaway copy inside the container, never to
# the working tree.
SABOTAGE='src/youtube.ts|s#youtube-nocookie.com/embed/#youtube-nocookie.com/broken/#|US-005
src/items/TodoItem.tsx|0,/{editMode \&\& (/s//{true \&\& (/|US-007
src/history.ts|s/const prev = e.past.pop();/const prev = e.past.shift();/|US-011
src/textSize.ts|s/{ s: 0.85, m: 1, l: 1.25 }/{ s: 1, m: 1, l: 1 }/|US-008
src/items/SheetItem.tsx|s/else cells\[k\] = pastedRaw(v);/else cells[k] = v;/|US-009
src/history.ts|s/const settling = !!opts.group \&\& /const settling = /|US-011: a change made straight after
src/items/FlowItem.tsx|s/closest(.\.react-flow__node.)/closest(String.name)/|US-010: dragging from a handle
src/history.ts|s/!!kind \&\& kind === e.lastGroup \&\& /!!kind \&\& /|US-010: undo
src/todo/due.ts|s/now >= at;/now >= at + 864e5;/|US-012: a task turns red
src/todo/due.ts|s/return new Date(y, m, 0).getDate();/return 31;/|US-012: the date picker
src/todo/reminders.ts|s/const mine = keys.filter(k => !(k in fired));/const mine = keys;/|US-013: with two browser tabs
src/todo/ReminderCenter.tsx|s/missed: now - r.at > MISSED_MS/missed: now - r.at > MISSED_MS * 1e9/|US-013: reminders that came due while
src/todo/ReminderCenter.tsx|s/if (document.visibilityState === .visible.) return;//|US-013: once allowed
src/sheet/formulaContext.ts|s/REF_SLOT.test(before) }/REF_SLOT.test(before + "x") }/|US-014: while typing a formula, clicking
src/items/SheetItem.tsx|s/    if (suggestions.length) {/    if (suggestions.length < 0) {/|US-014: typing a function name
src/items/SheetItem.tsx|s/if (fxOpenRef.current) return;//|US-014: the fx button
src/sheet/fill.ts|s/(rAbs ? 0 : dr)/dr/|US-015: formulas fill
src/sheet/fill.ts|s/if (n === 1 \&\& NUMBER.test/if (n === 0 \&\& NUMBER.test/|US-015: dragging the fill handle continues
src/items/SheetItem.tsx|s/bottom - 20) g.scrollTop += 10;/bottom - 20) g.scrollTop += 0;/|US-015: dragging near the edge
src/flow/ShapeNode.tsx|s/const value = draft ?? data.text;/const value = draft ?? '';/|US-010: editing a shape again
src/exportImport.ts|s/return { version: 1, tabs,/return { ...state, version: 1, tabs,/|US-020: export the chosen tabs
src/exportImport.ts|s/const title = freeTitle(t.title, taken);/const title = t.title;/|US-021: import adds the chosen tabs
src/exportImport.ts|s/if (past.length) await claim(/if (false) await claim(/|US-021: imported due dates
src/components/TransferModals.tsx|s/onClick={() => setConfirming(true)}/onClick={onRestore}/|US-021: restore replaces'

COPY='mkdir -p /work && cd /src && tar --exclude=./node_modules --exclude=./dist --exclude=./.git -cf - . | (cd /work && tar xf -) && cd /work'

if [ "$VERIFY" = 1 ]; then
  failed=0
  while IFS='|' read -r file expr grep_for; do
    set +e
    docker run --rm --ipc=host -v "$PWD":/src:ro "$IMAGE" bash -c "
      set -e
      $COPY
      before=\$(md5sum $file)
      sed -i '$expr' $file
      [ \"\$before\" != \"\$(md5sum $file)\" ] || { echo 'sabotage did not change $file'; exit 99; }
      npm ci --no-audit --no-fund --loglevel=error
      npx playwright test --grep '$grep_for' --reporter=line" > /tmp/verify-$$.log 2>&1
    rc=$?
    set -e
    summary=$(grep -E "[0-9]+ (passed|failed)" /tmp/verify-$$.log | tr "\n" " " || true)
    if [ "$rc" -eq 99 ]; then
      echo "verify-fails: BROKEN SABOTAGE for $file (sed matched nothing)"; failed=1
    elif grep -q "webServer was not able to start" /tmp/verify-$$.log; then
      # A sabotage that stops the build turns everything red without testing anything.
      echo "verify-fails: BROKEN SABOTAGE for $file (the app no longer builds)"; failed=1
    elif [ "$rc" -ne 0 ]; then
      echo "verify-fails: OK   $grep_for went red when $file was broken ($summary)"
    else
      echo "verify-fails: FAIL $grep_for stayed green when $file was broken ($summary)"; failed=1
    fi
  done <<< "$SABOTAGE"
  rm -f /tmp/verify-$$.log
  exit "$failed"
fi

set +e
docker run --rm --ipc=host -v "$PWD":/src:ro ${OUT_DIR:+-v "$OUT_DIR":/out} "$IMAGE" \
  bash -c "$COPY && npm ci --no-audit --no-fund --loglevel=error && npx playwright test \"\$@\"" bash "${ARGS[@]}"
code=$?
set -e
exit "$code"
