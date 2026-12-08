// Outils communs aux tests : servir le site depuis le disque et attendre le chargement.
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://carto.test/';
const COURSES_FIXTURE = path.join(__dirname, 'fixtures', 'courses.csv');

async function ouvrirSite(page) {
  const erreurs = [];
  page.on('pageerror', e => erreurs.push(e.message));

  // Site servi depuis les fichiers du dépôt
  await page.route(SITE + '**', route => {
    const f = path.join(ROOT, decodeURIComponent(new URL(route.request().url()).pathname));
    if (fs.existsSync(f) && fs.statSync(f).isFile()) route.fulfill({ path: f });
    else route.fulfill({ status: 404, body: '' });
  });
  // Courses : fichier de test au lieu de la feuille Google publiée
  await page.route('https://docs.google.com/spreadsheets/**', route =>
    route.fulfill({ path: COURSES_FIXTURE, contentType: 'text/csv; charset=utf-8' }));
  // Inutile pour les tests (et plus rapide sans) : tuiles de fond, polices et connexion Google
  await page.route(/(arcgisonline\.com|tile\.openstreetmap\.org|basemaps\.cartocdn\.com|accounts\.google\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)/,
    route => route.abort());

  await page.goto(SITE + 'index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => typeof obsCharges !== 'undefined' && obsCharges && coursesChargees,
    null, { timeout: 200_000, polling: 500 });
  return erreurs;
}

// Nombre de polygones affichés (non masqués par les filtres)
const polygonesVisibles = page => page.evaluate(() =>
  [...document.querySelectorAll('path.leaflet-interactive')].filter(e => e.style.display !== 'none').length);

module.exports = { ouvrirSite, polygonesVisibles };
