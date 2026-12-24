// Page Relief : carte OCAD fictive, réponses de l'IGN simulées.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { ocadFictif } = require('./ocad-fictif');

const ROOT = path.resolve(__dirname, '..'), SITE = 'https://carto.test/relief/';
test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }, viewport: { width: 1200, height: 750 } });

// 800 × 500 m de forêt. Une falaise infranchissable coupe la carte (x = 400, de y = 60 à y = 500, passage au sud) ;
// un chemin fait le tour par le sud.
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const CARTE = [
  { sym: 405000, type: 3, pts: rect(0, 0, 800, 500) },
  { sym: 201000, type: 2, pts: [[400, 60], [400, 500]] },
  { sym: 505000, type: 2, pts: [[100, 260], [100, 30], [700, 30], [700, 260]] },
  { sym: 408000, type: 3, pts: rect(150, 60, 380, 200) },
  { sym: 204000, type: 1, pts: [[250, 300]] },
  { sym: 521000, type: 3, pts: rect(600, 400, 615, 412) },
  { sym: 709000, type: 3, pts: rect(500, 300, 560, 360), statut: 0 }, // supprimé dans OCAD : à ignorer
];

async function ouvrir(page, { ign = true } = {}) {
  const erreurs = [], demandes = [];
  page.on('pageerror', e => erreurs.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.route('https://carto.test/**', r => {
    let f = path.join(ROOT, decodeURIComponent(new URL(r.request().url()).pathname));
    if (f.endsWith(path.sep)) f += 'index.html';
    if (fs.existsSync(f)) r.fulfill({ path: f }); else r.fulfill({ status: 404, body: '' });
  });
  await page.route('https://data.geopf.fr/**', r => {
    const u = new URL(r.request().url()), q = k => u.searchParams.get(k), w = +q('WIDTH'), h = +q('HEIGHT');
    demandes.push({ methode: r.request().method(), couche: q('LAYERS') });
    if (!ign || q('LAYERS').includes('ORTHO')) return r.fulfill({ status: 404, body: '' });
    const a = new Float32Array(w * h).map((_, k) => (q('LAYERS').includes('MNH') ? (Math.abs(((k % w) % 8) - 4) < 2 && Math.abs((Math.floor(k / w) % 8) - 4) < 2 ? 12 : 0) /* cimes de 3 m tous les 8 m */ : 1000 + (k % w) * 0.02));
    r.fulfill({ body: Buffer.from(a.buffer), contentType: 'image/x-bil;bits=32', headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto(SITE);
  return { erreurs, demandes };
}
const deposer = (page, buffer, name = 'Fictive.ocd') => page.setInputFiles('#fichier', { name, mimeType: 'application/octet-stream', buffer });
const chargee = page => page.waitForFunction(() => window.__relief && document.getElementById('attente').hidden, null, { timeout: 60_000 });
// Postes donnés en mètres depuis le coin sud-ouest de la carte fictive
const poser = (page, l) => page.evaluate(l => { const { vue, etat } = window.__relief, { b } = etat().carte; for (const [x, y] of l) vue.surPoser({ x: 652000 + x - b.x0, y: b.y1 - 6862000 - y }); }, l);
const resultat = (page, i) => page.evaluate(i => { const { legs, carte: { b } } = window.__relief.etat(), v = {}; for (const s of ['rapide', 'chemin', 'autre']) { const t = legs[i].r[s]; v[s] = t && { temps: t.temps, distance: t.distance, chemin: t.chemin, pts: t.pts.map(([x, y]) => [x + b.x0 - 652000, b.y1 - y - 6862000]) }; } return v; }, i);

test('relief : la falaise est contournée et les itinéraires sont comparés', async ({ page }) => {
  const { erreurs, demandes } = await ouvrir(page);
  await deposer(page, ocadFictif(CARTE)); await chargee(page);
  await expect(page.locator('#infos')).toContainText('1:10');
  await expect(page.locator('#infos')).toContainText('arbres');
  await poser(page, [[200, 300], [600, 300]]);
  await expect(page.locator('[data-iti=rapide]')).toBeVisible();
  const r = await resultat(page, 1);
  // Passage obligé au sud de la falaise (y < 60), donc bien plus long que les 400 m à vol d'oiseau
  const passage = r.rapide.pts.findIndex(([x]) => x > 400);
  expect(Math.min(r.rapide.pts[passage][1], r.rapide.pts[passage - 1][1])).toBeLessThan(62);
  expect(r.rapide.distance).toBeGreaterThan(600);
  for (const s of ['chemin', 'autre']) if (r[s]) expect(r[s].temps).toBeGreaterThanOrEqual(r.rapide.temps);
  if (r.chemin) expect(r.chemin.chemin).toBeGreaterThan(r.rapide.chemin);
  // Ne poser un poste que d'un côté : tout droit en forêt, 200 m à 270 s/km ÷ 0,76, pente négligeable
  await poser(page, [[600, 480]]);
  await page.waitForFunction(() => window.__relief.etat().legs[2]?.r);
  const d = (await resultat(page, 2)).rapide;
  expect(d.distance).toBeLessThan(200); expect(d.temps).toBeGreaterThan(58); expect(d.temps).toBeLessThan(72);
  expect(demandes.every(q => q.methode === 'GET')).toBe(true); // rien n'est envoyé à part la zone demandée
  expect(erreurs).toEqual([]);
});

test('relief : allure, masquage, placement à la souris et mémoire du circuit', async ({ page }) => {
  await ouvrir(page); await deposer(page, ocadFictif(CARTE)); await chargee(page);
  const v = await page.locator('#vue').boundingBox();
  await page.mouse.click(v.x + v.width * 0.4, v.y + v.height * 0.55);
  await page.mouse.click(v.x + v.width * 0.4, v.y + v.height * 0.7);
  const temps = page.locator('[data-iti=rapide] strong');
  await expect(temps).toBeVisible();
  const avant = await temps.textContent();
  await page.locator('#reglages summary').click();
  await page.locator('[data-r=allure]').fill('540');
  await expect(temps).not.toHaveText(avant);
  await page.locator('[data-iti=rapide]').click();
  await expect(page.locator('[data-iti=rapide]')).toHaveAttribute('aria-pressed', 'false');
  await page.reload(); await deposer(page, ocadFictif(CARTE)); await chargee(page);
  await expect(page.locator('.leg')).toHaveCount(1); // circuit retrouvé
  await page.click('#b-effacer');
  await expect(page.locator('#legs .vide')).toBeVisible();
});

test('relief : circuit IOF XML', async ({ page }) => {
  await ouvrir(page); await deposer(page, ocadFictif(CARTE)); await chargee(page);
  // Positions converties à part avec proj4 : départ en 652200 / 6862250
  const c = (id, lng, lat) => `<Control><Id>${id}</Id><Position lng="${lng}" lat="${lat}"/></Control>`;
  const xml = `<?xml version="1.0"?><CourseData xmlns="http://www.orienteering.org/datastandard/3.0"><RaceCourseData>${c('S1', 2.348510, 48.858511)}${c('31', 2.350145, 48.858520)}${c('F1', 2.350133, 48.859509)}
    <Course><Name>Test &lt;b&gt;</Name>${['S1', '31', 'F1'].map(i => `<CourseControl><Control>${i}</Control></CourseControl>`).join('')}</Course></RaceCourseData></CourseData>`;
  await page.setInputFiles('#xml', { name: 'c.xml', mimeType: 'text/xml', buffer: Buffer.from(xml) });
  await expect(page.locator('.leg')).toHaveCount(2);
  const p = await page.evaluate(() => { const { postes, carte: { b } } = window.__relief.etat(); return [postes[0].x + b.x0, b.y1 - postes[0].y]; });
  expect(Math.abs(p[0] - 652200)).toBeLessThan(1); expect(Math.abs(p[1] - 6862250)).toBeLessThan(1);
});

test('relief : messages clairs quand la carte ou le relief manque', async ({ page }) => {
  await ouvrir(page, { ign: false });
  await deposer(page, Buffer.from('bonjour'.repeat(20)), 'faux.ocd');
  await expect(page.locator('#erreur')).toContainText("n'est pas un fichier OCAD");
  await deposer(page, ocadFictif(CARTE, { version: 11 }));
  await expect(page.locator('#erreur')).toContainText('version 11');
  await deposer(page, ocadFictif(CARTE, { geo: false })); await chargee(page);
  await expect(page.locator('#erreur')).toContainText("n'est pas géoréférencée");
  await deposer(page, ocadFictif(CARTE), 'B.ocd');
  await expect(page.locator('#erreur')).toContainText("L'IGN n'a pas fourni");
});

test('relief : utilisable sur un téléphone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await ouvrir(page); await deposer(page, ocadFictif(CARTE)); await chargee(page);
  await poser(page, [[200, 300], [600, 300]]);
  await expect(page.locator('[data-iti=rapide]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

// Trace GPX : points [x, y, seconde] en mètres depuis le coin sud-ouest de la carte fictive.
// Conversion linéaire Lambert-93 → WGS84 autour de 652000 / 6862000, calculée à part avec proj4 (erreur < 0,1 m).
const gpx = (l, heure = '09:00:00', nom = 'x') => `<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk><name>${nom}</name><trkseg>${l.map(([x, y, s]) =>
  `<trkpt lat="${LATLON[1] + x * LATLON[3] + y * LATLON[5]}" lon="${LATLON[0] + x * LATLON[2] + y * LATLON[4]}"><ele>1</ele>${s === null ? '' : `<time>${new Date(Date.parse(`2026-05-01T${heure}Z`) + s * 1000).toISOString()}</time>`}</trkpt>`).join('')}</trkseg></trk></gpx>`;
const LATLON = [2.34581196, 48.85624814, 1.362831e-5, 7.388524e-8, -1.129200e-7, 8.992885e-6];
// Ligne droite entre deux points, un point toutes les 5 s
const aller = (a, b, t0, t1) => { const l = []; for (let t = t0; t <= t1; t += 5) { const u = (t - t0) / (t1 - t0); l.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, t]); } return l; };
const fichier = (name, texte) => ({ name, mimeType: 'application/gpx+xml', buffer: Buffer.from(texte) });

test('relief : relecture des coureurs, temps par interposte et calage des départs', async ({ page }) => {
  const { erreurs } = await ouvrir(page); await deposer(page, ocadFictif(CARTE)); await chargee(page);
  await poser(page, [[100, 250], [300, 250], [300, 100]]); // D, 1, A
  await page.click('#o-coureurs');
  await expect(page.locator('#coureurs')).toContainText('Ajoutez les traces GPX');
  // Alice attend 60 s au départ, met 100 s puis 50 s ; un saut de GPS à écarter. Bob part 5 min après, 80 s, et ne va pas à l'arrivée.
  const alice = [...aller([100, 250], [100, 250], 0, 60), ...aller([100, 250], [300, 250], 65, 160), ...aller([300, 250], [300, 100], 165, 210)];
  alice[20] = [900, 900, alice[20][2]];
  const bob = [...aller([100, 250], [300, 250], 0, 80), ...aller([300, 250], [380, 330], 85, 140)];
  await page.setInputFiles('#gpx', [fichier('Alice_Martin.gpx', gpx(alice)), fichier('Bob <i>.gpx', gpx(bob, '09:05:00'))]);
  await expect(page.locator('#coureurs tbody tr')).toHaveCount(2);
  const p = await page.evaluate(() => window.__relief.replay.coureurs.map(c => ({ nom: c.nom, passages: c.passages, dist: c.trace.D[c.trace.n - 1] })));
  expect(p.map(c => c.nom)).toEqual(['Alice Martin', 'Bob <i>']);
  expect(Math.abs(p[0].passages[1] - p[0].passages[0] - 100)).toBeLessThan(8);
  expect(Math.abs(p[0].passages[2] - p[0].passages[1] - 50)).toBeLessThan(5);
  expect(p[0].dist).toBeLessThan(365); // le saut de GPS n'est pas compté
  expect(p[1].passages[2]).toBeNull();
  await page.click('[data-pas="-1"]');
  await expect(page.locator('#coureurs tbody tr').first()).toContainText('Bob'); // le plus rapide sur D → 1
  await page.click('[data-pas="1"]');
  await expect(page.locator('#coureurs tbody tr').first()).toContainText('Alice');
  await expect(page.locator('#coureurs tbody tr').nth(1)).toContainText('—');

  // Position des coureurs selon le calage choisi (mètres depuis le coin sud-ouest)
  const ou = t => page.evaluate(t => { const { replay, etat } = window.__relief, { b } = etat().carte; return replay.coureurs.map(c => { const [x, y] = c.trace.position(t + c.decal); return [Math.round(x + b.x0 - 652000), Math.round(b.y1 - y - 6862000)]; }); }, t);
  let q = await ou(40); expect(Math.abs(q[0][0] - 180)).toBeLessThan(18); expect(Math.abs(q[1][0] - 200)).toBeLessThan(18);
  await page.selectOption('#t-calage', 'reel');
  q = await ou(300); expect(q[0][1]).toBeLessThan(105); expect(q[1][0]).toBeLessThan(110); // Alice est arrivée quand Bob part
  await page.selectOption('#t-calage', 'poste');
  q = await ou(0); expect(Math.abs(q[0][0] - q[1][0])).toBeLessThan(15); // ensemble au poste 1

  await page.selectOption('#t-calage', 'depart'); await page.selectOption('#t-vitesse', '30');
  await page.click('#t-jouer');
  await expect.poll(() => page.evaluate(() => window.__relief.replay.t)).toBeGreaterThan(20);
  for (const c of ['suivre', 'yeux']) {
    await page.click(`[data-camera=${c}]`); await page.evaluate(() => { const { replay } = window.__relief; replay.jouer(false); replay.t = 30; replay.sale = true; });
    await expect.poll(() => page.evaluate(() => { const { vue, replay } = window.__relief, c = replay.coureurs[replay.choisi], [x, y] = c.trace.position(replay.t + c.decal); return vue.camera.position.distanceTo(vue.pos(x, y)); })).toBeLessThan(c === 'yeux' ? 2.5 : 120);
  }
  await page.click('[data-oter="1"]');
  await expect(page.locator('#coureurs tbody tr')).toHaveCount(1);
  await page.click('#o-itis');
  await expect(page.locator('#temps')).toBeHidden(); await expect(page.locator('[data-iti=rapide]')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('relief : traces inutilisables signalées, coureurs simulés annoncés comme tels', async ({ page }) => {
  await ouvrir(page); await deposer(page, ocadFictif(CARTE)); await chargee(page);
  await page.click('#o-coureurs');
  await page.click('#b-demo'); await expect(page.locator('#erreur')).toContainText('circuit');
  const l = aller([100, 250], [300, 250], 0, 80);
  await page.setInputFiles('#gpx', [fichier('a.gpx', gpx(l.map(([x, y]) => [x, y, null]))), fichier('b.gpx', '<html></html>'), fichier('c.gpx', gpx(l.map(([x, y, t]) => [x + 9000, y, t])))]);
  await expect(page.locator('#erreur')).toContainText('a.gpx ne contient pas de trace avec des heures');
  await expect(page.locator('#erreur')).toContainText("b.gpx n'est pas un fichier GPX");
  await expect(page.locator('#erreur')).toContainText('en dehors de la carte');
  await page.click('#erreur-ok');
  await poser(page, [[200, 300], [600, 300], [650, 450]]);
  await page.waitForFunction(() => window.__relief.etat().legs.slice(1).every(l => l.r));
  await page.click('#b-demo');
  await expect(page.locator('#coureurs tbody tr')).toHaveCount(4);
  await expect(page.locator('#coureurs')).toContainText('pas de vraies traces');
  expect(await page.evaluate(() => window.__relief.replay.coureurs.every(c => !c.passages.includes(null)))).toBe(true);
});
