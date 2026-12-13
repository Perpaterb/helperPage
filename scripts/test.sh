#!/usr/bin/env bash
# Runs the Playwright suite inside the Playwright Docker image, so nothing
# Node-related is installed on the host.
#
#   ./scripts/test.sh                 # whole suite
#   ./scripts/test.sh --grep US-005   # extra args go to `playwright test`
#   ./scripts/test.sh --verify-fails  # breaks features one at a time in a
#                                     # throwaway copy; each must turn its tests red
#   VERIFY_ONLY=US-022 ./scripts/test.sh --verify-fails   # only sabotages whose
#                                     # line contains this text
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
src/components/TransferModals.tsx|s/onClick={() => setConfirming(true)}/onClick={onRestore}/|US-021: restore replaces
src/sync/engine.ts|s/if (mine != null) changes.push({ key, json: null });/if (mine == null) changes.push({ key, json: null });/|US-018: a deleted tab stays deleted
src/sync/engine.ts|s/} else if (myHash !== (snapHash ?? GONE)/} else if (myHash === GONE + GONE \&\& myHash !== (snapHash ?? GONE)/|US-018: the same item changed
src/sync/engine.ts|s/data: await encryptRow(keys, id, /data: btoa(/|US-018: the database holds only encrypted
src/sync/SyncCenter.tsx|s/if (wrong !== undefined) {/if (wrong === -1) {/|US-016: turning on sync
src/sync/SyncCenter.tsx|s/history.replaceState(/console.debug(/|US-017: the link and QR code
src/todo/ReminderCenter.tsx|s/fire.current();/void 0;/|US-022: a reminder that goes off opens
src/todo/ReminderCenter.tsx|s/useState<Stored>(readAlerts)/useState<Stored>({})/|US-022: every reminder that went off
src/todo/ReminderCenter.tsx|s/if (e.key === ALERTS_KEY)/if (e.key === ALERTS_KEY + 1)/|US-013: with two browser tabs
src/todo/agenda.ts|s/siblings.indexOf(r) + 1/siblings.length/|US-022: every reminder that went off
src/todo/TopBarAlerts.tsx|s/contains(e.target as Node)) setOpen(null)/contains(e.target as Node)) void 0/|US-022: a reminder going off never takes
src/todo/TopBarAlerts.tsx|s/aria-label="Reminders list"/aria-label="Reminders list" tabIndex={-1} ref={el => el?.focus()}/|US-022: a reminder going off never takes
src/todo/TopBarAlerts.tsx|s/const overdue = due.filter(/const overdue = due.slice(1).filter(/|US-023: every task
src/todo/agenda.ts|s/(7 - n.getDay()) % 7/(6 - n.getDay() + 7) % 7/|US-023: 
src/App.tsx|s/dispatch({ type: .SET_ACTIVE_TAB., id: tab.id })/void 0/|US-023: clicking a row
src/sync/SyncCenter.tsx|s/await deleteVault(cfg!, old.vaultId, old.writeToken);/await [cfg, old.vaultId, old.writeToken];/|US-019: change code
src/sync/crypto.ts|s/if ((await checksum6(bytes)) !== check)/if (false)/|US-025: joining checks
src/sync/rows.ts|s/if (tab \&\& shared.has(tab)) {/if (false) {/|US-027: the board code brings
src/sync/engine.ts|s/export const FAST_POLL_MS = 3000;/export const FAST_POLL_MS = 30000;/|US-026: changes show for the other person
src/exportImport.ts|s/.map(({ share: _share, ...t }) => t);/;/|US-027: export saves
src/sheet/scope.ts|s/if (scope !== OWN) return sheets.filter(i => tabOfItem(state, i) === scope);//|US-026: formulas in a shared tab
src/sync/ShareTab.tsx|s/      history.replaceState(null, .., location.pathname + location.search);//|US-025: a share link
src/sync/ShareTab.tsx|s/await markMoved(cfg, oldKeys);/void oldKeys;/|US-028: changing the code'
# A local stand-in for the Supabase project, for the sync tests (US-016 to
# US-019): Postgres with the real migration files, PostgREST (what Supabase's
# Data API runs on) and a gateway that checks the API key as Supabase does.
NET="helperpage-test-$$"
TEST_KEY=sb_publishable_localtestkey
stop_stack() {
  docker rm -f "$NET-db" "$NET-rest" "$NET-gw" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
start_stack() {
  trap stop_stack EXIT
  docker network create "$NET" >/dev/null
  local mounts=(-v "$PWD/tests/supabase/00-roles.sql:/docker-entrypoint-initdb.d/00-roles.sql:ro")
  for f in supabase/migrations/*.sql; do
    mounts+=(-v "$PWD/$f:/docker-entrypoint-initdb.d/10-$(basename "$f"):ro")
  done
  docker run -d --name "$NET-db" --network "$NET" --network-alias db -e POSTGRES_PASSWORD=postgres \
    "${mounts[@]}" postgres:16.6-alpine >/dev/null
  # Only listens on TCP once the init scripts (the migrations) have run.
  for _ in $(seq 1 60); do
    docker exec "$NET-db" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break
    sleep 1
  done
  if ! docker exec "$NET-db" psql -U postgres -tAc "select 1 from pg_proc where proname = 'hp_save'" | grep -q 1; then
    echo "test stack: the migrations did not apply" >&2
    docker logs "$NET-db" 2>&1 | tail -20 >&2
    exit 1
  fi
  docker run -d --name "$NET-rest" --network "$NET" --network-alias rest \
    -e PGRST_DB_URI=postgres://authenticator:authenticator@db:5432/postgres \
    -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon postgrest/postgrest:v12.2.3 >/dev/null
  docker run -d --name "$NET-gw" --network "$NET" --network-alias gateway \
    -v "$PWD/tests/supabase/gateway.conf:/etc/nginx/conf.d/default.conf:ro" nginx:1.27.3-alpine >/dev/null
}
STACK_ENV=(--network "$NET" -e VITE_SUPABASE_URL=http://gateway:54321 -e VITE_SUPABASE_PUBLISHABLE_KEY=$TEST_KEY
  -e SYNC_DB_URL=postgres://postgres:postgres@db:5432/postgres)
start_stack

COPY='mkdir -p /work && cd /src && tar --exclude=./node_modules --exclude=./dist --exclude=./.git -cf - . | (cd /work && tar xf -) && cd /work'

if [ "$VERIFY" = 1 ]; then
  failed=0
  while IFS='|' read -r file expr grep_for; do
    if [ -n "${VERIFY_ONLY:-}" ] && [[ "$file|$expr|$grep_for" != *"$VERIFY_ONLY"* ]]; then continue; fi
    set +e
    docker run --rm --ipc=host "${STACK_ENV[@]}" -v "$PWD":/src:ro "$IMAGE" bash -c "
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
docker run --rm --ipc=host "${STACK_ENV[@]}" -v "$PWD":/src:ro ${OUT_DIR:+-v "$OUT_DIR":/out} "$IMAGE" \
  bash -c "$COPY && npm ci --no-audit --no-fund --loglevel=error && npx playwright test \"\$@\"" bash "${ARGS[@]}"
code=$?
set -e
exit "$code"
