# User Stories

Single source of truth for what HelperPage does and how far along each piece is.
Tick a box only when the criterion has been checked against the real app.
Criteria marked **(manual)** can't be automated and are checked by hand.

E2E tests are named after their story (`test('US-005: ...')`).
`node scripts/story-coverage.mjs` lists which active stories have one.

---

## US-005 YouTube video item (done)

As a user, I want a YouTube video on my board that I can play in place.

- [x] "Video" appears in the Add Item popup and asks for a YouTube link
- [x] Accepted links: `youtube.com/watch?v=`, `youtu.be/`, `youtube.com/shorts/`, `youtube.com/embed/`, keeping any start time (`t=` / `start=`)
- [x] An invalid link shows an error and isn't saved
- [x] Outside edit mode the video plays inside the tile
- [x] In edit mode a cover sits over the video so dragging and resizing work
- [x] An "Open on YouTube" link is always shown on the tile, so a video whose owner blocks embedding can still be watched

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
