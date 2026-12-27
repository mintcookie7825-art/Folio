import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.mjs',
  workers: 1,
  timeout: 35000,
  reporter: 'line',
  use: { actionTimeout: 5000 },
})
