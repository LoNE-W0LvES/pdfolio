const { defineConfig } = require('@playwright/test');
const localChrome = process.platform === 'win32' && require('node:fs').existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe');
module.exports = defineConfig({
  testDir: './tests', testMatch: '**/*.spec.cjs', timeout: 60000, workers: 1,
  use: { baseURL: 'http://127.0.0.1:8021', channel: process.env.PLAYWRIGHT_CHANNEL || (localChrome ? 'chrome' : undefined), headless: true, screenshot: 'only-on-failure' },
  globalSetup: require.resolve('./tests/setup.cjs')
});
