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
- [x] ~~When a reminder comes due, a popup shows the task, its list and its board tab, with Mark done and Dismiss; several due at once share one popup, one row per task~~ Replaced by the reminders drop-down in US-022 (02 Dec 2026)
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

## US-020 Export chosen tabs (done)

*As a user, I want to export some of my tabs, so I can share them or keep a backup.*

- [x] Export opens a popup with a checkbox for each tab, all ticked to start with
- [x] The file holds the ticked tabs and everything on them, including items inside folders. Its name says what's in it, e.g. `helperpage-Recipes-30 Nov 2026.json`, or just the date for the whole board
- [x] Per-browser settings (dark mode, edit mode, the active tab) and reminder history are not in the file

## US-021 Import adds, never overwrites (done)

*As a user, I want to bring in tabs someone shared without losing anything I have.*

- [x] Importing shows the tabs in the file, each ticked, so I choose which to bring in
- [x] Imported tabs are added after my tabs with fresh internal IDs, so the same file can be imported twice and nothing I already have changes
- [x] A tab whose name is already used gets a suffix, e.g. "Recipes (2)"
- [x] An imported spreadsheet whose sheet ID is already used is renamed (`Budget` becomes `Budget_2`) and formulas in the imported sheets follow the new name, since sheet IDs must be unique on the board (found while building)
- [x] A separate "Restore whole board from backup" choice replaces everything, after a confirmation (the way back after a lost sync code)
- [x] Straight after an import, an "Undo import" button removes exactly the tabs it added (the board has no wider undo; US-011 undo is per item)
- [x] Export files made before this change still import
- [x] Due dates and reminders on imported to-do tasks come across; reminders whose time had already passed when the file was imported count as gone off, so they don't all pop up as missed

## US-016 Turn on encrypted sync (opt-in) (done)

*As a user, I want to sync my board between browsers without an account, knowing the server can't read it.*

- [x] The burger menu has "Sync between browsers…". Without turning it on, the app works exactly as it does today
- [x] Setup creates a sync code of 12 random words from the standard wallet word list, so a mistyped word is detected
- [x] Before sync starts, a warning says that losing the code means nobody can recover the synced copy, and the only backup is the last exported JSON file. It has an Export button and shows the date of the last export, or "never"
- [x] Setup finishes only after 3 of the words are typed back
- [x] If the site was built without Supabase settings, the option is hidden

## US-017 Link another browser (done)

*As a user, I want to add another browser to my synced board.*

- [x] Entering the code links a browser, as does opening a link or QR code made by a browser already linked. The link carries the code after the `#`, so it never reaches a server
- [x] The browser remembers the code; "Show my code" shows it again after a confirmation
- [x] If the browser already has a board, I choose: replace it with the synced board, or add its tabs to the synced board (as in US-021). Nothing is lost without that choice
- [x] "Stop syncing in this browser" forgets the code and keeps a local copy of the board

## US-018 Board syncs, encrypted (done)

*As a user, I want every linked browser to show the same board.*

- [x] Each tab and item is encrypted in the browser (AES-256-GCM, keys derived from the code) and stored as its own row; Supabase only ever holds encrypted data (checked by a test reading the database directly)
- [x] Changes save within about 2 seconds of the last edit; an indicator shows "Saving…", "Saved" or "Offline"
- [x] Other browsers pick up changes when the tab regains focus and every 30 seconds while open
- [x] If two browsers change the same item, the change that reaches the server last wins; changes to different items never overwrite each other
- [x] A deleted item or tab stays deleted, even if an older copy later sends an edit to it
- [x] Offline, the app keeps working, and changes are sent when the connection returns (including after a page reload)
- [x] Dark mode, edit mode, the active tab and which reminders have gone off stay per browser
- [x] Saves without the code's write token are refused, and oversized boards (about 5MB, or over 5000 rows) are refused with a clear message
- [x] Changes are sent in requests of about 1MB at most, so a gateway's request size limit doesn't block a large board (found while building)
- [x] **(manual)** On the live Supabase project: run `supabase/migrations/0001_encrypted_sync.sql` in the SQL Editor, then the full suite against the deployed site, which syncs through the real project (30 Nov 2026: SQL run, 183 of 183 passed against production)

