import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const isWindows = process.platform === 'win32';
const hasEdge =
  isWindows && fs.existsSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
const hasChrome =
  isWindows && fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');

const browserChannel = hasEdge ? 'msedge' : hasChrome ? 'chrome' : undefined;
const pnpmCmd = isWindows ? 'pnpm.cmd' : 'pnpm';

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: {
    timeout: 12_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    acceptDownloads: true,
    headless: true,
    launchOptions: {
      args: ['--enable-webgl', '--ignore-gpu-blocklist'],
    },
  },
  projects: [
    {
      name: browserChannel ?? 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        locale: 'en-US',
        ...(browserChannel ? { channel: browserChannel } : {}),
      },
    },
  ],
  webServer: {
    command: `${pnpmCmd} --filter @chromalint/web preview --host 127.0.0.1 --port 4173 --strictPort`,
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
