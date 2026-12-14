// Vérifications sans navigateur sur les fichiers du site.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const locaux = [...html.matchAll(/(?:src|href)="((?:js|css)\/[^"?]+)(?:\?v=([^"]*))?"/g)].map(m => ({ fichier: m[1], v: m[2] }));

test('index.html : chaque fichier JS/CSS référencé existe', () => {
  expect(locaux.length).toBeGreaterThan(5);
  for (const { fichier } of locaux) expect(fs.existsSync(path.join(ROOT, fichier)), fichier).toBe(true);
});

test('index.html : tous les fichiers JS/CSS portent le même numéro de version (?v=)', () => {
  const versions = new Set(locaux.map(l => l.v));
  expect([...versions].every(Boolean), 'chaque fichier doit avoir ?v=').toBe(true);
  expect(versions.size).toBe(1);
});

test('js/ : aucun fichier oublié dans index.html', () => {
  const references = new Set(locaux.map(l => l.fichier));
  for (const f of fs.readdirSync(path.join(ROOT, 'js'))) expect(references.has('js/' + f), 'js/' + f).toBe(true);
});

test('index.html : description et aperçu de partage (image présente)', () => {
  for (const m of ['name="description"', 'property="og:title"', 'property="og:description"', 'property="og:image"', 'rel="icon"'])
    expect(html, m).toContain(m);
  const image = html.match(/og:image" content="https:\/\/rfiette\.github\.io\/carto\/([^"]+)"/)[1];
  expect(fs.existsSync(path.join(ROOT, image)), image).toBe(true);
});

// Éditeur (editeur/) : les modules s'importent entre eux ; chaque référence locale porte le même ?v=
// pour qu'un visiteur ne mélange jamais des modules d'anciennes et de nouvelles versions.
test('editeur/ : même numéro de version (?v=) sur la page et sur tous les imports de modules', () => {
  const DOSSIER = path.join(ROOT, 'editeur');
  const page = fs.readFileSync(path.join(DOSSIER, 'index.html'), 'utf8');
  const refs = [...page.matchAll(/(?:src|href)="((?:js|css)\/[^"?]+)(?:\?v=([^"]*))?"/g)].map(m => ({ fichier: m[1], v: m[2], ou: 'index.html' }));
  const modules = fs.readdirSync(path.join(DOSSIER, 'js')).filter(f => f.endsWith('.js'));
  for (const f of modules) {
    const src = fs.readFileSync(path.join(DOSSIER, 'js', f), 'utf8');
    for (const m of src.matchAll(/(?:from |new URL\()'\.\/([^'?]+)(?:\?v=([^']*))?'/g)) refs.push({ fichier: 'js/' + m[1], v: m[2], ou: 'js/' + f });
  }
  for (const r of refs) {
    expect(fs.existsSync(path.join(DOSSIER, r.fichier)), `${r.fichier} (dans ${r.ou})`).toBe(true);
    expect(r.v, `${r.fichier} sans ?v= dans ${r.ou}`).toBeTruthy();
  }
  expect(new Set(refs.map(r => r.v)).size, 'numéros ?v= différents').toBe(1);
  // chaque module est utilisé
  const utilises = new Set(refs.map(r => r.fichier));
  for (const f of modules) expect(utilises.has('js/' + f), 'js/' + f + ' jamais importé').toBe(true);
});