## US-019 Change the code, or delete the synced copy (done)

*As a user, I want to recover from a code that's been seen by someone else.*

- [x] "Change code" makes a new code and vault, encrypts everything again and deletes the old vault; other browsers then say the code has changed and ask for the new one
- [x] "Delete synced copy" removes everything from Supabase after a confirmation, keeping this browser's copy

## US-022 Reminders drop-down (replaces the reminder popup) (done)

*As a user, I want reminders that go off to land in a drop-down in the top bar, so they don't interrupt what I'm doing.*

- [x] A bell button is always at the top right of the bar
- [x] The drop-down lists only reminders that have gone off and haven't been dismissed, oldest first
- [x] Rows read `1st reminder for {tab}/{list}/{task}`, `2nd reminder for ...`, numbered in time order for that task; a task with one reminder says `Reminder for ...`
- [x] Under each row: when it went off, the due date, and "Missed" if it went off while the page was closed
- [x] **Dismiss** removes that reminder; **Mark done** ticks the task, which removes all its reminders
- [x] Clicking a row takes you to the task, as in US-023
- [x] Empty, it says "No reminders"
- [x] The bell shows how many reminders are listed
- [x] When a reminder goes off the drop-down opens by itself, with no dark backdrop and without taking the cursor, so typing or dragging carries on
- [x] It closes from the bell, its × button, or a click anywhere else on the page
- [x] Kept from US-013: the system notification when the tab isn't in view; a reminder goes off in one browser tab only, and not again after a reload
- [x] Reminders not yet dismissed are still listed after a reload

## US-023 Due dates drop-down (done)

*As a user, I want one place listing every task with a due date, in date order.*

- [x] A calendar button is always beside the bell
- [x] It lists every task that isn't done and has a due date, sorted by due date and time, under headings that only show when something is in them: **Overdue** (in red), **Today**, **Tomorrow**, **This week** (up to Sunday; weeks start on Monday), **This month**, **Later**
- [x] Rows read `{tab}/{list}/{task}`, with the due date (`28 Jun 2026, 14:30`) and **Mark done**
- [x] Clicking a row closes the drop-down, switches to that tab, scrolls to the list and briefly highlights the task
- [x] Empty, it says "No due dates"
- [x] The calendar button shows how many tasks are overdue
- [x] It opens and closes like the bell
- [x] Only one drop-down is open at a time: opening one closes the other, including when a reminder opens the bell by itself

## US-024 Share a tab (done, not deployed)

*As a user, I want to share one tab with other people using a code, so we all see and edit the same tab.*

- [x] The tab's edit popup has "Share this tab…", which creates a sync code of 10 words (the board code is 12) from the same word list, with its own checksum so a mistyped word is caught
- [x] Before anything is uploaded, a warning says that anyone with the code can see, change, re-key or delete the tab, that there is no owner, and that sharing gives up control of the tab to everyone who has the code. Sharing goes ahead only after it is confirmed
- [x] Once shared, the popup shows the code, a link (the code goes after the `#`, so it never reaches a server) and a QR code; "Show code" shows them again later
- [x] A shared tab has a small shared icon at the right of its name in the tab bar
- [x] Sharing a tab doesn't need board sync (US-016) to be on

## US-025 Join a shared tab (done, not deployed)

*As a user, I want to add a tab someone shared with me.*

