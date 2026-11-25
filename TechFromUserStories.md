# Technical log by user story

One entry per story ID: what was (or is planned to be) built, and the files involved.
Entries start as **Planned** and become **Built** as work lands.

---

## Test harness (supports every story)

**Planned.**
- Playwright E2E tests run in the `mcr.microsoft.com/playwright` Docker image against a Vite preview build. Test names start with their story ID (e.g. `US-005: plays a video outside edit mode`).
- `scripts/story-coverage.mjs` reports which stories have at least one E2E test.
- `scripts/smoke.sh --target <url>` runs a short smoke suite against any environment (local preview or GitHub Pages).
- Sync and security tests run against a local Supabase stack (Supabase CLI in Docker) using email/password test users, because Google's sign-in page can't be automated. Only the Google button itself is a manual check.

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

## US-005 YouTube video item

**Planned.**
- New item type `video` with data `{ url, videoId, start, title }`. A pure `parseYouTubeUrl()` handles the supported link forms.
- Plays via a `youtube-nocookie.com` embed iframe; in edit mode a transparent cover blocks the iframe so drag and resize work.
- Files: `src/items/VideoItem.tsx` (new), `src/youtube.ts` (new), `src/components/AddItemModal.tsx`, `src/components/EditItemModal.tsx`, `src/components/ItemView.tsx`, `src/types.ts`, `src/store.tsx`.

## US-006 Export and Import still work

**Planned.**
- Export downloads each photo and embeds it as base64 in a `photos` section of the JSON. Import accepts files with or without that section, asks before replacing, and uploads embedded photos when signed in.
- Files: `src/components/BurgerMenu.tsx`, `src/store.tsx` (`migrateState`), `src/photoStore.ts` (new).
