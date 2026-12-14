// Tests de l'éditeur de cartes (editeur/). Les services extérieurs (IGN, Overpass) sont simulés :
// les tests ne dépendent pas du réseau. Chaque test a son propre contexte (stockage local vide).
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://carto.test/';
// Nuage LAZ synthétique de 120 × 120 m en Lambert-93 (x 670500–670620, y 6811800–6811920) :
// sol ondulé, marche de 4 m à x = 670590, bosquet, bâtiment (classe 6), mare (classe 9).
const LAZ = path.join(__dirname, 'fixtures', 'editeur-petit.laz');

// Zone de travail des tests (Lambert-93) : 600 × 480 m
const ZONE = [670400, 6811660, 671000, 6812140];
const CX = 670700, CY = 6811900;

const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/** Altitude simulée : relief ondulé et marche de 5 m (falaise) à x = CX + 150. */
const altitude = (x, y) => 100 + 8 * Math.sin((x - CX) / 60) * Math.cos((y - CY) / 50) - (x > CX + 150 ? 5 : 0);
/** Hauteur de végétation simulée : bois de 100 m de rayon au centre, ouvert ailleurs. */
const hauteurVeg = (x, y) => (Math.hypot(x - CX, y - CY) < 100 ? 15 : 0);

function grilleBIL(url) {
  const q = new URL(url).searchParams;
  const [x0, y0, x1, y1] = q.get('BBOX').split(',').map(Number);
  const w = +q.get('WIDTH'), h = +q.get('HEIGHT');
  const f = /MNH/.test(q.get('LAYERS')) ? hauteurVeg : altitude;
  const d = new Float32Array(w * h);
  const rx = (x1 - x0) / w, ry = (y1 - y0) / h;
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) d[i * w + j] = f(x0 + (j + 0.5) * rx, y1 - (i + 0.5) * ry);
  return Buffer.from(d.buffer);
}

const ligne = (props, coords) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } });
const BDTOPO = {
  troncon_de_route: [
    ligne({ nature: 'Sentier', importance: '6' }, [[670300, 6811900], [671100, 6811950]]), // déborde : découpé par la zone
    ligne({ nature: 'Chemin', importance: '5' }, [[670700, 6811700], [670720, 6812100]]),
    ligne({ nature: 'Sentier', fictif: true }, [[670500, 6811800], [670600, 6811850]]),     // ignoré
  ],
  batiment: [{ type: 'Feature', properties: { nature: 'Indifférenciée' }, geometry: { type: 'Polygon', coordinates: [[[670500, 6812000], [670520, 6812000], [670520, 6812012], [670500, 6812012], [670500, 6812000]]] } }],
  zone_de_vegetation: [{ type: 'Feature', properties: { nature: 'Bois' }, geometry: { type: 'Polygon', coordinates: [[[670450, 6811700], [670550, 6811700], [670550, 6811800], [670450, 6811700]]] } }],
};

async function ouvrirEditeur(page) {
  const erreurs = [];
  page.on('pageerror', e => erreurs.push(e.message));
  const ctx = page.context();
  const appels = { wms: 0, wfs: 0, overpass: 0 };
  // Éditeur servi depuis les fichiers du dépôt (y compris les requêtes du worker)
  await ctx.route(SITE + '**', route => {
    const f = path.join(ROOT, decodeURIComponent(new URL(route.request().url()).pathname));
    if (fs.existsSync(f) && fs.statSync(f).isFile()) route.fulfill({ path: f, contentType: f.endsWith('.wasm') ? 'application/wasm' : undefined });
    else route.fulfill({ status: 404, body: '' });
  });
  // IGN : grilles d'altitude (BIL 32 bits) et images de fond
  await ctx.route(/data\.geopf\.fr\/wms-r\//, route => {
    appels.wms++;
    const url = route.request().url();
    if (/x-bil/.test(decodeURIComponent(url))) route.fulfill({ body: grilleBIL(url), contentType: 'image/x-bil;bits=32' });
    else route.fulfill({ body: PNG_1PX, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } });
  });
  await ctx.route(/data\.geopf\.fr\/wms-v\//, route => route.fulfill({ body: PNG_1PX, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }));
  // IGN : BD TOPO (WFS)
  await ctx.route(/data\.geopf\.fr\/wfs\//, route => {
    appels.wfs++;
    const type = new URL(route.request().url()).searchParams.get('TYPENAMES').replace('BDTOPO_V3:', '');
    if (type === 'haie') route.fulfill({ status: 503, body: '' }); // couche en panne : ignorée, signalée
    else route.fulfill({ json: { type: 'FeatureCollection', features: BDTOPO[type] || [] } });
  });
  // IGN : recherche de lieux
  await ctx.route(/data\.geopf\.fr\/geocodage\//, route => route.fulfill({ json: { features: [
    { properties: { label: 'Fontainebleau 77300' }, geometry: { coordinates: [2.70, 48.40] } }] } }));
  // OpenStreetMap (Overpass) : répond avec des éléments placés dans la zone (coordonnées calculées dans la page)
  await ctx.route(/overpass-api\.de/, async route => {
    appels.overpass++;
    route.fulfill({ json: await page.evaluate(() => window.__osm) });
  });
  await ctx.route(/^https?:\/\/(?!carto\.test|data\.geopf\.fr|overpass-api\.de)/, route => route.abort());

  await page.goto(SITE + 'editeur/index.html');
  await page.waitForFunction(() => window.editeur?.pret);
  return { erreurs, appels };
}