- [x] "Add shared tab…" in the burger menu, and in the new tab popup, takes the 10 words; opening a share link or QR code does the same (also when pasted into a page that's already open), and the code is removed from the address bar as soon as it's read
- [x] A mistyped word is caught with a message naming it; 12 words give a message saying that's a board sync code, not a tab code
- [x] The tab is added after my tabs; I can name it, starting from the name the sharer gave it
- [x] Joining a tab I already have is refused with a message (sharing gives the tab a fresh random ID, as every board's first tab has the same built-in one; found while testing, 13 Dec 2026)
- [x] A code for a tab that no longer exists says so

## US-026 A shared tab stays in step, live (done, not deployed)

*As a user, I want everyone with the code to see the same tab, with changes showing within seconds.*

- [x] The items in the tab, everything in them (including items inside folders) and their order are shared: adding, editing, moving, resizing, ticking and deleting show for everyone
- [x] The tab's name, its colour, where it sits in my tab bar, which reminders have gone off and per-browser settings are mine and never sent to the other people
- [x] While a shared tab is open on screen, others' changes show within about 3 seconds (changes are sent 0.5 seconds after the last edit, and the open tab checks for changes every 3 seconds; other shared tabs check every 30 seconds, and on focus)
- [x] Moving an item into a shared tab shares it; moving it out removes it for everyone else and puts it on my board
- [x] Each item is encrypted in the browser (as in US-018); the server only ever holds encrypted data (checked by a test reading the database)
- [x] As in US-018: changes made offline are sent later, the change that reaches the server last wins, changes to different items never overwrite each other, and a deleted item stays deleted
- [x] Formulas in a shared tab's spreadsheets only see spreadsheets in that same tab, so everyone gets the same answer; a sheet ID used both there and on my own board shows a warning in the shared sheet's edit popup, and my own formulas use my own sheet
- [x] A shared tab is limited to 5MB and 5000 rows on its own, separate from the board's limit
- [x] Reminders on shared to-dos go off for each person in their own browser

## US-027 Shared tabs are part of my board sync and backup (done, not deployed)

*As a user, I want my 12 word board code to bring back my shared tabs too.*

- [x] With board sync on, the board keeps each shared tab's code, my name for it, its colour and its place in the tab bar, encrypted, but not the tab's contents (those live only with the shared tab)
- [x] Linking another browser with the board code brings in my shared tabs, and they then stay in step as in US-026
- [x] Changing the board code (US-019) keeps the shared tabs; deleting the synced board copy doesn't touch them
- [x] Export (US-020) saves a shared tab as an ordinary tab, without its code, so a file passed around can't give anyone access to the shared tab; importing it makes a normal, unshared tab

## US-028 Leave, change the code, or delete a shared tab (done, not deployed)

*As a user, I want to leave a shared tab, cut someone off, or remove it for everyone.*

- [x] "Leave shared tab" removes it from my board only; everyone else keeps it. I can keep a private, unshared copy instead
- [x] "Change code" makes a new code and copies the tab across to it, then deletes the old copy; others then see that the tab's code has changed and are asked for the new one. This is the way to cut someone off
- [x] "Delete for everyone" removes the shared copy from the server after a confirmation; others then see it was deleted, and can keep their copy as an ordinary tab or remove it
- [x] Deleting a shared tab from my board (the usual tab delete) leaves it, as above

---

# Backlog

Agreed on 26 Nov 2026 and updated on 30 Nov 2026. Photos (US-003, US-004) stay
parked; they were written for Google sign-in and need rewriting to store photos
encrypted in a sync vault before they're picked up. US-001 (Google sign-in) and
US-002 (sync per account) were replaced by US-016 to US-019 on 30 Nov 2026;
US-006 (export) was replaced by US-020 and US-021, apart from its photo
criteria, which move to US-003.

## US-003 Photo item

As a user, I want to put a photo on my board.

- [ ] "Photo" appears in the Add Item popup and opens a file picker (JPG, PNG, GIF, WebP)
- [ ] The original file is stored in a private Supabase Storage bucket that only my account can read
- [ ] Files over 50MB are refused with a clear message
- [ ] The tile shows the photo filling the item, and it resizes with the item
- [ ] The edit popup can replace the photo and set an optional caption; search finds photos by caption
- [ ] Deleting the item, or the tab it is on, deletes the stored file
- [ ] Export includes photos inside the JSON file, so the file alone is a full backup, and import restores them (moved from the old US-006)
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
