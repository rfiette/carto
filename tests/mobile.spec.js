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
  const premier = page.locator('#liste .lrow').first();
  await expect(premier.locator('.lrow-nom')).toContainText(/bois/i);
  await premier.tap();
  await expect(page.locator('#sidebar')).not.toHaveClass(/open/);
  await expect(page.locator('#fiche .pnom')).toBeVisible();
  // La fiche tient entièrement dans l'écran, au-dessus des onglets
  const r = await page.evaluate(() => {
    const f = document.getElementById('fiche').getBoundingClientRect(), o = document.querySelector('.rail').getBoundingClientRect();
    return { gauche: f.left, droite: f.right, bas: f.bottom, haut: f.top, onglets: o.top, largeur: innerWidth };
  });
  expect(r.gauche).toBeGreaterThanOrEqual(0);
  expect(r.droite).toBeLessThanOrEqual(r.largeur);
  expect(r.bas).toBeLessThanOrEqual(r.onglets);
  expect(r.haut).toBeGreaterThan(0);
  await page.evaluate(() => { fermerFiche(); reset(); });
});

test('onglets du bas : ouvrent les tableaux, re-toucher ferme', async () => {
  await page.tap('.rail [data-tab=courses]');
  await expect(page.locator('#modal')).toHaveClass(/open/);
  await expect(page.locator('#modal-title')).toHaveText('Tableau des courses');
  await page.tap('.rail [data-tab=tableau]');
  await expect(page.locator('#modal-title')).toHaveText('Tableau des cartes');
  await page.tap('.rail [data-tab=tableau]');
  await expect(page.locator('#modal')).not.toHaveClass(/open/);
});
