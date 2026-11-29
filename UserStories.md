# User Stories

Single source of truth for what HelperPage does and how far along each piece is.
Tick a box only when the criterion has been checked against the real app.
Criteria marked **(manual)** can't be automated and are checked by hand.

E2E tests are named after their story (`test('US-005: ...')`).
`node scripts/story-coverage.mjs` lists which active stories have one.

---

## Design rule: edit mode moves, normal mode uses

- **Edit mode** is for arranging the board: moving, resizing, recolouring and deleting whole items. Item contents are covered so a drag anywhere on an item moves it.
- **Outside edit mode** is for using each item: drawing on a sketch, typing in a spreadsheet, editing a flowchart, reordering and ticking to-dos, playing a video.
- **Exception:** to-do tasks can only be deleted in edit mode.

Every new item type follows this rule. The sketch item is the reference example.

---

## US-005 YouTube video item (done)

As a user, I want a YouTube video on my board that I can play in place.

- [x] "Video" appears in the Add Item popup and asks for a YouTube link
- [x] Accepted links: `youtube.com/watch?v=`, `youtu.be/`, `youtube.com/shorts/`, `youtube.com/embed/`, keeping any start time (`t=` / `start=`)
- [x] An invalid link shows an error and isn't saved
- [x] Outside edit mode the video plays inside the tile
- [x] In edit mode a cover sits over the video so dragging and resizing work
- [x] An "Open on YouTube" link is always shown on the tile, so a video whose owner blocks embedding can still be watched

## US-007 To-do: reorder outside edit mode, delete only in edit mode (done)

As a user, I want to reorder tasks without accidentally grabbing the whole list, and not delete tasks by accident.

- [x] Outside edit mode, each task has a drag handle (⠿); dragging it reorders the list, with mouse and touch
- [x] Outside edit mode there are no delete buttons
- [x] In edit mode each task shows a delete (×) button that works with one click and doesn't start a move of the item
- [x] In edit mode tasks can't be reordered; dragging anywhere else on the list moves the whole to-do item
- [x] Ticking and adding tasks work outside edit mode, as now
- [x] A list longer than the tile scrolls inside it (the add box no longer covers the last tasks), and dragging near the list's top or bottom edge scrolls it

## US-008 Text size per part of each item (done)

As a user, I want to make the text in each part of an item smaller or larger.

- [x] Each edit popup has a Small / Medium / Large choice for each text part of the item:
  Button: label. To-do: title, tasks. Notes: title only (the Markdown sets its own sizes).
  Folder, Sketch, Video: title.
- [x] Spreadsheet: title, cells
- [x] Flowchart: title, shape text, arrow labels
- [x] Medium is today's size, so existing boards look exactly the same until a size is changed
- [x] The choice is saved with the item, survives a reload and is included in Export/Import

## US-009 Spreadsheet item (done, one manual check left)

As a user, I want a spreadsheet on my board with real formulas that can use numbers from my other spreadsheets.

