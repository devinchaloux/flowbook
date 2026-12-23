import { defineConfig, devices } from '@playwright/test';

const port = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${port}/flowbook/`,
    trace: 'off',
    // Tests start from the network, not a cached copy; the installed-app test allows it.
    serviceWorkers: 'block',
    viewport: { width: 1400, height: 900 },
    launchOptions: process.env.PW_CHROMIUM_PATH
      ? { executablePath: process.env.PW_CHROMIUM_PATH }
      : {},
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } },
    },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}/flowbook/`,
    // Made-up values, so Google Drive is on. The Drive tests answer in Google's place.
    env: {
      VITE_GOOGLE_CLIENT_ID: '1234567890-test.apps.googleusercontent.com',
      VITE_GOOGLE_API_KEY: 'test-key',
    },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
