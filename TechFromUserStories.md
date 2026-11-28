# Technical log by user story

One entry per story ID: what was (or is planned to be) built, and the files involved.
Entries start as **Planned** and become **Built** as work lands.

---

## Test harness (supports every story)

**Built.**
- Playwright 1.63 (`@playwright/test`, dev dependency) runs inside the `mcr.microsoft.com/playwright:v1.63.0-noble` Docker image. Nothing Node-related runs on the host.
- `scripts/test.sh` copies the repo (read-only mount) into the container, runs `npm ci`, builds, serves with `vite preview` and runs the suite. Extra args go to `playwright test`.
- `scripts/test.sh --verify-fails` breaks the YouTube embed URL in the throwaway copy and passes only if the suite goes red. Last run: 3 tests failed as expected.
- `scripts/smoke.sh --target <url>` runs the `@smoke` tests against any deployed copy.
- `scripts/story-coverage.mjs` reports which active stories have an E2E test named after them.
- Tests tagged `@network` talk to YouTube for real and need internet access.
- Files: `playwright.config.ts`, `tests/e2e/helpers.ts`, `tests/e2e/video.spec.ts`, `tests/e2e/topbar.spec.ts`, `tests/unit/youtube.spec.ts`, `scripts/test.sh`, `scripts/smoke.sh`, `scripts/story-coverage.mjs`, `package.json`, `package-lock.json`.
- Supabase-backed testing (local Supabase stack, email/password test users) is still planned for the backlog stories.

## US-005 YouTube video item

**Built.**
- New item type `video` with data `{ title, url, videoId, start }`. `parseYouTubeUrl()` accepts watch, youtu.be, Shorts, embed and live links (with or without `https://`, plus the m. and music. hosts) and reads `t=`/`start=` in seconds or `1h2m3s` form. Lookalike hosts are rejected.
- The tile plays through a `youtube-nocookie.com` embed iframe, with a title strip and an always-visible "Open on YouTube" link.
- Edit mode already sets `pointer-events: none` on item content, which also covers the iframe, so drag and resize work without an extra overlay.
- The edit popup keeps the link as a draft: only a valid link is written to the item, an invalid one shows an error.
- New videos default to 4 slots wide by 5 rows (about 16:9 plus the title strip); `availableSize()` gained optional width/height limits for this.
- Tests: `tests/unit/youtube.spec.ts` (link parsing), `tests/e2e/video.spec.ts` (add, invalid link, fix link, drag in edit mode, real playback).
- Files: `src/youtube.ts` (new), `src/items/VideoItem.tsx` (new), `src/types.ts`, `src/store.tsx`, `src/layout.ts`, `src/components/ItemView.tsx`, `src/components/AddItemModal.tsx`, `src/components/EditItemModal.tsx`, `src/components/Container.tsx`, `src/styles.css`.

## US-007 To-do: reorder outside edit mode, delete only in edit mode

**Planned.**
- Replace HTML5 drag-and-drop (no touch support) with pointer-event reordering from the grip, active only outside edit mode.
- Delete button rendered only in edit mode; a CSS exception lets it receive clicks while the rest of the item content is covered, and it stops pointerdown so it never starts an item move.
- Files: `src/items/TodoItem.tsx`, `src/styles.css`, `tests/e2e/todo.spec.ts` (new).

## US-008 Text size per part of each item

**Planned.**
- Optional `textSizes` map on each item's data, e.g. `{ title: 's', entries: 'l' }`; missing keys mean Medium. Sizes applied as a CSS scale factor (Small 0.85, Medium 1, Large 1.25) so Medium is pixel-identical to today.
- A shared `TextSizeField` (three-button toggle) in the edit popup, one per text part.
- Files: `src/types.ts`, `src/textSize.ts` (new), `src/components/EditItemModal.tsx`, every `src/items/*Item.tsx`, `src/styles.css`, `tests/e2e/text-size.spec.ts` (new).

## US-009 Spreadsheet item

