// « Au bord de l'eau » : classement, critères, fiche et favoris. Les services en ligne sont coupés : la page doit rester utilisable.
const { test, expect } = require('@playwright/test');
const fs = require('fs'), path = require('path');
const RACINE = path.join(__dirname, '..', 'residence');
const SITE = 'https://residence.test/';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.origin + '/' !== SITE) return route.abort();
    const f = path.join(RACINE, u.pathname === '/' ? 'index.html' : u.pathname);
    return fs.existsSync(f) ? route.fulfill({ path: f }) : route.fulfill({ status: 404, body: '' });
  });
  await page.goto(SITE);
  await expect(page.locator('#liste li').first()).toBeVisible();
});

test('les filtres et les critères changent le classement', async ({ page }) => {
  await expect(page.locator('#compte')).toContainText('communes sur');
  const temps = await page.locator('#liste .val').allInnerTexts();
  for (const t of temps) { const [, h, m] = t.match(/(\d) h (\d\d)/); expect(+h * 60 + +m).toBeGreaterThanOrEqual(90); expect(+h * 60 + +m).toBeLessThanOrEqual(150); }
  const avant = await page.locator('#liste').innerText();
  await page.click('#t-criteres');
  await page.fill('[data-poids=ete]', '5'); await page.fill('[data-poids=riviere]', '0');
  await page.click('#t-liste');
  await expect.poll(() => page.locator('#liste').innerText()).not.toBe(avant);
  await page.fill('#f-nom', 'sisteron');
  await expect(page.locator('#liste li')).toHaveCount(1);
});

test('fiche, notes et favoris conservés, texte saisi échappé', async ({ page }) => {
  await page.fill('#f-nom', 'collobrieres');
  await page.click('#liste [data-commune="83043"]');
  await expect(page.locator('#fiche h2')).toHaveText('Collobrières');
  await expect(page.locator('#fiche')).toContainText('Le Réal Collobrier');
  await page.click('#b-fav'); await page.click('[data-et="4"]');
  await page.fill('#n-m2', '2900'); await page.fill('#n-txt', '<img src=x onerror="window.pirate=1">');
  await page.reload();
  await page.click('#t-favoris');
  await expect(page.locator('#p-favoris')).toContainText('vu à 2');
  await expect(page.locator('#p-favoris')).toContainText('<img src=x');
  expect(await page.evaluate(() => window.pirate)).toBeUndefined();
});
