// Tests de la version mobile (écran de téléphone, tactile).
const { test, expect } = require('@playwright/test');
const { ouvrirSite } = require('./helpers');

// Les tests partagent une page ; après un échec, Playwright recharge la page et continue.

let page, erreurs;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  erreurs = await ouvrirSite(page);
});
test.afterAll(async () => { await page.close(); });
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript dans la page').toEqual([]); });

test('pas de défilement horizontal, filtres dans un tiroir', async () => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.locator('#sidebar')).not.toHaveClass(/open/);
  await page.tap('#btn-filtres');
  await expect(page.locator('#sidebar')).toHaveClass(/open/);
  await page.tap('.sb-close');
  await expect(page.locator('#sidebar')).not.toHaveClass(/open/);
});

test('recherche dans le tiroir : le choix d\'une carte ferme le tiroir et ouvre une fiche lisible', async () => {
  await page.tap('#btn-filtres');
  await page.locator('#search').pressSequentially('bois', { delay: 40 });
  const premier = page.locator('#sugg .sugg-item').first();
  await expect(premier).toBeVisible();
  await premier.tap();
  await expect(page.locator('#sidebar')).not.toHaveClass(/open/);
  await expect(page.locator('.leaflet-popup .pnom')).toBeVisible();
  // La fiche finit entièrement dans la largeur de l'écran
  await page.waitForFunction(() => {
    const r = document.querySelector('.leaflet-popup').getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth;
  }, null, { timeout: 30_000 });
  await page.evaluate(() => { map.closePopup(); reset(); });
});

test('boutons de l\'en-tête : ouvrent les tableaux, re-toucher ferme', async () => {
  await page.tap('header [data-tab=courses]');
  await expect(page.locator('#modal')).toHaveClass(/open/);
  await expect(page.locator('#modal-title')).toHaveText('Tableau des courses');
  await page.tap('header [data-tab=tableau]');
  await expect(page.locator('#modal-title')).toHaveText('Tableau des cartes');
  await page.tap('header [data-tab=tableau]');
  await expect(page.locator('#modal')).not.toHaveClass(/open/);
});