**Planned.**
- New item type `sheet` with data `{ title, sheetId, cols, rows, colWidths, cells: { "A1": "raw text" } }`.
- Formula evaluation through an MIT-licensed Excel-compatible formula parser (library to be confirmed before adding; HyperFormula ruled out as GPL). A small engine module owns the cross-sheet lookup, dependency order, cycle detection (`#CIRC!`) and sheet-ID renames.
- The grid is lazy-loaded so the main bundle doesn't grow for boards without spreadsheets.
- Files (planned): `src/items/SheetItem.tsx` (new), `src/sheet/engine.ts` (new), `src/sheet/refs.ts` (new), `src/components/*` wiring, `src/types.ts`, `src/store.tsx`, `src/components/Container.tsx` (search), `tests/unit/sheet-engine.spec.ts`, `tests/e2e/sheet.spec.ts` (new).

## US-010 Flowchart item

**Planned.**
- New item type `flow` with data `{ title, nodes, edges, viewport }`, rendered with React Flow (`@xyflow/react`, MIT), lazy-loaded.
- Custom node type draws the four shapes in SVG with editable text; custom edge carries the label.
- Wheel zoom limited to Ctrl/Cmd+wheel so the page keeps scrolling over a chart.
- Files (planned): `src/items/FlowItem.tsx` (new), `src/flow/ShapeNode.tsx` (new), `src/flow/LabelEdge.tsx` (new), wiring in `src/components/*`, `src/types.ts`, `src/store.tsx`, `tests/e2e/flow.spec.ts` (new).

## US-011 Undo in to-do lists and notes

**Planned.**
- Shared `useItemHistory` hook: an in-memory stack of past item data per item ID (module-level map, so it survives an item unmounting when switching tabs), capped at 100 entries. Changes within 800ms of each other are grouped into one step so typing undoes in bursts.
- To-do and Notes headers get an ↶ button wired to it; the same history will back the spreadsheet and flowchart undo (US-009, US-010).
- Files: `src/history.ts` (new), `src/items/TodoItem.tsx`, `src/items/NotesItem.tsx`, `src/styles.css`, `tests/e2e/undo.spec.ts` (new).

# Backlog (not started)

## US-001 Sign in with Google

**Planned.**
- `@supabase/supabase-js` client created only when `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set; otherwise the app runs local-only.
- Google OAuth via `supabase.auth.signInWithOAuth({ provider: 'google' })`, redirecting back to the site's base URL (`/` locally, `/helperPage/` on Pages).
- Sign-in UI lives in the burger menu.
- Files: `src/supabase.ts` (new), `src/auth.tsx` (new), `src/components/BurgerMenu.tsx`, `.github/workflows/deploy.yml` (pass the two variables), `supabase/migrations/*.sql` (new).

## US-002 Board syncs between devices

**Planned.**
- Tables `tabs` and `items`, each with `user_id`, `data jsonb`, `updated_at` (set by a database trigger, so device clocks don't matter) and `deleted_at` (soft delete, so stale edits can't bring a deleted row back). RLS: `user_id = auth.uid()`.
- Item order per tab is stored on the tab row.
- The store keeps working on local state; a sync module compares it with the last-synced snapshot, queues changed rows in localStorage, and upserts them after a 2 second pause. On load and on window focus it pulls rows changed since the last pull.
- Per-device settings (`darkMode`, `editMode`, `activeTab`) stay out of the tables.
- Files: `src/sync.ts` (new), `src/store.tsx`, `src/types.ts`, `src/App.tsx` (status indicator), `supabase/migrations/*.sql`.

## US-003 Photo item

**Planned.**
- New item type `photo` with data `{ path, fileName, mimeType, caption }`. The file goes to the private `photos` bucket at `<user_id>/<item_id>/<file name>`, protected by a storage policy on the first path segment.
- Tiles use signed URLs, refreshed when they expire or fail to load.
- Files: `src/items/PhotoItem.tsx` (new), `src/components/AddItemModal.tsx`, `src/components/EditItemModal.tsx`, `src/components/ItemView.tsx`, `src/types.ts`, `src/store.tsx`, `supabase/migrations/*.sql`.

## US-004 Photo viewer

**Planned.**
- Full-screen overlay with pointer-event zoom and pan (wheel, pinch, buttons), no extra library. Download fetches the original and saves it under `fileName`.
- Files: `src/components/PhotoViewer.tsx` (new), `src/styles.css`.

## US-006 Export and Import still work

**Planned.**
- Export downloads each photo and embeds it as base64 in a `photos` section of the JSON. Import accepts files with or without that section, asks before replacing, and uploads embedded photos when signed in.
- Files: `src/components/BurgerMenu.tsx`, `src/store.tsx` (`migrateState`), `src/photoStore.ts` (new).