/** Attend la fin d'un traitement dont le message d'état correspond à attendu ; échoue sur « Erreur ». */
async function attendreMessage(page, attendu, timeout = 60_000) {
  const fin = Date.now() + timeout;
  for (;;) {
    const { message, enCours } = await page.evaluate(() => ({ message: document.querySelector('#s-message').textContent, enCours: !document.querySelector('#s-progres').hidden }));
    if (!enCours && attendu.test(message)) return message;
    if (/^Erreur/.test(message)) throw new Error(message);
    if (Date.now() > fin) throw new Error(`Délai dépassé ; dernier message : ${message}`);
    await page.waitForTimeout(100);
  }
}

const objets = page => page.evaluate(() => window.editeur.carte.liste.map(o => ({ sym: o.sym, type: o.type, pts: o.pts, trous: o.trous, auto: o.auto })));
const compter = (liste, sym) => liste.filter(o => o.sym === sym).length;

async function definirZone(page, zone = ZONE) {
  await page.evaluate(z => { const a = window.editeur; a.definirZone(z); a.vue.cadrer(z); a.demanderRendu(); }, zone);
}

test('éditeur : chargement, palette ISOM et absence d\'erreur', async ({ page }) => {
  const { erreurs } = await ouvrirEditeur(page);
  await expect(page.locator('#liste-symboles .symbole')).toHaveCount(await page.evaluate(async () => (await import('./js/symboles.js')).SYMBOLES.length));
  expect(await page.locator('#liste-symboles .symbole').count()).toBeGreaterThan(100);
  // filtre de la palette
  await page.fill('#filtre-symboles', 'falaise');
  expect(await page.locator('#liste-symboles .symbole:visible').count()).toBeGreaterThanOrEqual(2);
  await page.fill('#filtre-symboles', '');
  // le rendu tourne
  await page.waitForFunction(() => window.editeur.rendu.statistiques.ms >= 0);
  expect(erreurs).toEqual([]);
});

