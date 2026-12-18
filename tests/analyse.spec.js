// Tests de la page Analyse GPX (replay de traces sur une carte de CO).
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const FX = path.join(__dirname, 'fixtures');
const SITE = 'https://carto.test/';

// Même repère que les fichiers de test : mètres autour d'un point des Calanques
const LAT0 = 43.2150, LNG0 = 5.4400;
const ll = (x, y) => ({ lat: LAT0 + y / 111320, lng: LNG0 + x / (111320 * Math.cos(LAT0 * Math.PI / 180)) });
const ecartM = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * Math.cos(LAT0 * Math.PI / 180));

async function ouvrirAnalyse(page) {
  const erreurs = [], dialogues = [];
  page.on('pageerror', e => erreurs.push(e.message));
  page.on('dialog', d => { dialogues.push(d.message()); d.dismiss(); });
  await page.route(SITE + '**', route => {
    const f = path.join(ROOT, decodeURIComponent(new URL(route.request().url()).pathname));
    if (fs.existsSync(f) && fs.statSync(f).isFile()) route.fulfill({ path: f });
    else route.fulfill({ status: 404, body: '' });
  });
  await page.route(/(arcgisonline\.com|tile\.openstreetmap\.org|data\.geopf\.fr|fonts\.googleapis\.com|fonts\.gstatic\.com)/, r => r.abort());
  await page.goto(SITE + 'analyse.html');
  await page.waitForFunction(() => typeof map !== 'undefined');
  return { erreurs, dialogues };
}

const chargerTraces = page => page.setInputFiles('#in-gpx', [path.join(FX, 'alice.gpx'), path.join(FX, 'bruno.gpx')]);

let suivi;
test.beforeEach(async ({ page }) => { suivi = await ouvrirAnalyse(page); });
test.afterEach(() => { expect(suivi.erreurs, 'erreurs JavaScript dans la page').toEqual([]); });

test('page vide : invitation à charger des fichiers, lecteur désactivé', async ({ page }) => {
  await expect(page.locator('#vide')).toBeVisible();
  await expect(page.locator('#btn-play')).toBeDisabled();
  await expect(page.locator('.rail a[aria-current=page]')).toContainText('Analyse');
});

test('traces GPX : un coureur par fichier, avec longueur, durée et allure', async ({ page }) => {
  await chargerTraces(page);
  const lignes = page.locator('.an-coureur');
  await expect(lignes).toHaveCount(2);
  await expect(page.locator('#vide')).toBeHidden();
  await expect(lignes.nth(0).locator('.an-c-nom')).toHaveValue('Alice');
  await expect(lignes.nth(0).locator('.an-c-stats')).toContainText('2,00 km');
  await expect(lignes.nth(0).locator('.an-c-stats')).toContainText('08:20');
  await expect(lignes.nth(0).locator('.an-c-stats')).toContainText('4:10 /km');
  await expect(lignes.nth(1).locator('.an-c-stats')).toContainText('10:25');
  // Heure réelle : de 9:00 (départ d'Alice) à 9:12:25 (arrivée de Bruno, parti à 9:02)
  await expect(page.locator('#duree')).toHaveText('12:25');
  await expect(lignes.nth(1).locator('.an-c-live')).toContainText('départ dans 02:00');
});

test('replay : la lecture fait avancer les coureurs, le curseur déplace le temps', async ({ page }) => {
  await chargerTraces(page);
  await page.click('#btn-play');
  await expect(page.locator('#btn-play')).toHaveAttribute('aria-label', 'Pause');
  await page.waitForFunction(() => T > 3000);
  await page.click('#btn-play');
  await expect(page.locator('#btn-play')).toHaveAttribute('aria-label', 'Lecture');

  // À 4 min, Alice (4 m/s, d'abord vers l'est) a fait 960 m ; Bruno, parti à 2 min, 384 m
  await page.evaluate(() => allerA(240));
  await expect(page.locator('#horloge')).toHaveText(/\d\d:04:00/); // heure locale de la machine de test
  const pos = await page.evaluate(() => coureurs.map(c => ({ d: position(c, instantCoureur(c)).d })));
  expect(pos[0].d).toBeGreaterThan(950); expect(pos[0].d).toBeLessThan(970);
  expect(pos[1].d).toBeGreaterThan(375); expect(pos[1].d).toBeLessThan(395);
  await expect(page.locator('.an-coureur').nth(0).locator('.an-c-live')).toContainText(/04:00 · 9[56]\d m/);

  // Fin de course : tout le monde est arrivé
  await page.evaluate(() => allerA(10_000));
  await expect(page.locator('.an-coureur').nth(1).locator('.an-c-live')).toContainText('arrivé');
});

