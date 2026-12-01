# Technical log by user story

One entry per story ID: what was (or is planned to be) built, and the files involved.
Entries start as **Planned** and become **Built** as work lands.

---

## Test harness (supports every story)

**Built.**
- Playwright 1.63 (`@playwright/test`, dev dependency) runs inside the `mcr.microsoft.com/playwright:v1.63.0-noble` Docker image. Nothing Node-related runs on the host.
- `scripts/test.sh` copies the repo (read-only mount) into the container, runs `npm ci`, builds, serves with `vite preview` and runs the suite. Extra args go to `playwright test`.
- `scripts/test.sh --verify-fails` applies each sabotage in its list (video embed URL, to-do delete shown outside edit mode, undo popping the wrong end, text size scales flattened, pasted text stored as typed, undo settling applied to every change) to a throwaway copy, one at a time, and passes only if that story's tests go red. Last run of the six sync sabotages (30 Nov 2026, on `feat/e2e-sync`): all turned their test red (a pulled delete ignored, a pulled row overwriting an unsent local change, rows uploaded unencrypted, a wrong typed-back word accepted, the code left in the address bar, the old vault kept after a code change). The first versions of five of them stopped the app compiling and were reported as broken sabotages, then rewritten. Before that, the four new US-020 and US-021 sabotages (30 Nov 2026, on `feat/tab-export`): all four turned their test red (settings leaking into the export, clashing tab names kept, past reminders not settled, Restore without confirmation). Full run before that (29 Nov 2026, on `feat/sheet-fill`): all 19 sabotages turned their story red, including US-014 (no reference slots, suggestion keys ignored, fx guard removed) and US-015 (`$` ignored when shifting, single number counted up, no edge scrolling). The first US-014 fx sabotage (dropping the guard that keeps the edit open while the fx search box has focus) stayed green, because the fallback path gave the same final text; the test now checks nothing is saved while the list is open and that the function goes in at the caret mid-formula. Earlier, all 13 sabotages turned their story red, including US-012 (overdue shifted a day, every month 31 days), US-013 (fired record ignored across tabs, missed never flagged, notification sent while in view). A sabotage whose pattern matches nothing is reported as broken rather than silently passing.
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

**Built.**
- HTML5 drag-and-drop replaced with pointer-event reordering from the ⠿ handle (pointer capture, `touch-action: none`), so mouse and touch both work. Only rendered outside edit mode. The drop point comes from row midpoints; a line shows where the task will land.
- Dragging near the top or bottom of the list scrolls it.
- The × button is only rendered in edit mode. A CSS exception (`.item-content.blocked .todo-del`) lets it take clicks while the rest of the content is covered, and it stops `pointerdown` so it never starts an item move. Checkboxes are disabled in edit mode.
- Fixed a layout bug found by the tests: the list had no `min-height: 0`, so a long list ran under the add box instead of scrolling, and its last tasks couldn't be clicked.
- Tests: `tests/e2e/todo.spec.ts` (mouse reorder, touch reorder via CDP touch events, edit-mode delete without moving the item, edit-mode drag moves the item, tick and add, long list scrolling and drag-to-top).
- Files: `src/items/TodoItem.tsx`, `src/components/ItemView.tsx`, `src/styles.css`, `tests/e2e/todo.spec.ts` (new), `tests/e2e/helpers.ts`.

## US-008 Text size per part of each item

**Built** for every item type; spreadsheet parts came with US-009 and flowchart parts with US-010.
- `src/textSize.ts`: `TextSize` ('s' | 'm' | 'l'), scales Small 0.85, Medium 1, Large 1.25. `textSizeVars(data)` turns the item's optional `textSizes` map into CSS variables (`--ts-title`, `--ts-entries`, `--ts-label`) set on the item's content box. `withTextSize()` drops Medium from the map, so it is never stored.
- The stylesheet multiplies each part's existing size by its variable with a fallback of 1 (e.g. `calc(14px * var(--ts-title, 1))`), so Medium is pixel-identical to before and the item components didn't need changes.
- Edit popup: a `TextSizeField` (Small / Medium / Large buttons, `role="group"` named after the part) per text part. Button: Text size. To-do: Title and Task size. Notes, Folder, Sketch, Video: Title size.
- Export/Import needed no change: `textSizes` lives in item data, which is exported as is.
- Tests: `tests/e2e/text-size.spec.ts` (every part through Small, Large and back to Medium against the pre-change pixel sizes, one part not affecting another, reload plus a real Export and Import). New `--verify-fails` sabotage flattens the scales and turns all 9 red.
- Files: `src/textSize.ts` (new), `src/types.ts`, `src/components/ItemView.tsx`, `src/components/EditItemModal.tsx`, `src/styles.css`, `scripts/test.sh`, `tests/e2e/text-size.spec.ts` (new).