test('dessin : ligne, surface, point, sélection, annuler / rétablir', async ({ page }) => {
  const { erreurs } = await ouvrirEditeur(page);
  await page.evaluate(() => { const a = window.editeur; a.rendu.fonds.forEach(f => { f.visible = false; }); a.vue.cadrer([670000, 6811000, 671000, 6812000]); a.demanderRendu(); });
  const b = await page.locator('#carte').boundingBox();
  const P = (fx, fy) => [b.x + b.width * fx, b.y + b.height * fy];
  const clic = (fx, fy) => page.mouse.click(...P(fx, fy));

  await page.click('.symbole[data-code="505"]');          // sentier
  await clic(0.2, 0.2); await clic(0.4, 0.3); await page.mouse.dblclick(...P(0.6, 0.2));
  await page.click('.symbole[data-code="406"]');          // forêt, fermée en cliquant le premier sommet
  for (const [x, y] of [[0.3, 0.5], [0.5, 0.5], [0.5, 0.8], [0.3, 0.8], [0.3, 0.5]]) await clic(x, y);
  await page.click('.symbole[data-code="418"]');          // arbre isolé
  await clic(0.7, 0.6);
  await page.click('.symbole[data-code="521"]');          // bâtiment au rectangle
  await page.click('[data-outil=rectangle]');
  await clic(0.75, 0.2); await clic(0.85, 0.25); await clic(0.83, 0.35);

  let l = await objets(page);
  expect(l.map(o => `${o.sym}:${o.type}:${o.pts.length}`)).toEqual(['505:ligne:3', '406:surface:4', '418:point:1', '521:surface:4']);

  // sélection et déplacement de la surface
  await page.keyboard.press('v');
  await clic(0.4, 0.65);
  expect(await page.evaluate(() => [...window.editeur.rendu.selection].map(id => window.editeur.carte.get(id).sym))).toEqual(['406']);
  const x0 = l[1].pts[0][0];
  await page.mouse.move(...P(0.4, 0.65)); await page.mouse.down(); await page.mouse.move(...P(0.45, 0.65), { steps: 5 }); await page.mouse.up();
  const deplace = (await objets(page)).find(o => o.sym === '406').pts[0][0];
  expect(deplace).toBeGreaterThan(x0 + 30);

  await page.keyboard.press('Control+z');
  expect((await objets(page)).find(o => o.sym === '406').pts[0][0]).toBe(x0);
  await page.keyboard.press('Control+y');
  expect((await objets(page)).find(o => o.sym === '406').pts[0][0]).toBe(deplace);

  // suppression puis annulation : l'objet revient à sa place dans l'ordre de dessin
  await page.keyboard.press('Delete');
  expect((await objets(page)).map(o => o.sym)).toEqual(['505', '418', '521']);
  await page.keyboard.press('Control+z');
  expect((await objets(page)).map(o => o.sym)).toEqual(['505', '406', '418', '521']);
  expect(erreurs).toEqual([]);
});

test('LiDAR HD (simulé) : courbes de niveau, falaises et végétation', async ({ page }) => {
  const { erreurs, appels } = await ouvrirEditeur(page);
  await definirZone(page);
  await page.click('[data-onglet=lidar]');
  await page.click('[data-action=telecharger-lidar]');
  await attendreMessage(page, /LiDAR HD chargé/);
  expect(appels.wms).toBeGreaterThanOrEqual(2);
  await expect(page.locator('#etat-donnees')).toContainText('MNT');

  await page.click('[data-action=courbes]');
  await attendreMessage(page, /Courbes de niveau : \d+ objets créés/);
  let l = await objets(page);
  expect(compter(l, '101')).toBeGreaterThan(5);
  expect(compter(l, '102')).toBeGreaterThan(0);
  // toutes les courbes restent dans la zone
  for (const o of l) for (const [x, y] of o.pts) {
    expect(x).toBeGreaterThanOrEqual(ZONE[0] - 1); expect(x).toBeLessThanOrEqual(ZONE[2] + 1);
    expect(y).toBeGreaterThanOrEqual(ZONE[1] - 1); expect(y).toBeLessThanOrEqual(ZONE[3] + 1);
  }

  await page.click('[data-action=falaises]');
  await attendreMessage(page, /Falaises : \d+ objets créés/);
  l = await objets(page);
  const falaises = l.filter(o => o.auto === 'falaises');
  expect(falaises.length).toBeGreaterThanOrEqual(1);
  // la marche de 5 m est à x = CX + 150, orientée nord-sud, falaise infranchissable
  const f = falaises.sort((a, b) => b.pts.length - a.pts.length)[0];
  expect(f.sym).toBe('201');
  for (const [x] of f.pts) expect(Math.abs(x - (CX + 150))).toBeLessThan(6);
  // le pied de la falaise (côté bas, x > CX + 150) est à droite du sens du trait
  const [[ax, ay], [bx, by]] = [f.pts[0], f.pts.at(-1)];
  const droite = [by - ay, -(bx - ax)];
  expect(droite[0]).toBeGreaterThan(0);

  await page.click('[data-action=vegetation-vecto]');
  await attendreMessage(page, /Végétation : \d+ objets créés/);
  l = await objets(page);
  const veg = l.filter(o => o.auto === 'vegetation');
  expect(veg.length).toBeGreaterThanOrEqual(1);
  // le terrain ouvert entoure le bois : la surface ouverte a un trou au centre
  expect(veg.some(o => o.type === 'surface' && o.trous?.length)).toBe(true);

  // recalcul des courbes : les anciennes sont remplacées, pas dupliquées
  const nCourbes = l.filter(o => o.auto === 'courbes').length;
  await page.click('[data-action=courbes]');
  await attendreMessage(page, /anciens remplacés/);
  expect((await objets(page)).filter(o => o.auto === 'courbes').length).toBe(nCourbes);
  expect(erreurs).toEqual([]);
});

