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

// Page Analyse GPX
const htmlAnalyse = fs.readFileSync(path.join(ROOT, 'analyse.html'), 'utf8');
const locauxAnalyse = [...htmlAnalyse.matchAll(/(?:src|href)="((?:js|css)\/[^"?]+)(?:\?v=([^"]*))?"/g)].map(m => ({ fichier: m[1], v: m[2] }));

test('analyse.html : fichiers JS/CSS présents, même numéro de version que index.html', () => {
  expect(locauxAnalyse.length).toBeGreaterThan(2);
  for (const { fichier, v } of locauxAnalyse) {
    expect(fs.existsSync(path.join(ROOT, fichier)), fichier).toBe(true);
    expect(v, fichier).toBe(locaux[0].v);
  }
});

test('js/ : aucun fichier oublié dans index.html ou analyse.html', () => {
  const references = new Set([...locaux, ...locauxAnalyse].map(l => l.fichier));
  for (const f of fs.readdirSync(path.join(ROOT, 'js'))) expect(references.has('js/' + f), 'js/' + f).toBe(true);
});

test('index.html : description et aperçu de partage (image présente)', () => {
  for (const m of ['name="description"', 'property="og:title"', 'property="og:description"', 'property="og:image"', 'rel="icon"'])
    expect(html, m).toContain(m);
  const image = html.match(/og:image" content="https:\/\/rfiette\.github\.io\/carto\/([^"]+)"/)[1];
  expect(fs.existsSync(path.join(ROOT, image)), image).toBe(true);
});
