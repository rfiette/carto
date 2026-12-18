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

// ── Circuit et temps intermédiaires ──────────────────────────────────────

const chargerTroisTraces = page => page.setInputFiles('#in-gpx', ['alice.gpx', 'bruno.gpx', 'chloe.gpx'].map(f => path.join(FX, f)));
const ligneInter = (page, nom) => page.locator('table.inter tbody tr', { hasText: nom });

test('circuit IOF XML : intermédiaires, classement, postes manquants', async ({ page }) => {
  await chargerTroisTraces(page);
  await expect(page.locator('#btn-inter')).toBeDisabled();
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  await expect(page.locator('#circuit-resume')).toContainText('3 postes');
  await expect(page.locator('#sel-circuit')).toBeVisible();          // 2 circuits dans le fichier
  await expect(page.locator('#inter')).toBeVisible();
  await expect(page.locator('table.inter thead th.cc-leg')).toHaveText(['D–1400 m', '1–2599 m', '2–3400 m', '3–A599 m']);
  // Classement : Chloé (7:47), Alice (8:15), puis Bruno qui a fait le circuit à l'envers
  const lignes = page.locator('table.inter tbody tr');
  await expect(lignes).toHaveCount(3);
  await expect(lignes.nth(0)).toContainText('Chloé');
  await expect(lignes.nth(0).locator('td').first()).toHaveText('07:47');
  await expect(lignes.nth(1)).toContainText('Alice');
  await expect(lignes.nth(1).locator('td').first()).toHaveText('08:15');
  await expect(lignes.nth(2)).toContainText('Bruno');
  await expect(lignes.nth(2).locator('td.pm')).toHaveCount(3);
  // Tronçon 1–2 : Alice va tout droit (2:30), plus vite que Chloé qui contourne (2:35)
  await expect(ligneInter(page, 'Alice').locator('td').nth(2)).toHaveClass(/best/);
  await expect(ligneInter(page, 'Alice').locator('td').nth(2)).toContainText('02:30');
  await expect(ligneInter(page, 'Chloé').locator('td').nth(2)).toContainText('02:35');
  // Autre circuit du fichier
  await page.selectOption('#sel-circuit', { label: 'Circuit sprint' });
  await expect(page.locator('table.inter thead th.cc-leg')).toHaveCount(2);
  await expect(page.locator('#circuit-resume')).toContainText('1 poste');
});

test('longueur d\'itinéraire : distance parcourue et écart à la ligne droite', async ({ page }) => {
  await chargerTroisTraces(page);
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  await page.click('#inter-itin');
  await expect(page.locator('#inter-itin')).toHaveAttribute('aria-pressed', 'true');
  const c12 = ligneInter(page, 'Chloé').locator('td').nth(2);
  await expect(c12).toContainText('679 m');
  await expect(c12).toContainText('+13 %');
  await expect(ligneInter(page, 'Alice').locator('td').nth(2)).toContainText('599 m');
  // L'ordre reste celui du temps
  await expect(page.locator('table.inter tbody tr').first()).toContainText('Chloé');
});

