import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const PORT_NO_KEY = 4174;

// End-to-end tests run against the production build (vite preview), because the
// service worker and offline behaviour only exist in a build, not in the dev server.
// The main build gets a stand-in imagery key, so the optional satellite layer can be tested
// (tile requests are intercepted, never sent to Esri). A second build has no key, to check the
// layer is not offered at all; it runs only tests/e2e/no-imagery-key.spec.ts.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  reporter: 'list',
  use: {
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /no-imagery-key\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}` },
    },
    {
      name: 'no-imagery-key',
      testMatch: /no-imagery-key\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT_NO_KEY}` },
    },
  ],
  webServer: [
    {
      command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env['CI'],
      timeout: 180_000,
      // Set here, it takes priority over any key in a local .env file, so tests never use a real key.
      env: { VITE_ESRI_KEY: 'e2e-test-key' },
    },
    {
      command: `npx vite build --outDir dist-no-key && npx vite preview --outDir dist-no-key --port ${PORT_NO_KEY} --strictPort --bypass-lock`,
      url: `http://localhost:${PORT_NO_KEY}`,
      reuseExistingServer: !process.env['CI'],
      timeout: 180_000,
      env: { VITE_ESRI_KEY: '' },
    },
  ],
});
