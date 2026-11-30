import { defineConfig, devices } from '@playwright/test';

// BASE_URL points the suite at any running copy of the site (used by
// scripts/smoke.sh). Without it, a production build is served locally.
const target = process.env.BASE_URL;

// Tests tagged @local need the local test stack (scripts/test.sh): they read
// the sync database directly, or use a second build made without Supabase
// settings. They can't run against a deployed copy, so a BASE_URL run leaves
// them out here, in the open, rather than skipping them inside the tests.
export default defineConfig({
  testDir: './tests',
  grepInvert: target ? /@local/ : undefined,
  timeout: 30_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: target || 'http://localhost:4173/',
    trace: 'retain-on-failure'
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: target
    ? undefined
    : [
        {
          command: 'npm run build && npx vite preview --port 4173 --strictPort',
          url: 'http://localhost:4173/',
          timeout: 180_000,
          reuseExistingServer: false
        },
        {
          // The same site built without Supabase settings (US-016: sync is hidden).
          command:
            'VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= npx vite build --outDir dist-nosync && npx vite preview --outDir dist-nosync --port 4174 --strictPort',
          url: 'http://localhost:4174/',
          timeout: 180_000,
          reuseExistingServer: false
        }
      ]
});