test('tronçon : comparer les itinéraires, puis revenir au replay', async ({ page }) => {
  await chargerTroisTraces(page);
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  const entete = page.locator('table.inter thead th.cc-leg').nth(1);
  await entete.click();
  await expect(page.locator('table.inter thead th.cc-leg').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#troncon-info')).toContainText('Tronçon 1–2');
  const etat = () => page.evaluate(() => coureurs.map(c => ({ n: c.trace.getLatLngs().length, o: c.marque.options.opacity })));
  let e = await etat();
  expect(e[0].n).toBeGreaterThan(20);   // Alice : morceau de trace entre les postes 1 et 2
  expect(e[1].n).toBe(0);               // Bruno : poste 2 manquant
  expect(e.every(x => x.o === 0)).toBe(true);
  await expect(page.locator('.an-nom')).toHaveCount(0);
  // Clavier, puis lecture : on quitte le tronçon
  await page.locator('table.inter thead th.cc-leg').nth(1).press('Enter');
  await expect(page.locator('#troncon-info')).toContainText('Cliquez un tronçon');
  await page.locator('table.inter thead th.cc-leg').nth(2).click();
  await page.click('#btn-play');
  await expect(page.locator('#troncon-info')).toContainText('Cliquez un tronçon');
  e = await etat();
  expect(e.every(x => x.o > 0)).toBe(true);          // marqueurs revenus (à demi-opacité avant le départ)
});

test('départ groupé : chacun part au moment où il quitte le départ du circuit', async ({ page }) => {
  await chargerTroisTraces(page);
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  await page.click('#mode-groupe');
  await page.evaluate(() => allerA(0));
  await expect(page.locator('.an-coureur').nth(0).locator('.an-c-live')).toHaveText('00:00 · 0 m');
  await page.evaluate(() => allerA(95));
  // Alice quitte le départ à 9:00:05 et pointe le poste 1 à 9:01:40
  expect(await page.evaluate(() => { const c = coureurs[0]; return Math.round(distance(position(c, instantCoureur(c)), circuit.postes[1])); })).toBeLessThan(3);
});

test('tracer un circuit à la souris, l\'annuler point par point, l\'exporter', async ({ page }) => {
  await chargerTroisTraces(page);
  await page.click('#btn-tracer');
  await expect(page.locator('#bandeau-trace')).toBeVisible();
  await expect(page.locator('#bandeau-texte')).toContainText('départ');
  const cliquer = async ([x, y]) => {
    const p = await page.evaluate(l => map.latLngToContainerPoint(l), ll(x, y));
    const box = await page.locator('#map').boundingBox();
    await page.mouse.click(box.x + p.x, box.y + p.y);
  };
  for (const pt of [[0, 0], [400, 0], [200, 300]]) await cliquer(pt);
  await expect(page.locator('.cc-sym')).toHaveCount(3);
  await page.click('#bandeau-annuler');                 // retire le point (200, 300)
  await expect(page.locator('.cc-sym')).toHaveCount(2);
  await cliquer([400, 600]);
  await cliquer([0, 600]);
  await page.click('#bandeau-terminer');
  await expect(page.locator('#bandeau-trace')).toBeHidden();
  expect(await page.evaluate(() => circuit.postes.map(p => p.type))).toEqual(['depart', 'poste', 'poste', 'arrivee']);
  await expect(page.locator('#circuit-resume')).toContainText('2 postes');
  await expect(page.locator('table.inter thead th.cc-leg')).toHaveText([/D–1(399|400|401) m/, /1–2(599|600|601) m/, /2–A(399|400|401) m/]); // à la précision du clic près
  // Le circuit fini n'est plus modifiable par clic sur la carte
  await cliquer([200, 300]);
  await expect(page.locator('.cc-sym')).toHaveCount(4);
  // Export IOF XML, relisible par l'import
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Exporter')]);
  const xml = fs.readFileSync(await dl.path(), 'utf8');
  expect(xml).toContain('iofVersion="3.0"');
  expect(xml).toContain('<CourseControl type="Finish"><Control>F1</Control></CourseControl>');
  expect(xml.match(/<Control><Id>3\d<\/Id>/g)).toHaveLength(2);
  await page.click('text=Effacer');
  await expect(page.locator('.cc-sym')).toHaveCount(0);
  await expect(page.locator('#btn-inter')).toBeDisabled();
  await page.setInputFiles('#in-circuit', { name: 'export.xml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.locator('.cc-sym')).toHaveCount(4);
});

test('rayon de détection : un poste mal placé est trouvé avec un rayon plus grand', async ({ page }) => {
  await page.setInputFiles('#in-gpx', [path.join(FX, 'chloe.gpx')]);
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  await expect(ligneInter(page, 'Chloé').locator('td.pm')).toHaveCount(0);
  // Poste 1 décalé de 50 m vers l'est : Chloé passe à 44 m
  await page.evaluate(p => { Object.assign(circuit.postes[1], p); majCircuit(); }, ll(450, 0));
  await expect(ligneInter(page, 'Chloé').locator('td.pm').first()).toBeVisible();
  await page.selectOption('#sel-rayon', '60');
  await expect(ligneInter(page, 'Chloé').locator('td.pm')).toHaveCount(0);
  await page.selectOption('#sel-rayon', '25');
  await expect(ligneInter(page, 'Chloé').locator('td.pm').first()).toBeVisible();
});

test('circuit sans coordonnées GPS : message clair', async ({ page }) => {
  const xml = fs.readFileSync(path.join(FX, 'circuit.xml'), 'utf8').replace(/<Position[^>]*\/>/g, '');
  await page.setInputFiles('#in-circuit', { name: 'sans-gps.xml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect.poll(() => suivi.dialogues.length).toBe(1);
  expect(suivi.dialogues[0]).toContain('position GPS');
  await expect(page.locator('.cc-sym')).toHaveCount(0);
});

// ── Duel ─────────────────────────────────────────────────────────────────

async function ouvrirDuel(page) {
  await chargerTroisTraces(page);
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  await page.click('#onglet-duel');
  await expect(page.locator('#duel-vue')).toBeVisible();
}
const affiches = page => page.evaluate(() => coureurs.filter(estAffiche).map(c => c.nom));

test('duel : les deux meilleurs face à face, gains et pertes par tronçon', async ({ page }) => {
  await ouvrirDuel(page);
  await expect(page.locator('#onglet-duel')).toHaveAttribute('aria-selected', 'true');
  // Bruno (postes manquants) ne peut pas être choisi
  await expect(page.locator('#duel-a option')).toHaveText(['Chloé', 'Alice']);
  await expect(page.locator('#duel-a')).toHaveValue(await page.evaluate(() => String(coureurs[2].id)));
  await expect(page.locator('#duel-resume strong')).toHaveText('Chloé bat Alice de 0:28');
  await expect(page.locator('#duel-resume')).toContainText('Chloé plus rapide sur 3 tronçons, Alice sur 1');
  // Seules les deux adversaires sur la carte, en départ groupé
  expect(await affiches(page)).toEqual(['Alice', 'Chloé']);
  await expect(page.locator('#mode-groupe')).toHaveAttribute('aria-pressed', 'true');
  // Tableau : tronçon 1–2 gagné par Alice (barre à droite), les autres par Chloé
  const lignes = page.locator('#duel-table tbody tr');
  await expect(lignes).toHaveCount(4);
  await expect(lignes.nth(1).locator('th')).toHaveText('1–2');
  await expect(lignes.nth(1).locator('.db-d i')).toHaveCount(1);
  await expect(lignes.nth(1).locator('.db-val')).toHaveText('0:05');
  await expect(lignes.nth(0).locator('.db-g i')).toHaveCount(1);
  await expect(page.locator('#duel-table tfoot')).toContainText('Chloé 0:28');
  // Un clic sur une ligne compare les itinéraires du tronçon
  await lignes.nth(1).click();
  await expect(page.locator('#troncon-info')).toContainText('Tronçon 1–2');
  await expect(page.locator('#duel-table tbody tr.sel')).toHaveCount(1);
});

test('duel : inverser, choisir un autre adversaire, quitter', async ({ page }) => {
  await ouvrirDuel(page);
  await page.click('.duel-inverser');
  await expect(page.locator('#duel-a option:checked')).toHaveText('Alice');
  await expect(page.locator('.dg-leg').first()).toHaveText('Alice devant');
  await expect(page.locator('#duel-resume strong')).toHaveText('Chloé bat Alice de 0:28');
  // Même coureur des deux côtés : l'autre côté change
  await page.selectOption('#duel-b', { label: 'Alice' });
  await expect(page.locator('#duel-a option:checked')).toHaveText('Chloé');
  // Retour aux intermédiaires : tous les coureurs, heure réelle
  await page.click('#onglet-inter');
  expect(await affiches(page)).toEqual(['Alice', 'Bruno', 'Chloé']);
  await expect(page.locator('#mode-reel')).toHaveAttribute('aria-pressed', 'true');
  // Fermer le panneau en plein duel fait de même
  await page.click('#onglet-duel');
  expect(await affiches(page)).toHaveLength(2);
  await page.click('#btn-inter');
  await expect(page.locator('#inter')).toBeHidden();
  expect(await affiches(page)).toHaveLength(3);
});

test('duel : écart en direct, graphique survolé et cliqué', async ({ page }) => {
  await ouvrirDuel(page);
  await expect(page.locator('#duel-live')).toContainText('Lancez le replay');
  await page.evaluate(() => allerA(200));
  // À 3:20 de course, toutes deux entre les postes 1 et 2 : Chloé a encore 6 s d'avance
  await expect(page.locator('#duel-live')).toHaveText(/Tronçon 1–2 : Chloé devant de 0:0[567]\./);
  await expect(page.locator('#dg-curseur')).toHaveAttribute('visibility', 'visible');
  // Survol au poste 1 : Chloé devant de 0:10
  const zone = page.locator('.dg-zone');
  const box = await zone.boundingBox();
  await page.mouse.move(box.x + box.width / 4, box.y + 50);
  await expect(page.locator('#dg-bulle')).toBeVisible();
  await expect(page.locator('#dg-bulle')).toContainText(/Chloé devant de 0:(09|10|11)/);
  // Clic : le replay va au moment où Chloé passe au poste 1 (1:25 après son départ)
  await page.mouse.click(box.x + box.width / 4, box.y + 50);
  const t = await page.evaluate(() => T / 1000);
  expect(t).toBeGreaterThan(82); expect(t).toBeLessThan(88);
  await page.evaluate(() => allerA(10_000));
  await expect(page.locator('#duel-live')).toContainText('Arrivée : Chloé devant de 0:28');
});

test('duel impossible : message quand un seul coureur a tous ses postes', async ({ page }) => {
  await page.setInputFiles('#in-gpx', ['alice.gpx', 'bruno.gpx'].map(f => path.join(FX, f)));
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  await page.click('#onglet-duel');
  await expect(page.locator('#duel-resume')).toContainText('deux coureurs avec tous les postes');
  await expect(page.locator('#duel-resume')).toContainText('Postes manquants : Bruno');
  await expect(page.locator('.dg')).toHaveCount(0);
  expect(await affiches(page)).toEqual(['Alice', 'Bruno']);
});

// ── Résultats officiels ──────────────────────────────────────────────────

async function chargerResultats(page) {
  await chargerTroisTraces(page);
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  await page.setInputFiles('#in-resultats', path.join(FX, 'resultats.xml'));
  await expect(page.locator('#resultats-info')).toBeVisible();
}

test('résultats IOF XML : traces rattachées par le nom, catégorie, temps des puces', async ({ page }) => {
  await chargerResultats(page);
  await expect(page.locator('#resultats-resume')).toHaveText('Régionale des Calanques · 2 catégories · 5 coureurs · 3 traces rattachées');
  // Noms officiels, place et temps
  expect(await page.locator('.an-c-nom').evaluateAll(e => e.map(x => x.value))).toEqual(['Alice Martin', 'Bruno Lefèvre', 'Chloé Durand']);
  await expect(page.locator('.an-c-off').nth(0)).toHaveText('Dames · place 2 · 08:20');
  await expect(page.locator('.an-c-off').nth(1)).toHaveText('Hommes · Poste manquant');
  // Catégorie choisie : celle qui a le plus de traces ; Bruno (Hommes) n'est ni sur la carte ni dans le tableau
  await expect(page.locator('#sel-categorie')).toHaveValue('Dames');
  expect(await affiches(page)).toEqual(['Alice Martin', 'Chloé Durand']);
  await expect(page.locator('#inter-source')).toHaveText('Temps des puces électroniques');
  const alice = ligneInter(page, 'Alice Martin');
  // Temps des puces (1:40 au poste 1), pas ceux du GPS (1:35)
  await expect(alice.locator('td').nth(0)).toHaveText('08:20');
  await expect(alice.locator('td').nth(1)).toContainText('01:40');
  await expect(page.locator('table.inter tbody tr').first()).toContainText('Chloé Durand');
  // Hommes : Bruno en poste manquant
  await page.selectOption('#sel-categorie', 'Hommes');
  expect(await affiches(page)).toEqual(['Bruno Lefèvre']);
  await expect(ligneInter(page, 'Bruno').locator('td').first()).toHaveText('PM');
  await expect(ligneInter(page, 'Bruno').locator('td').nth(1)).toContainText('08:15');
});

test('résultats : variante (papillon, fourche) signalée, pas comptée en poste manquant', async ({ page }) => {
  await chargerResultats(page);
  // Chloé passe par le 34 entre le 1 et le 2 : tronçon 1–2 absent de son circuit, le reste compte
  const chloe = ligneInter(page, 'Chloé Durand');
  await expect(chloe.locator('td').nth(2)).toHaveText('var.');
  await expect(chloe.locator('td.pm')).toHaveCount(0);
  await expect(chloe.locator('td').nth(3)).toContainText('01:31');   // 2–3 : 337 − 246 s
  await expect(chloe.locator('td').nth(0)).toHaveText('07:53');
  // Sa trace sur le tronçon 2–3 commence au passage officiel au poste 2
  const t = await page.evaluate(() => { const c = coureurs.find(x => x.nom === 'Chloé Durand'); return (c.passages[2].t - c.passages[0].t) / 1000; });
  expect(t).toBe(246);
});

test('résultats : rattachement manuel, et retrait des résultats', async ({ page }) => {
  await page.setInputFiles('#in-gpx', { name: 'course-du-matin.gpx', mimeType: 'application/gpx+xml',
    buffer: Buffer.from(fs.readFileSync(path.join(FX, 'alice.gpx'), 'utf8').replace('<name>Alice</name>', '<name>Morning Run</name>')) });
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  await page.setInputFiles('#in-resultats', path.join(FX, 'resultats.xml'));
  // Aucun nom reconnu : la trace reste non rattachée, et visible
  await expect(page.locator('.an-c-off')).toHaveText('Non rattaché aux résultats');
  await expect(page.locator('#inter-source')).toContainText('Temps GPS');
  await page.locator('.an-c-res select').selectOption({ label: 'Alice Martin — COMB Marseille' });
  await expect(page.locator('.an-c-nom')).toHaveValue('Alice Martin');
  await expect(page.locator('#inter-source')).toHaveText('Temps des puces électroniques');
  await page.click('#resultats-info >> text=Retirer');
  await expect(page.locator('#resultats-info')).toBeHidden();
  await expect(page.locator('.an-c-res')).toHaveCount(0);
  await expect(page.locator('#inter-source')).toContainText('Temps GPS');
});

test('résultats sans fichier des circuits : message, catégorie affichée quand même', async ({ page }) => {
  await chargerTroisTraces(page);
  await page.setInputFiles('#in-resultats', path.join(FX, 'resultats.xml'));
  await expect(page.locator('#resultats-message')).toContainText('importez aussi le fichier des circuits');
  // Puis le fichier des circuits : le circuit de la catégorie apparaît
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  await page.selectOption('#sel-categorie', 'Dames');
  await expect(page.locator('#resultats-message')).toBeHidden();
  await expect(page.locator('#inter-source')).toHaveText('Temps des puces électroniques');
});

test('résultats : un fichier de circuits à la place des résultats est refusé clairement', async ({ page }) => {
  await page.setInputFiles('#in-resultats', path.join(FX, 'circuit.xml'));
  await expect.poll(() => suivi.dialogues.length).toBe(1);
  expect(suivi.dialogues[0]).toContain('pas une liste de résultats');
});

// ── Course au score ──────────────────────────────────────────────────────

test('course au score : fichier de postes sans circuit, postes dans n\'importe quel ordre', async ({ page }) => {
  await chargerTroisTraces(page);
  await page.setInputFiles('#in-circuit', path.join(FX, 'score.xml'));
  await expect(page.locator('#circuit-resume')).toHaveText('Course au score · 4 postes');
  await expect(page.locator('#chk-score')).toBeChecked();
  // Pas de traits entre les postes, numéros = codes
  await expect(page.locator('.cc-num')).toHaveText(['41', '42', '43', '44']);
  expect(await page.evaluate(() => calqueCircuit.getLayers().filter(l => l instanceof L.Polyline).length)).toBe(0);
  // Tableau : 3 postes sur 4 pour chacun (le 44 au centre n'est visité par personne), classés au temps
  const lignes = page.locator('table.inter-score tbody tr');
  await expect(lignes).toHaveCount(3);
  await expect(lignes.nth(0)).toContainText('Chloé');
  await expect(lignes.nth(2)).toContainText('Bruno');
  await expect(lignes.nth(2).locator('td').nth(0)).toHaveText('3');
  // Bruno tourne dans l'autre sens : ordre inversé
  await expect(lignes.nth(0).locator('.col-ordre')).toHaveText('41 → 42 → 43');
  await expect(lignes.nth(2).locator('.col-ordre')).toHaveText('43 → 42 → 41');
  await expect(page.locator('#inter-itin')).toBeHidden();
  // Pas de duel pour une course au score
  await page.click('#onglet-duel');
  await expect(page.locator('#duel-resume')).toContainText('Pas de duel pour une course au score');
});

test('course au score : cocher la case sur un circuit en ligne', async ({ page }) => {
  await chargerTroisTraces(page);
  await page.setInputFiles('#in-circuit', path.join(FX, 'circuit.xml'));
  await expect(ligneInter(page, 'Bruno').locator('td.pm')).toHaveCount(3);
  await page.check('#chk-score');
  await expect(page.locator('#circuit-resume')).toContainText('Course au score');
  // En score, Bruno n'a plus de poste manquant : il a pointé les 3 postes dans l'autre sens
  const bruno = page.locator('table.inter-score tbody tr', { hasText: 'Bruno' });
  await expect(bruno.locator('td').nth(0)).toHaveText('3');
  await expect(bruno.locator('.col-ordre')).toHaveText('33 → 32 → 31');
  await page.uncheck('#chk-score');
  await expect(page.locator('table.inter-score')).toHaveCount(0);
  await expect(ligneInter(page, 'Bruno').locator('td.pm')).toHaveCount(3);
});
