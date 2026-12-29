import { defineConfig } from '@playwright/test'

const baseURL = process.env.MESH_URL || 'http://127.0.0.1:4326/URP/'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  use: { baseURL, viewport: { width: 1366, height: 820 }, trace: 'retain-on-failure' },
  webServer: process.env.MESH_URL
    ? undefined
    : {
        command: 'npm run preview -- --host 127.0.0.1 --port 4326 --strictPort --base /URP/',
        url: baseURL,
      },
})