## US-009 Spreadsheet item

**Built.**
- New item type `sheet` with data `{ title, sheetId, rows, cols, colWidths?, cells: { "A1": "what was typed" }, textSizes? }`. New sheets get the next free `SheetN` ID and a 5 x 8 slot tile (room for the 5 x 10 grid).
- Formula engine: `fast-formula-parser` 1.0.19 (MIT, pinned). `src/sheet/engine.ts` wraps it in a `Workbook` built from every sheet on the board (all tabs), cached per board state so all grids share it. Cells are evaluated lazily and memoised.
  - The parser can't be re-entered mid-formula, so each formula's references are found first with the library's `DepParser` and evaluated before the formula is parsed. A cell reached again while being evaluated raises `#CIRC!` on every cell in that chain (cross-sheet loops too). A fallback parser one level deeper covers anything the dependency pass misses.
  - Library gaps found by the unit tests and filled: MIN, MAX and MATCH are stubs in the library, COUNTA and UPPER are missing, TRIM didn't collapse inner spaces. SUM and AVERAGE are replaced because the library's versions silently skip an error cell inside a range; ours pass it on as a value, so `IFERROR` still catches it. WEBSERVICE is disabled (it would make network calls). Errors the parser wraps as `#ERROR!` (unknown function, missing sheet) are unwrapped to their real code.
  - Values: leading `'` means text (Excel's rule), numbers and TRUE/FALSE are recognised, numbers show at 12 significant digits (so 0.1+0.2 shows 0.3). Formulas whose top-level function is a date (TODAY, DATE, EDATE, ...) show as DD MMM YYYY.
- `src/sheet/refs.ts` (no engine import, so the store can use it): column names, cell keys, sheet ID rules (letters, numbers, _; not a cell reference or TRUE/FALSE; max 30), unique-ID helper, formula rename (skips "quoted text", matches case-insensitively, handles `'Name'!`), tab separated clipboard parse/serialise, and `pastedRaw()` which stores pasted `=`/`'` text as literal text.
- Store: `RENAME_SHEET` changes a sheet's ID and rewrites every formula on the board that used the old one. The edit popup saves the ID only when valid and unique, on blur or Enter, so formulas are rewritten once rather than per keystroke.
- `src/items/SheetItem.tsx` (lazy-loaded; the engine is a separate 307 kB / 91 kB gzipped chunk, loaded only when a board has a spreadsheet): sticky headers, selection by click, shift-click and drag, keyboard (arrows, shift+arrows, Tab, Enter/F2 to edit, typing replaces, Escape cancels, Delete clears), formula bar, column resize handles, +R/-R/+C/-C buttons (at the end), undo button and Ctrl/Cmd+Z via `useItemHistory`. Copy, cut and paste are document-level clipboard event listeners that act only when this grid has focus; copies carry the shown values as tab separated text, pastes grow the sheet if needed.
- Bugs found by the E2E tests while building: the first key typed opened the editor a render late, so fast typing was lost (fixed with `flushSync` and an explicit focus); Enter in the editor bubbled to the grid and reopened an empty editor that later blanked the cell (editor keys stop propagation, and the grid ignores keys from its children).
- Board search also matches sheet IDs and cell contents. Text sizes: Title and Cell size (`--ts-cells` scales the cell font and row height).
- Tests: `tests/unit/sheet-engine.spec.ts` (48: every required function, references, cross-sheet, errors, circular references, a 300-cell chain, rename rules, ID rules, clipboard round trips), `tests/e2e/sheet.spec.ts` (10: add and type, keyboard, cross-tab formulas updating, errors, ID rules and rename, copy/cut/paste values only including Excel-style text, rows/columns/resize, undo 50+ steps, edit mode cover and drag, search), two new cases in `tests/e2e/text-size.spec.ts`. `--verify-fails` sabotage: pasting stores the raw text, which turns the paste test red.
- Files: `src/sheet/engine.ts`, `src/sheet/refs.ts`, `src/fast-formula-parser.d.ts`, `src/items/SheetItem.tsx` (all new), `src/types.ts`, `src/store.tsx`, `src/components/ItemView.tsx`, `src/components/EditItemModal.tsx`, `src/components/AddItemModal.tsx`, `src/components/Container.tsx`, `src/styles.css`, `package.json`, `package-lock.json`, `scripts/test.sh`, tests above.

## US-010 Flowchart item

**Built.**
- New item type `flow` with data `{ title, nodes: [{ id, shape, x, y, w, h, text, color }], edges: [{ id, source, target, sourceHandle?, targetHandle?, label? }], viewport?, textSizes? }`. Our own plain format is stored, not React Flow's, so the library could be swapped without a migration. New flowcharts get a 6 x 7 slot tile.
- React Flow (`@xyflow/react` 12.12.1, MIT, pinned). 13.0 came out 12 days before this was built and had three patches since, so the mature 12 line was used. `src/items/FlowItem.tsx` is lazy-loaded; React Flow and its CSS are a separate 202 kB / 66 kB gzipped chunk, loaded only when a board has a flowchart.
- `src/flow/model.ts` (no React Flow import): shape list and sizes, defaults, remove/update helpers (removing a shape removes its arrows), `sideFacing()` and `flowMatches()` for board search.
- `src/flow/ShapeNode.tsx`: custom node that draws the shape outline in SVG at its real pixel size (so rounded corners don't stretch), text coloured with `textColorFor(fill)`, a textarea for editing, `NodeResizer` while selected, four handles (`t`/`r`/`b`/`l`). `ConnectionMode.Loose` lets any handle start or end an arrow.
- `src/flow/LabelEdge.tsx`: bezier arrow with an arrow head and an optional label rendered through `EdgeLabelRenderer`, edited in place.
- `FlowItem` keeps React Flow's own copy of the nodes for smooth dragging and commits finished changes (drag stop, resize end, text, label, colour, connect, delete, add) through `useItemHistory`. Selection is local only. The view is saved on every pan/zoom end but is not an undo step.
- Arrows: React Flow only connects when dropped near a handle, so `onConnectEnd` finds the shape under the pointer and attaches to its side facing the source shape.
- Zoom: `zoomOnScroll` off and `preventScrolling` off so a plain wheel scrolls the page; Ctrl+wheel (also what a trackpad pinch sends) is React Flow's pinch zoom. Cmd+wheel on a Mac isn't handled by React Flow in that setup, so a capture-phase wheel listener zooms around the pointer. +/−/Fit buttons await React Flow 12's asynchronous `zoomIn`/`fitView` before saving the view.
- Keyboard: Delete/Backspace, Ctrl/Cmd+Z, Enter/F2 (edit text) are handled on the canvas only while it has focus and not while typing. React Flow's own document-wide delete key and arrow-key moves are switched off, so a Delete pressed in another item can't remove a shape, and every move is an undo step.
- Bugs found by the tests while building: React Flow re-applies its `fitView` prop when shapes appear, so adding the first shape zoomed the chart to 150% (now fitted only once, when a never-viewed chart opens); `fitView` is queued, so the view saved straight after Fit was the old one.
- Undo history fix (`src/history.ts`): grouped commits now carry a kind (`group: 'colour:<ids>'`, `true` for Notes typing) and only merge with the previous commit of the same kind. Before, a colour change within 800ms of a label edit was merged into it, so one undo reverted both.
- Edit popup: Title, Title size, Shape text size (`--ts-shapes`), Arrow label size (`--ts-labels`), background colour. Board search matches shape text and arrow labels. Add Item popup: "⬡ Flowchart".
- Tests: `tests/e2e/flow.spec.ts` (11: add and text in all four shapes @smoke, drag and resize with a minimum size, arrows from handles staying attached and attaching to the facing side, labels, colour with readable text, delete by key and button, zoom by Ctrl/Cmd+wheel and buttons with plain wheel left to the page, pan, fit, view saved, search, undo of every kind of change and 50+ steps, edit mode cover, reload and Export/Import), helpers in `tests/e2e/flow-helpers.ts`, three new parts in `tests/e2e/text-size.spec.ts`. `--verify-fails` sabotages: the shape under a dropped arrow is never found (arrow test goes red), and grouping ignores the kind (undo test goes red). The first version of the arrow sabotage stopped the app building, which `--verify-fails` counted as red without running a test; it now reports a sabotage that breaks the build as broken.
- Files: `src/items/FlowItem.tsx`, `src/flow/model.ts`, `src/flow/context.ts`, `src/flow/ShapeNode.tsx`, `src/flow/LabelEdge.tsx` (all new), `src/types.ts`, `src/store.tsx`, `src/history.ts`, `src/components/ItemView.tsx`, `src/components/EditItemModal.tsx`, `src/components/AddItemModal.tsx`, `src/components/Container.tsx`, `src/styles.css`, `package.json`, `package-lock.json`, `scripts/test.sh`, `README.md`, tests above.
- Fix (29 Nov 2026, `fix/flow-label-edit`): the full suite against the live site failed once on re-editing an arrow label (`yesmaybe` instead of `maybe`). Locally it failed 21 of 30 runs. `LabelEdge` and `ShapeNode` set their draft in an effect after the editor opened, so the editor could open on a stale draft, select it on focus, then have the text replaced, losing the selection; typing then added to the old text. The shape editor failed 10 of 10 after an Escape. Both now keep the draft as `null` until something is typed and show the saved text otherwise, so the editor opens with the right text. Both tests pass 15 of 15 runs; new test `US-010: editing a shape again ...` and a `--verify-fails` sabotage (the editor opening empty).

## US-011 Undo in to-do lists and notes

**Built.**
- `src/history.ts`: `useItemHistory(itemId, data, onChange)` returns `commit`, `undo` and `canUndo`. History lives in a module-level map keyed by item ID (survives tab switches, cleared on reload), capped at 100 steps. `commit(next, { group: true })` folds changes less than 800ms apart into one step. Changes arriving within 400ms of an undo (the Markdown editor re-emitting after it reloads) don't create new steps.
- To-do: every change (add, tick, reorder, delete) goes through `commit`. Ctrl/Cmd+Z on the focused list undoes, except while text is being typed into the add box.
- Notes: both views commit with grouping. In the raw view Ctrl/Cmd+Z is routed to the item history, because the browser's own textarea undo only removed one letter at a time with React's controlled input (found by the tests). In the preview, Ctrl/Cmd+Z is the editor's own undo.
- The ↶ button sits in the item header and is hidden in edit mode, where the item's own edit/resize buttons occupy that corner.
- Fix (found while building US-009): changes within 400ms of an undo were dropped from the history for every item, so a quick tick or cell edit after an undo couldn't itself be undone. That rule now only applies to grouped editor changes, which is what it was for. Regression test added.
- Tests: `tests/e2e/undo.spec.ts` (to-do steps in order, Ctrl+Z rules, 50+ steps, survives tab switch, notes bursts in raw view, notes button in preview, Ctrl+Z in both notes views).
- Files: `src/history.ts` (new), `src/items/TodoItem.tsx`, `src/items/NotesItem.tsx`, `src/components/ItemView.tsx`, `src/styles.css`, `tests/e2e/undo.spec.ts` (new).

## US-012 To-do due dates

**Built.**
- `TodoEntry` gains `due?: string` (`YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`, local time, so a task due at 9am stays 9am) and `reminders?: { id, before }[]` (minutes before the due time).
- `src/todo/due.ts`: parsing, `formatDue` (DD MMM YYYY, with `, HH:mm` when timed), `overdueAt` (the due time, or midnight after a date-only due), `reminderAt` (counting back from the due time, or 09:00 for a date-only due), `describeBefore` ("90 minutes before", "2 weeks before").
- `src/todo/TaskEditModal.tsx`: per-task popup with text, a Day / Month / Year picker built from selects (the day list follows the month length and a day past the end is pulled back, e.g. 31 Mar to Feb gives 28 Feb), an optional Hour / Minute time in 5 minute steps, and the reminder list. It keeps a draft, so Save is one undo step and Cancel or Escape changes nothing. Keys inside the popup don't reach the list, so Ctrl+Z there isn't a list undo.
- `TodoItem.tsx`: ✎ button per task outside edit mode, the due date under the text (⏰ when it has reminders), and an `overdue` class. `useOverdueClock` re-renders at the next moment a task becomes overdue (re-checking at least every minute). The edit button is a small SVG pencil (the ✎ character rendered faint and unclear).
- `styles.css`: `--overdue` token (red, lighter in dark mode), task popup, reminder list and popup styles.
- Tests: `tests/e2e/todo-due.spec.ts` (edit text and due date, US locale picker and month clamp, overdue on a fake clock with no reload, undo, reload plus Export and Import), helpers in `tests/e2e/todo-due-helpers.ts`. The specs run with `timezoneId: 'UTC'` and Playwright's fake clock.
- Files: `src/types.ts`, `src/todo/due.ts` (new), `src/todo/TaskEditModal.tsx` (new), `src/items/TodoItem.tsx`, `src/styles.css`, `tests/e2e/todo-due.spec.ts` (new), `tests/e2e/todo-due-helpers.ts` (new), `scripts/test.sh`.

## US-013 To-do reminders

**Built.**
- `src/todo/reminders.ts`: `collectReminders` lists every reminder on the board (all tabs). A reminder's key is item, task, reminder and due date, so a moved due date makes a fresh reminder. Fired keys live in localStorage (`helperpage.reminders.v1`, outside the board, so they're not undo steps and not exported); `claim` reads and writes them under a Web Lock, so two tabs checking at once can't both show one. Keys for reminders gone from the board are dropped after 30 days.
- `src/todo/ReminderCenter.tsx`: mounted once in `App.tsx`. A timer set to the next reminder (re-checking at least every minute, and on focus or visibility change) claims due reminders for tasks not done and shows them in one popup with Mark done and Dismiss; closing the popup dismisses the rest. A reminder more than two minutes late when first seen is marked Missed. Several reminders of one task show as one row (the latest), found from the screenshots: a task with a missed "1 day before" and a current "15 minutes before" was listed twice with nothing to tell the rows apart. Rows leave the popup if the task is ticked, deleted or given another due date. When notification permission is granted and the page isn't visible, a system `Notification` is shown as well.
- `history.ts`: `recordStep(itemId, prev)` records an undo step from outside the item, so Mark done in the popup can be undone with the list's Undo.
- The edit popup has an "Allow system notifications" button (or says they're on, blocked or unsupported) and says reminders only go off while HelperPage is open.
- Tests: `tests/e2e/todo-reminders.spec.ts` (presets, custom, duplicates, disabled without a due date; fires once, not after a reload, Mark done and undo; shared popup and done tasks quiet; missed after the page was closed; the 09:00 rule and a moved due date; two tabs in one browser; system notification only when hidden, with `Notification` and `visibilityState` replaced at the browser boundary).
- Files: `src/todo/reminders.ts` (new), `src/todo/ReminderCenter.tsx` (new), `src/App.tsx`, `src/history.ts`, `src/todo/TaskEditModal.tsx`, `src/styles.css`, `tests/e2e/todo-reminders.spec.ts` (new), `scripts/test.sh`.

## US-014 Spreadsheet formula helper

**Built.** Branch `feat/sheet-formula-helper`.
- `src/sheet/functions.ts`: catalogue of the 37 US-009 functions (name, arguments with `[optional]` and `...` for repeating, description, example, result where it's self-contained), `suggest` (name starts with the typed word), `syntax`, `activeArg` (which argument to bold; past the end of a repeating list it stays on the repeating one).
- `src/sheet/formulaContext.ts`: scans the formula up to the caret, skipping "text" (with `""` escapes) and 'quoted sheet names', keeping a stack of open brackets with their function names and comma counts. Returns the word being typed (not the column part of `Sheet!A1`, `$A1` or `1E5`), the innermost function call (a plain bracket doesn't hide the function around it), and whether a reference can go at the caret (after `= ( , :`, an operator or `&`).
- `SheetItem.tsx`:
  - Tracks the caret in whichever editor is active (cell or formula bar) through `onChange` and `onSelect`; `setText` replaces the text and puts the caret back with a layout effect.
  - Suggestions list (`role="listbox"`) and argument hint hang under the formula bar. Up/Down, Enter/Tab, click and Escape are handled before the editor's own keys. The hint has `pointer-events: none`, so it never blocks clicking a cell under it (found by the tests: the hint covered A1 and stopped a reference being placed there).
  - Point mode: a press on a cell while a reference can go at the caret places `A1`, a drag makes it `A1:B3`, a second press replaces the reference just placed. `mousedown` is prevented for that press so the editor keeps focus (and doesn't commit on blur). The cells being referenced get a dashed green outline.
  - fx button and `FunctionList` popover: searchable by name or description, Enter picks the first match, Escape or a click elsewhere closes it. While typing, the editor ignores the blur caused by the search box and the function goes in at the caret. Otherwise it opens the cell for editing with `=NAME(`, or adds `NAME(` to a formula waiting for a value (`=A1+`).
  - Bug found by the tests: a function put in front of a bracket, `=|(A1)*4`, reused that bracket and gave `=SQRT(A1)*4`. The bracket is now only reused when a name with its bracket is being replaced (`=SU|M(A1)` to `=SUMIF(A1)`).
  - Bug found by the tests: after picking from the fx list, a caret position was queued without a render, so it was applied after the first typed key and the rest went in before it (`=ROUND(.14159, 2)3`). Removed the queued caret; the editor opens with the caret at the end anyway.
- Tests: `tests/unit/sheet-functions.spec.ts` (the catalogue is exactly the US-009 list read from UserStories.md, every example runs in the real engine and gives its stated result, suggestions and argument rules, formula context cases), `tests/e2e/sheet-helper.spec.ts` (suggest and insert by Enter, Tab and click, hints including nested functions, Escape twice, formula bar, point mode by click, drag, replace, the not-a-slot case and from the formula bar, the fx list), shared helpers in `tests/e2e/sheet-helpers.ts`. Three new `--verify-fails` sabotages.
- Files: `src/sheet/functions.ts` (new), `src/sheet/formulaContext.ts` (new), `src/items/SheetItem.tsx`, `src/styles.css`, `tests/unit/sheet-functions.spec.ts` (new), `tests/e2e/sheet-helper.spec.ts` (new), `tests/e2e/sheet-helpers.ts` (new), `scripts/test.sh`.

## US-015 Spreadsheet fill handle

**Built.** Branch `feat/sheet-fill` (on top of US-014).
- `src/sheet/fill.ts` (no engine import):
  - `fillLine(source, count, shift, backwards)` continues one row or column. Rules in order: any formula in the source repeats the source with each formula's references moved by its own distance; a single number is copied; two or more numbers follow their least-squares straight line (the step when evenly spaced, Excel's trend otherwise), shown to 12 significant digits; day and month names (short lists first, so "May" gives "Jun") with a constant step, wrapping, keeping UPPER or lower case; DD MMM YYYY dates by a day, a constant day step, or a constant month step when they share a day of the month (clamped to the month's length); text ending in a number with the same text around it, keeping zero padding; otherwise the source repeats. When filling up or left the source is reversed and `backwards` makes a single cell count down (Mon gives Sun).
  - `shiftFormula(formula, dr, dc)` moves every reference without `$` (including `Sheet!A1` and `'Name'!A1`), skipping "text" and names like `LOG10(`; a reference pushed above row 1 or left of column A becomes `#REF!`.
- `SheetItem.tsx`: the handle is a small square in the selection's bottom-right cell (outside edit mode, not while typing). Dragging it picks the direction the pointer has gone furthest past the selection; the area is outlined while dragging; near the grid's edge the grid scrolls (the zone is measured inside the scrollbars). On release the fill is one `commit`, unchanged cells are skipped, and the filled area is selected. Pointer events with `touch-action: none`, so touch works.
- Behaviour to note: a cell next to a blank (`Mon`, blank) repeats as a pattern; Excel would count the days with blanks between.
- Tests: `tests/unit/sheet-fill.spec.ts` (every series rule, up and left, formulas with `$`, other sheets, quoted text, the edges), `tests/e2e/sheet-fill.spec.ts` (numbers, names, dates, numbered text, single number by dragging; formulas down, right and up to `#REF!`; one undo step, repeats, stops at the last row, drag back inside does nothing, hidden while typing and in edit mode; edge scrolling to row 25; touch via CDP). While writing them: a unit expectation that `31 Feb 2026` would be copied was wrong (it isn't a date, so it's text ending in a number and gives `31 Feb 2027`, as Excel does); the first edge-scroll test aimed at the row numbers rather than column A. Three new `--verify-fails` sabotages.
- Files: `src/sheet/fill.ts` (new), `src/items/SheetItem.tsx`, `src/styles.css`, `tests/unit/sheet-fill.spec.ts` (new), `tests/e2e/sheet-fill.spec.ts` (new), `scripts/test.sh`.

## US-020 Export chosen tabs

**Built.**
- "Export JSON…" in the burger menu opens a popup with a tick for each tab (and "All tabs"), all ticked to start. `buildExport` writes the chosen tabs, every item whose parent chain (through folders) reaches one of them, and their `childOrder`; items whose parent is gone are left out. `darkMode`, `editMode`, `activeTab` and `lastMovedItem` are not in the file; reminder history was never in it (its own localStorage key).
- File name from `exportFileName`: `helperpage-Recipes-30 Nov 2026.json` for one tab, `helperpage-2 tabs-...` for some, `helperpage-30 Nov 2026.json` for all, with characters file systems refuse dropped. Each export records its time under `helperpage.lastExport.v1`, for the US-016 warning.
- Tests: `tests/unit/export-import.spec.ts`, `tests/e2e/transfer.spec.ts`. The three older round-trip tests (US-008, US-010, US-012) now export through the popup and restore through "Restore whole board", which is the old import behaviour; helpers `exportTabs`, `pickImportFile`, `restoreFromFile` in `tests/e2e/helpers.ts`.
- Files: `src/exportImport.ts` (new), `src/components/TransferModals.tsx` (new), `src/components/BurgerMenu.tsx`, `src/styles.css`, `tests/unit/export-import.spec.ts` (new), `tests/e2e/transfer.spec.ts` (new), `tests/e2e/helpers.ts`, `tests/e2e/text-size.spec.ts`, `tests/e2e/flow.spec.ts`, `tests/e2e/todo-due.spec.ts`, `scripts/test.sh`.

## US-021 Import adds, never overwrites

**Built.**
- `readImportFile` parses through `migrateState` (so files from before tabs still load) and refuses anything without items or tabs with a message shown in a popup instead of `alert`.
- The import popup lists the file's tabs, ticked, with "Add N tabs", and below it "Restore whole board from backup…", which needs a second "Replace my board" click. Restore keeps this browser's dark mode and, when it still exists, its active tab.
- `addTabs` gives every tab and item a fresh ID (parent links and `childOrder` remapped, missing order entries filled in), names clashing tabs "Title (2)", "(3)", and renames clashing sheet IDs to `ID_2` with formulas in the imported sheets rewritten by `renameSheetInFormula` (quoted text left alone). Formulas pointing at sheets that weren't imported keep their text.
- Before the board changes, `settlePastReminders` claims every imported reminder whose time has passed in the fired record, so the reminder check never shows them as missed; reminders still to come fire as usual.
- There is no board-level undo, so a notice ("Added 2 tabs: ...", `role="status"`) offers "Undo import", which runs `removeTabs` on exactly the added tabs and their items. It stays until closed or used.
- Sabotages in `--verify-fails`: settings leaking into the file, clashing titles kept, past reminders not settled, Restore without confirmation.
- Files: as US-020.

## US-016 to US-019 Encrypted sync

**Built and deployed** (30 Nov 2026, at e54a2cb). The SQL was run on the live project first; the full suite then passed against production, 183 of 183 (the 3 `@local` tests don't run there), with the sync tests going through the real Supabase project. The live bundle carries the URL and publishable key and no secret key.
- **Code and keys** (`src/sync/crypto.ts`): 12 BIP39 English words from 128 random bits (`@scure/bip39` 2.4.0), so a mistyped word fails the word list or the checksum, with a message naming which. HKDF-SHA-256 in WebCrypto (fixed salt, separate info strings) gives the vault ID, the write token, an AES-256-GCM key and an HMAC key for row IDs. Rows are encrypted with a fresh 12 byte IV and the row ID as additional data. The code is kept in localStorage (`helperpage.sync.v1`) with the sync record.
- **Database** (`supabase/migrations/0001_encrypted_sync.sql`, run by hand in the SQL Editor): schema `hp_sync` (not exposed by the Data API, RLS on, no policies) with `vaults (id, write_hash)` and `rows (vault_id, row_id, rev, data)`. Three `security definer` functions are the only way in: `hp_save` (creates the vault on its first save, checks `sha256(token)` against `write_hash`, locks the vault row so revisions follow commit order, refuses an edit to a deleted row whose `base` revision is older than the delete, caps a vault at 5MB and 5000 live rows by raising, which undoes the whole save), `hp_pull` (rows after a revision, 1000 at a time) and `hp_delete_vault`.
- **Rows** (`src/sync/rows.ts`): a row each for the tab order, each tab, each item and each child order; per-browser settings are never rows. `rowsToState` tidies after every merge: orders list only existing items, items missing from their parent's order go on the end, tabs missing from the tab order are still shown, and a deleted open tab falls back to the first.
- **Engine** (`src/sync/engine.ts`): keeps a hash and revision per row rather than a second copy of the board, so changes made offline or before a reload are found by comparing. Each cycle pulls, then pushes what differs. A pulled row replaces the local one unless it was changed here and not yet sent (then this browser's change goes next and the later save wins); a pulled delete always applies. Saves go in batches of up to 200 rows and about 700KB of JSON (about 1MB encrypted). Pushes 2 seconds after the last change; pulls on focus, on becoming visible, on `online` and every 30 seconds; retries every 5 seconds while offline. A vault that no longer exists stops the engine with "Sync stopped".
- **UI** (`src/sync/SyncCenter.tsx`): "Sync between browsers…" in the burger menu (only when built with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`). Turning on: warning with the last export date (`helperpage.lastExport.v1`) and Export now, the 12 words, then 3 random positions typed back before anything is uploaded. Linking: typed words, or a `#sync=word-...` link (also as a QR code from `qrcode-generator` 2.0.4) that is removed from the address bar as soon as it's read. A browser with its own board chooses replace, add its tabs (US-021 rules), or cancel. Show my code (after a confirmation), change code (upload under the new code, then delete the old vault), delete synced copy, stop syncing here. Imported or newly synced reminders that are already past are settled as in US-021. A status pill (Saving…, Saved, Offline, Not synced, Sync stopped) sits at the bottom left.
- **Test stack** (`scripts/test.sh`, `tests/supabase/`): every run, including `--verify-fails`, starts Postgres 16 with the real migration, PostgREST 12 (what Supabase's Data API runs on) and an nginx gateway that refuses requests without the key, all on a private Docker network. A second build without Supabase settings is served on port 4174. Tests tagged `@local` (reading the database directly, the second build) are left out by `playwright.config.ts` when `BASE_URL` points at a deployed copy; the other sync tests then run against the live Supabase project.
- **Tests**: `tests/e2e/sync.spec.ts` (every criterion, using separate browser contexts and blocking `/rest/v1/` to go offline; the QR code is decoded with `jsqr` and `pngjs`; the database check uses `pg`), `tests/unit/sync.spec.ts`. While writing them: the test gateway's 1MB request limit refused a large save, which led to size-based batching; a test helper could read the old "Saved" before a change registered, so the helpers now wait for "Saving…" first.
- **Not covered**: the SQL can't be sabotaged by `--verify-fails`, because the database is built from the working tree before each sabotaged copy; its rules are tested directly through the API instead. Two tabs of the same browser both sync, which is harmless but doubles the requests.
- Files: `src/sync/crypto.ts`, `src/sync/rows.ts`, `src/sync/api.ts`, `src/sync/engine.ts`, `src/sync/SyncCenter.tsx` (all new), `src/vite-env.d.ts` (new), `src/store.tsx` (`SYNC_APPLY`), `src/App.tsx`, `src/components/BurgerMenu.tsx`, `src/styles.css`, `supabase/migrations/0001_encrypted_sync.sql` (new), `tests/supabase/00-roles.sql`, `tests/supabase/gateway.conf` (new), `tests/e2e/sync.spec.ts`, `tests/e2e/sync-helpers.ts`, `tests/unit/sync.spec.ts` (new), `scripts/test.sh`, `playwright.config.ts`, `.github/workflows/deploy.yml`, `.gitignore`, `package.json`, `package-lock.json`.

## US-022 and US-023 Reminders and due dates drop-downs

**Planned.**
- `src/todo/TopBarAlerts.tsx` (new): the bell and calendar buttons and their drop-downs, with one `open` state so only one shows. Panels are absolutely positioned under the buttons, so the top bar's tab measuring (which skips floating elements since the new-tab fix) is unaffected. Outside clicks close a panel via a `pointerdown` listener that never cancels the click, so the click still does what it was aimed at.
- `src/todo/ReminderCenter.tsx`: keeps the firing logic (claim under a Web Lock, missed after 2 minutes, system notification), but instead of a `Modal` it adds claimed reminders to a stored list (`helperpage.reminders.alerts.v1`, key to time gone off and missed) and asks the bell to open. Dismiss removes from the list; other tabs follow through the `storage` event. Only reminders that are still on the board and whose task isn't done are shown. A separate list (rather than reusing the fired record) so reminders that went off before this change don't all appear at once.
- `src/todo/agenda.ts` (new): pure helpers: reminder rows with ordinals, due rows with their section (from `overdueAt`, calendar days, Monday-start weeks), the `{tab}/{list}/{task}` path (walking parents up to the tab).
- `src/App.tsx`: renders the buttons beside the dark mode toggle and provides "show task": clears the search, switches tab, scrolls to the entry (`data-entry-id` on to-do rows) and flashes it.
- Tests: `tests/e2e/todo-reminders.spec.ts` (the popup tests move to the bell), `tests/e2e/agenda.spec.ts` (new), `tests/unit/agenda.spec.ts` (new).

---

# Backlog (not started)

## US-003 Photo item

**Planned.**
- New item type `photo` with data `{ path, fileName, mimeType, caption }`. The file goes to the private `photos` bucket at `<user_id>/<item_id>/<file name>`, protected by a storage policy on the first path segment.
- Tiles use signed URLs, refreshed when they expire or fail to load.
- Files: `src/items/PhotoItem.tsx` (new), `src/components/AddItemModal.tsx`, `src/components/EditItemModal.tsx`, `src/components/ItemView.tsx`, `src/types.ts`, `src/store.tsx`, `supabase/migrations/*.sql`.

## US-004 Photo viewer

**Planned.**
- Full-screen overlay with pointer-event zoom and pan (wheel, pinch, buttons), no extra library. Download fetches the original and saves it under `fileName`.
- Files: `src/components/PhotoViewer.tsx` (new), `src/styles.css`.