- [x] "Spreadsheet" in the Add Item popup creates a grid (5 columns × 10 rows) with a title
- [x] Each spreadsheet has a sheet ID (e.g. `Budget`), set in its edit popup, unique across the whole board (all tabs); a duplicate or invalid ID is refused with a message
- [x] Cells hold text, numbers, or formulas starting with `=`
- [x] Formulas support cell references (`A1`, `$A$1`), ranges (`A1:B5`), arithmetic, comparison, `&` text joining and nested functions
- [x] At least these functions work (each one covered by a test): SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, COUNTIF, SUMIF, IF, IFERROR, AND, OR, NOT, ROUND, ROUNDUP, ROUNDDOWN, ABS, MOD, POWER, SQRT, VLOOKUP, HLOOKUP, INDEX, MATCH, CONCAT, LEFT, RIGHT, MID, LEN, UPPER, LOWER, TRIM, TODAY, DATE, YEAR, MONTH, DAY
- [x] Formulas can use other spreadsheets on any tab: `Budget!A1`, `SUM(Budget!B2:B10)`
- [x] Changing a cell updates every formula that depends on it, including in other spreadsheets
- [x] Errors show in the cell: `#REF!` (missing sheet; a cell past the edge of a sheet reads as empty, like a blank cell), `#CIRC!` (circular reference), `#DIV/0!`, `#NAME?` (unknown function), `#VALUE!`
- [x] Renaming a sheet ID updates formulas in other spreadsheets that point to it
- [x] Copy and paste (Ctrl/Cmd+C, Ctrl/Cmd+V) of a cell range, within a sheet, between sheets or from Excel/Google Sheets, always pastes plain values; formulas are never copied or linked (the fill handle, US-015, is the one way formulas are repeated, with their references shifted). Pasted text that starts with `=` is kept as text. Cut (Ctrl/Cmd+X) works too (tested with the tab separated text Excel and Google Sheets put on the clipboard)
- [ ] Pasting from a real Excel or Google Sheets window gives the same result **(manual)**
- [x] Add and remove rows and columns (added and removed at the end of the sheet; inserting in the middle isn't supported); drag a column edge to resize it
- [x] Arrow keys, Enter and Tab move between cells; typing starts editing; a formula bar shows the selected cell's formula
- [x] Board search finds spreadsheets by title, sheet ID and cell contents
- [x] An Undo button (↶) and Ctrl/Cmd+Z (when not typing in a cell) undo the last change: cell edit, paste, clear, row/column add or remove, column resize. Repeated presses go back at least 50 steps
- [x] All of this works outside edit mode; in edit mode the grid is covered so the item can be moved and resized

## US-010 Flowchart item (done, one manual check left)

As a user, I want a Miro-style flowchart on my board.

- [x] "Flowchart" in the Add Item popup creates an empty canvas with a small shape toolbar
- [x] Shapes: rectangle, rounded box, ellipse, diamond; each holds text (double-click to edit; Enter saves, Shift+Enter adds a line, Escape cancels)
- [x] Shapes can be dragged around the canvas and resized (from the handles of a selected shape)
- [x] Drag from a shape's edge handle to another shape to draw an arrow; arrows stay attached when shapes move. Dropped anywhere on a shape, the arrow attaches to the side facing the shape it came from
- [x] Arrows can have a text label (double-click the arrow or its label; clearing the text removes the label)
- [x] Each shape has a fill colour, picked with the existing colour picker; text colour adjusts for contrast
- [x] Select a shape or arrow and press Delete/Backspace (or a toolbar button) to remove it; removing a shape removes its arrows
- [x] Ctrl/Cmd+scroll or a trackpad pinch zooms, +/− buttons zoom, dragging the background pans, and a "fit" button shows the whole chart. Plain scrolling still scrolls the page
- [x] Board search finds flowcharts by title, shape text and arrow labels
- [x] An Undo button (↶) and Ctrl/Cmd+Z (when not typing in a shape or label) undo the last change: add, move, resize, delete, text, colour, arrow. Repeated presses go back at least 50 steps
- [x] All of this works outside edit mode; in edit mode the canvas is covered so the item can be moved and resized
- [x] Shapes, arrows, labels, colours and the view are saved with the item and included in Export/Import
- [x] Editing a shape's text or an arrow's label again selects the saved text, so typing replaces it, also after Escape or an undo (found by the tests against the live site, 29 Nov 2026)
- [ ] Trackpad pinch and Cmd+scroll on a real Mac **(manual; the tests send the same events a pinch and Cmd+scroll produce, Ctrl+wheel and Meta+wheel, but not from real hardware)**

## US-011 Undo in to-do lists and notes (done)

As a user, I want to undo a mistake in a to-do list or a note, the way I can in a sketch.

- [x] To-do and Notes items have an Undo button (↶) in their header, like the sketch item; it is disabled when there is nothing to undo
- [x] To-do undo reverses the last change: tick or untick, add, reorder, or delete (a task deleted in edit mode can be restored afterwards outside edit mode)
- [x] Notes undo reverses the last edit, in both the preview and the raw Markdown view; a burst of typing is undone as one step, not one letter at a time
- [x] Ctrl/Cmd+Z works too: in notes while typing, and in a to-do list when it has focus but the add-task box is empty
- [x] Repeated presses go back at least 50 steps
- [x] A change made straight after an undo is its own step (found and fixed while building US-009)
- [x] Quick changes are only merged into one step when they are the same kind of change, e.g. a flowchart colour picked straight after a label edit is its own step (found and fixed while building US-010)
- [x] The undo history lasts while the page is open (it survives switching tabs) and starts fresh after a reload

## US-012 To-do due dates (done)

*As a user, I want to give a task a due date so I can see what's overdue.*

- [x] Outside edit mode each task has an edit button (✎) that opens a popup for that task; in edit mode it's hidden (design rule)
- [x] The popup can change the task's text, set or clear a due date, and add an optional time
- [x] The date picker has Day, Month (by name) and Year fields, built by hand so it never shows US format whatever the browser's language
- [x] A task with a due date shows it under the text, e.g. `28 Jun 2026` or `28 Jun 2026, 14:30`
- [x] A task past its due date and not done turns red; with no time set, it's overdue from the start of the next day
- [x] It turns red the moment it becomes overdue, without a reload; ticking it done removes the red
- [x] Changes to due dates and reminders are undo steps (as in US-011)
- [x] Due dates and reminders are saved with the item and included in Export and Import

## US-013 To-do reminders (done, one manual check left)

*As a user, I want reminders before a task is due so I don't miss it.*

- [x] The edit popup has a reminder list: add as many as you like, remove any
- [x] Ready-made choices: at the due time, 5 min, 15 min, 30 min, 1 hour, 1 day, 1 week before
- [x] A custom choice: a number plus minutes, hours, days or weeks before
- [x] Reminders need a due date; without one the reminder section explains that and is disabled. For a due date with no time, reminders count back from 09:00 on that day
- [x] When a reminder comes due, a popup shows the task, its list and its board tab, with Mark done and Dismiss; several due at once share one popup, one row per task
- [x] Each reminder goes off once: not again after a reload, and not in a second browser tab that has HelperPage open
- [x] Reminders for tasks already done don't go off
- [x] Reminders that came due while the page was closed show on the next open, marked "missed"
- [x] Changing a task's due date resets its reminders, so they go off again relative to the new date
- [x] If you allow it (a button in the edit popup), a reminder also shows a system notification when the HelperPage tab isn't in view
- [ ] The system notification actually appears on Windows and macOS **(manual: the tests check the app asks the browser to show it, not the operating system's pop-up)**
- [x] Reminders only go off while HelperPage is open in a browser tab (no server); this limit is stated in the edit popup

## US-014 Spreadsheet formula helper (done)

*As a user, I want help writing formulas so I don't have to remember function names and arguments.*

- [x] While typing a formula (in a cell or the formula bar), typing letters shows a list of matching functions with a one-line description, e.g. `=SU` shows SUM and SUMIF
- [x] Up/Down move through the list; Tab, Enter or a click inserts the function and its opening bracket (`SUM(`). While the list is open, Enter inserts rather than finishing the cell. Escape closes the list; a second Escape cancels the edit as now
- [x] Inside a function's brackets a hint shows its syntax with the current argument in bold, e.g. `SUMIF(range, criteria, [sum_range])`; nested functions work, and the hint follows the function the cursor is in
- [x] While typing a formula in a cell, at a point where a reference can go (after `=`, `(`, `,`, `:` or an operator), clicking a cell inserts its reference (`A1`) and dragging inserts a range (`A1:B5`); clicking again straight away replaces the reference just inserted. Anywhere else, clicking another cell finishes the edit as now. The same works while typing in the formula bar
- [x] An fx button by the formula bar opens a searchable list of every function, with syntax, description and an example; clicking one inserts it into the selected cell's formula
- [x] The list covers every function from US-009, each with syntax, description and example (other functions the engine supports still work, they're just not listed)

## US-015 Spreadsheet fill handle (done)

*As a user, I want to drag the corner of a selection to continue a sequence.*

- [x] Outside edit mode a small square sits at the bottom-right of the selection; dragging it down, up, left or right fills those cells, with an outline while dragging. Works with mouse and touch
- [x] Numbers: with two or more selected the step continues (1, 2 gives 3, 4, 5; 5, 10 gives 15, 20; dragging up counts backwards). A single number is copied, as in Excel and Google Sheets
- [x] Text ending in a number counts up: `Item 1` gives `Item 2`, `Item 3`
- [x] Day and month names continue and wrap, keeping their style: Mon, Tue; Monday, Tuesday; Jan, Feb; January, February
- [x] Dates typed as DD MMM YYYY continue by a day, or by the step between the selected dates
- [x] Formulas are filled with references shifted (`=A1*2` dragged down becomes `=A2*2`); `$` parts stay fixed, references to other sheets shift too, and a reference pushed past the top or left edge becomes `#REF!`. (Copy and paste still give values only, as in US-009)
- [x] Anything else is copied, and a selection that isn't a sequence repeats (`a`, `b` gives `a`, `b`, `a`)
- [x] A fill is one undo step; it stops at the sheet's edge, and the grid scrolls when dragging near its edge

---

# Backlog

Agreed on 26 Nov 2026 and parked: sign-in, sync and photos are a to-do for later.
Planned order when picked up: `feat/supabase-sync` (US-001, US-002, US-006), then
`feat/photos` (US-003, US-004). Decisions already made: whole board syncs, a new
Supabase project, Google sign-in.

## US-001 Sign in with Google

As a user, I want to sign in with my Google account so my board can follow me between devices.

- [ ] The burger menu has a "Sign in with Google" button; once signed in it shows my name and a Sign out option **(manual: the Google step itself)**
- [ ] The session survives a page reload, so I don't sign in on every visit
- [ ] Signed out, the app works exactly as it does today, saving only in this browser
- [ ] Signing out removes the account's board and photos from this browser, so a shared computer doesn't keep my data
- [ ] Row-level security means an account can only read and write its own tabs, items and photos (tested with two accounts)
- [ ] If the site was built without Supabase settings, the sign-in button is hidden and the app runs in local-only mode instead of crashing

## US-002 Board syncs between devices

As a signed-in user, I want the same board on every device without exporting and importing.

- [ ] Tabs and items (content, colours, layouts at every width, item order) are stored in Supabase: one row per tab and one per item
- [ ] Changes save automatically within about 2 seconds of the last edit
- [ ] An indicator shows "Saving…", "Saved" or "Offline"
- [ ] Signing in on a second device shows the same board
- [ ] When the app is reopened or the browser tab regains focus, changes made on other devices are loaded
- [ ] If two devices change the same item, the change that reaches the server last wins; changes to different items never overwrite each other
- [ ] A deleted item or tab stays deleted, even if another device later sends an edit to it from an older copy
- [ ] Dark mode, edit mode and the active tab are kept per device and are not synced
- [ ] First sign-in on a browser with a local board: if the account is empty, the board is uploaded; if both have data, I'm asked which to keep, and nothing is lost without that choice
- [ ] Offline, the app keeps working from the local copy, and unsaved changes are sent when the connection returns (including after a page reload)

## US-003 Photo item

As a user, I want to put a photo on my board.

- [ ] "Photo" appears in the Add Item popup and opens a file picker (JPG, PNG, GIF, WebP)
- [ ] The original file is stored in a private Supabase Storage bucket that only my account can read
- [ ] Files over 50MB are refused with a clear message
- [ ] The tile shows the photo filling the item, and it resizes with the item
- [ ] The edit popup can replace the photo and set an optional caption; search finds photos by caption
- [ ] Deleting the item, or the tab it is on, deletes the stored file
- [ ] Signed out, the Photo option is shown disabled with a note that photos need sign-in
- [ ] A page left open for days still shows its photos (expired links are refreshed automatically)

## US-004 Photo viewer

As a user, I want to open a photo large, zoom into it and download it.

- [ ] Outside edit mode, clicking a photo opens a full-screen viewer
- [ ] Zoom with the mouse wheel, a pinch, or +/− buttons
- [ ] When zoomed in, drag to pan
- [ ] A Download button saves the original file with its original name
- [ ] Esc, an X button or clicking the backdrop closes the viewer
- [ ] In edit mode, clicking a photo does not open the viewer (so it can be dragged and resized)

## US-006 Export and Import still work

As a user, I want a complete backup file I control.

- [ ] Export includes photos inside the JSON file, so the file alone is a full backup
- [ ] Import asks for confirmation before replacing the current board (and, when signed in, the synced board on every device)
- [ ] Import restores photos, uploading them to Supabase when signed in
- [ ] Export files made before this change still import correctly