test('départ groupé : tous partent ensemble, la durée est celle du plus lent', async ({ page }) => {
  await chargerTraces(page);
  await page.click('#mode-groupe');
  await expect(page.locator('#mode-groupe')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#duree')).toHaveText('10:25');
  await page.evaluate(() => allerA(100));
  await expect(page.locator('#horloge')).toHaveText('0:01:40');
  await expect(page.locator('.an-coureur').nth(0).locator('.an-c-live')).toContainText(/01:40 · (399|40[01]) m/);
  await expect(page.locator('.an-coureur').nth(1).locator('.an-c-live')).toContainText(/01:40 · (319|32[01]) m/);
});

test('coureurs : masquer, renommer, retirer', async ({ page }) => {
  await chargerTraces(page);
  await page.locator('.an-coureur').nth(0).locator('.an-vis').uncheck();
  expect(await page.evaluate(() => map.hasLayer(coureurs[0].marque))).toBe(false);
  await page.locator('.an-coureur').nth(1).locator('.an-c-nom').fill('Bruno M.');
  await page.locator('.an-coureur').nth(1).locator('.an-c-nom').press('Enter');
  await expect(page.locator('.an-nom', { hasText: 'Bruno M.' })).toBeVisible();
  await page.locator('.an-coureur').nth(1).locator('.an-suppr').click();
  await expect(page.locator('.an-coureur')).toHaveCount(1);
  await expect(page.locator('#duree')).toHaveText('08:20');
});

test('KMZ : la carte est posée avec sa rotation, l\'opacité se règle', async ({ page }) => {
  await chargerTraces(page);
  await page.setInputFiles('#in-carte', path.join(FX, 'carte.kmz'));
  const img = page.locator('#map img.an-calque');
  await expect(img).toHaveCount(1);
  await expect(page.locator('#carte-nom')).toHaveText('carte.kmz');
  await expect(page.locator('#btn-recaler')).toBeHidden();
  await expect(img).toHaveAttribute('style', /matrix\(/);
  // Rotation de 8° : le bord haut de l'image monte vers la droite à l'écran
  const m = await img.evaluate(e => new DOMMatrix(getComputedStyle(e).transform));
  expect(Math.atan2(m.b, m.a) * 180 / Math.PI).toBeCloseTo(-8, 0);
  await page.locator('#carte-opacite').fill('40');
  await expect(img).toHaveCSS('opacity', '0.4');
  await page.click('text=Retirer');
  await expect(img).toHaveCount(0);
});

test('image JPG/PNG : calage en 3 points, puis réutilisé au prochain chargement', async ({ page }) => {
  await chargerTraces(page);
  await page.setInputFiles('#in-carte', path.join(FX, 'carte.png'));
  await expect(page.locator('#calage')).toBeVisible();
  await expect(page.locator('#calage-valider')).toBeDisabled();

  // Clic à un point de l'image (pixels) ou du fond (lat/lng)
  const cliquer = async (carte, latlng) => {
    const p = await page.evaluate(([c, l]) => { const m = calage[c]; return m.latLngToContainerPoint(l); }, [carte, latlng]);
    const box = await page.locator(carte === 'imgMap' ? '#cal-img' : '#cal-geo').boundingBox();
    await page.mouse.click(box.x + p.x, box.y + p.y);
  };
  // L'image (300 × 400 px) couvre 600 × 800 m, du point (-100 m, 700 m) en haut à gauche
  const paires = [[[0, 0], ll(-100, 700)], [[300, 0], ll(500, 700)], [[0, 400], ll(-100, -100)]];
  for (const [[x, y], geo] of paires) {
    await cliquer('imgMap', [-y, x]);
    await expect(page.locator('#calage-consigne')).toContainText('fond de carte');
    await cliquer('geoMap', [geo.lat, geo.lng]);
  }
  await expect(page.locator('#calage-consigne')).toContainText('Calage prêt');
  await expect(page.locator('#calage-valider')).toBeEnabled();
  await page.click('#calage-valider');
  await expect(page.locator('#calage')).toBeHidden();
  await expect(page.locator('#map img.an-calque')).toHaveCount(1);
  await expect(page.locator('#btn-recaler')).toBeVisible();

  // Coins calculés : à quelques mètres près (précision du clic)
  const coins = await page.evaluate(() => { const c = carteCO.calques[0]._coins; return { hd: c.hd, bg: c.bg }; });
  expect(ecartM(coins.hd, ll(500, 700))).toBeLessThan(5);
  expect(ecartM(coins.bg, ll(-100, -100))).toBeLessThan(5);

  // Même image rechargée : calage mémorisé, pas de nouvelle fenêtre
  await page.click('text=Retirer');
  await page.setInputFiles('#in-carte', path.join(FX, 'carte.png'));
  await expect(page.locator('#map img.an-calque')).toHaveCount(1);
  await expect(page.locator('#calage')).toBeHidden();
});

test('sécurité : un nom de trace contenant du HTML est affiché comme du texte', async ({ page }) => {
  const piege = '<img src=x onerror="window.pirate=1">';
  const gpx = fs.readFileSync(path.join(FX, 'alice.gpx'), 'utf8').replace('<name>Alice</name>', '<name>' + piege.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') + '</name>');
  await page.setInputFiles('#in-gpx', { name: 'piege.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx) });
  await expect(page.locator('.an-coureur')).toHaveCount(1);
  await expect(page.locator('.an-c-nom')).toHaveValue(piege);
  await expect(page.locator('.an-nom')).toHaveText(piege);
  expect(await page.evaluate(() => window.pirate)).toBeUndefined();
});

test('fichier GPX illisible : message clair, rien n\'est cassé', async ({ page }) => {
  await page.setInputFiles('#in-gpx', { name: 'vide.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from('<gpx></gpx>') });
  await expect.poll(() => suivi.dialogues.length).toBe(1);
  expect(suivi.dialogues[0]).toContain('vide.gpx');
  await expect(page.locator('.an-coureur')).toHaveCount(0);
});

test('mobile : panneau dans un tiroir, lecteur visible, pas de défilement horizontal', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const s = await ouvrirAnalyse(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.locator('#lecteur')).toBeVisible();
  await expect(page.locator('#panneau')).not.toBeInViewport();
  await page.tap('#btn-panneau');
  await expect(page.locator('#panneau')).toHaveClass(/open/);
  await page.setInputFiles('#in-gpx', [path.join(FX, 'alice.gpx')]);
  await expect(page.locator('.an-coureur')).toHaveCount(1);
  await page.tap('#pn-backdrop', { position: { x: 380, y: 300 } });
  await expect(page.locator('#panneau')).not.toHaveClass(/open/);
  expect(s.erreurs).toEqual([]);
  await page.close();
});
