// Tests automatiques de CartoCO : `npm install` puis `npx playwright install chromium` (une fois), puis `npm test`.
// Le site est servi directement depuis les fichiers du dépôt (pas de serveur à lancer).
const { defineConfig } = require('@playwright/test');

// Dans un environnement derrière un proxy HTTPS (ex. sandbox), on passe par lui.
const proxy = process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {};

module.exports = defineConfig({
  testDir: './tests',
  timeout: 240_000,          // chargement complet des ~17 500 cartes
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    browserName: 'chromium',
    ignoreHTTPSErrors: !!process.env.HTTPS_PROXY,
    launchOptions: { ...proxy },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
