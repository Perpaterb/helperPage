import { defineConfig, devices } from '@playwright/test';

// BASE_URL points the suite at any running copy of the site (used by
// scripts/smoke.sh). Without it, a production build is served locally.
const target = process.env.BASE_URL;

export default defineConfig({
  testDir: './tests',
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
    : {
        command: 'npm run build && npx vite preview --port 4173 --strictPort',
        url: 'http://localhost:4173/',
        timeout: 180_000,
        reuseExistingServer: false
      }
});