test('BD TOPO (simulée) : routes, bâtiments, découpage à la zone, couche en panne', async ({ page }) => {
  const { erreurs, appels } = await ouvrirEditeur(page);
  await definirZone(page);
  await page.click('[data-onglet=donnees]');
  await page.click('[data-action=bdtopo]');
  const message = await attendreMessage(page, /Import BD TOPO : \d+ objets créés/);
  expect(message).toMatch(/Non chargé.*haie/);
  expect(appels.wfs).toBeGreaterThanOrEqual(5);
  const l = await objets(page);
  expect(l.map(o => o.sym).sort()).toEqual(['504', '505', '521']);
  const sentier = l.find(o => o.sym === '505');
  expect(sentier.pts[0][0]).toBeCloseTo(ZONE[0], 0);
  expect(sentier.pts.at(-1)[0]).toBeCloseTo(ZONE[2], 0);
  expect(l.find(o => o.sym === '521').type).toBe('surface');
  expect(erreurs).toEqual([]);
});

test('OpenStreetMap (simulé) : chemins, bâtiments, multipolygone avec trou, arbre', async ({ page }) => {
  const { erreurs, appels } = await ouvrirEditeur(page);
  await definirZone(page);
  // Éléments Overpass en degrés, calculés depuis des coordonnées Lambert-93 de la zone
  await page.evaluate(async () => {
    const { projection } = await import('./js/geo.js');
    const P = projection('EPSG:2154');
    const g = (x, y) => { const [lon, lat] = P.versGeo(x, y); return { lon, lat }; };
    const anneau = (x0, y0, x1, y1) => [g(x0, y0), g(x1, y0), g(x1, y1), g(x0, y1), g(x0, y0)];
    window.__osm = { elements: [
      { type: 'way', id: 1, tags: { highway: 'footway' }, geometry: [g(670500, 6811800), g(670800, 6811850)] },
      { type: 'way', id: 2, tags: { building: 'yes' }, geometry: anneau(670600, 6812000, 670615, 6812010) },
      { type: 'relation', id: 3, tags: { type: 'multipolygon', natural: 'water' }, members: [
        { type: 'way', role: 'outer', geometry: anneau(670800, 6811700, 670900, 6811800) },
        { type: 'way', role: 'inner', geometry: anneau(670840, 6811740, 670860, 6811760) }] },
      { type: 'node', id: 4, lon: g(670650, 6811950).lon, lat: g(670650, 6811950).lat, tags: { natural: 'tree' } },
      { type: 'way', id: 5, tags: { highway: 'path' }, geometry: [g(680000, 6820000), g(680100, 6820100)] }, // hors zone
    ] };
  });
  await page.click('[data-onglet=donnees]');
  await page.click('[data-action=osm]');
  await attendreMessage(page, /Import OpenStreetMap : \d+ objets créés/);
  expect(appels.overpass).toBe(1);
  const l = await objets(page);
  expect(l.map(o => o.sym).sort()).toEqual(['301', '418', '505', '521']);
  expect(l.find(o => o.sym === '301').trous).toHaveLength(1);
  const [[x, y]] = l.find(o => o.sym === '418').pts;
  expect(Math.abs(x - 670650)).toBeLessThan(0.05);
  expect(Math.abs(y - 6811950)).toBeLessThan(0.05);
  expect(erreurs).toEqual([]);
});

test('nuage LAZ : MNT, végétation, bâtiments, eau', async ({ page }) => {
  const { erreurs } = await ouvrirEditeur(page);
  await page.click('[data-onglet=lidar]');
  const [choix] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-action=ouvrir-laz]')]);
  await choix.setFiles(LAZ);
  await attendreMessage(page, /points traités/);
  expect(await page.inputValue('#v-methode')).toBe('laz');
  // la zone de travail prend l'emprise du nuage
  const zone = await page.evaluate(() => window.editeur.carte.meta.zone);
  expect(zone[0]).toBeCloseTo(670500, -1); expect(zone[3]).toBeCloseTo(6811920, -1);

  await page.click('[data-action=courbes]');
  await attendreMessage(page, /Courbes de niveau : \d+ objets créés/);
  await page.click('[data-action=batiments-laz]');
  await attendreMessage(page, /Bâtiments LiDAR : \d+ objets créés/);
  await page.click('[data-action=eau-laz]');
  await attendreMessage(page, /Eau LiDAR : \d+ objets créés/);
  const l = await objets(page);
  expect(compter(l, '101') + compter(l, '102')).toBeGreaterThan(0);
  const bat = l.find(o => o.sym === '521');
  expect(bat).toBeTruthy();
  const cx = bat.pts.reduce((s, p) => s + p[0], 0) / bat.pts.length, cy = bat.pts.reduce((s, p) => s + p[1], 0) / bat.pts.length;
  expect(Math.abs(cx - 670526)).toBeLessThan(3); expect(Math.abs(cy - 6811895)).toBeLessThan(3);
  expect(compter(l, '301')).toBe(1);
  expect(erreurs).toEqual([]);
});

test('fichiers : enregistrer, rouvrir, exporter en GeoJSON et PNG, restauration automatique', async ({ page }) => {
  const { erreurs } = await ouvrirEditeur(page);
  await page.evaluate(() => {
    const a = window.editeur;
    a.carte.modifier('test', { ajouter: [
      { sym: '505', pts: [[670500, 6811800], [670600, 6811850]] },
      { sym: '406', pts: [[670500, 6811900], [670600, 6811900], [670550, 6811980]] },
      { sym: '901', pts: [[670520, 6811820]], texte: 'Étang' },
    ] });
    a.vue.cadrer([670450, 6811750, 670650, 6812000]); a.demanderRendu();
  });

  // Enregistrer (Ctrl+S) → fichier .carte.json
  await page.locator('#carte').focus();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  expect(dl.suggestedFilename()).toMatch(/\.carte\.json$/);
  const fichier = test.info().outputPath('test.carte.json');
  await dl.saveAs(fichier);
  const j = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  expect(j.format).toBe('carto-editeur');
  expect(j.objets).toHaveLength(3);

  // GeoJSON
  const [dg] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.querySelector('[data-action=export-geojson]').click())]);
  const gj = JSON.parse(fs.readFileSync(await dg.path(), 'utf8'));
  expect(gj.features.map(f => f.geometry.type)).toEqual(['LineString', 'Polygon', 'Point']);
  expect(gj.features[2].properties.texte).toBe('Étang');

  // PNG géoréférencé + fichier de calage
  await page.evaluate(() => document.querySelector('[data-action=export-png]').click());
  await expect(page.locator('#dlg-export')).toBeVisible();
  const telechargements = [];
  page.on('download', d => telechargements.push(d.suggestedFilename()));
  await page.click('#dlg-export .principal');
  await expect.poll(() => telechargements.sort().join(' ')).toMatch(/\.pgw .*\.png|\.png .*\.pgw/);

  // Nouvelle carte puis réouverture du fichier
  page.once('dialog', d => d.accept());
  await page.evaluate(() => document.querySelector('[data-action=nouveau]').click());
  await expect.poll(() => page.evaluate(() => window.editeur.carte.liste.length)).toBe(0);
  const [choix] = await Promise.all([page.waitForEvent('filechooser'), page.evaluate(() => document.querySelector('[data-action=ouvrir]').click())]);
  await choix.setFiles(fichier);
  await expect.poll(() => page.evaluate(() => window.editeur.carte.liste.length)).toBe(3);

  // Restauration automatique après rechargement (IndexedDB)
  await page.waitForTimeout(2000);
  await page.reload();
  await page.waitForFunction(() => window.editeur?.pret);
  await expect.poll(() => page.evaluate(() => window.editeur.carte.liste.map(o => o.sym).join(','))).toBe('505,406,901');
  expect(erreurs).toEqual([]);
});

test('recherche de lieu (géocodage simulé) : la vue se centre sur le résultat', async ({ page }) => {
  const { erreurs } = await ouvrirEditeur(page);
  await page.fill('#lieu', 'Fontainebleau');
  await page.press('#lieu', 'Enter');
  await expect.poll(async () => {
    const [x, y] = await page.evaluate(() => [window.editeur.vue.cx, window.editeur.vue.cy]);
    const [lon, lat] = await page.evaluate(async ([x, y]) => (await import('./js/geo.js')).projection('EPSG:2154').versGeo(x, y), [x, y]);
    return Math.abs(lon - 2.70) < 0.01 && Math.abs(lat - 48.40) < 0.01;
  }).toBe(true);
  expect(erreurs).toEqual([]);
});
