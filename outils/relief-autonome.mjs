// Regroupe la page Relief, une carte OCAD et les données de l'IGN dans un seul fichier HTML.
// Usage : node outils/relief-autonome.mjs carte.ocd sortie.html ["E,N E,N …" : circuit en Lambert-93]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const [, , source, sortie, circuit = ''] = process.argv;
if (!source || !sortie) { console.error('Usage : node outils/relief-autonome.mjs carte.ocd sortie.html ["E,N E,N …"]'); process.exit(1); }
const R = join(dirname(fileURLToPath(import.meta.url)), '..', 'relief'), tmp = mkdtempSync(join(tmpdir(), 'relief-'));
const paquet = (entree, format) => {
  const f = join(tmp, basename(entree));
  execFileSync('npx', ['--yes', 'esbuild@0.25.0', entree, '--bundle', '--minify', `--format=${format}`, '--outfile=' + f, '--log-level=error'], { stdio: 'inherit' });
  return readFileSync(f, 'utf8');
};
const calcul = paquet(join(R, 'js/calcul.js'), 'iife');
const app = paquet(join(R, 'js/app.js'), 'esm');
// Modules lus en paquet temporaire : ce dépôt n'est pas déclaré « type: module »
const entree = join(tmp, 'lecture-entree.mjs');
writeFileSync(entree, `export { lireOcad } from ${JSON.stringify(join(R, 'js/ocad.js'))}; export { emprise } from ${JSON.stringify(join(R, 'js/terrain.js'))};`);
execFileSync('npx', ['--yes', 'esbuild@0.25.0', entree, '--bundle', '--format=esm', '--outfile=' + join(tmp, 'lecture.mjs'), '--log-level=error'], { stdio: 'inherit' });
const { lireOcad, emprise } = await import(pathToFileURL(join(tmp, 'lecture.mjs')));

const ocd = readFileSync(source), carte = lireOcad(ocd.buffer.slice(ocd.byteOffset, ocd.byteOffset + ocd.length));
if (carte.geo.epsg !== 2154) throw new Error('Carte non géoréférencée en Lambert-93.');
const b = emprise(carte.objets), L = b.x1 - b.x0, H = b.y1 - b.y0;
const wms = async (couche, w, h, format) => {
  const u = `https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&CRS=EPSG:2154&BBOX=${b.x0},${b.y0},${b.x1},${b.y1}&LAYERS=${couche}&WIDTH=${w}&HEIGHT=${h}&FORMAT=${format}`;
  // curl plutôt que fetch : il suit la configuration de proxy du système
  return execFileSync('curl', ['-fsS', '--retry', '3', '-m', '180', u], { maxBuffer: 1 << 28 });
};
const flottants = buf => new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
const rm = Math.max(2, Math.ceil(Math.max(L, H) / 2500)), wm = Math.round(L / rm), hm = Math.round(H / rm);
const rh = Math.max(1, Math.ceil((Math.max(L, H) / 3500) * 2) / 2), wh = Math.round(L / rh), hh = Math.round(H / rh), f = 4096 / Math.max(L, H);
const lidar = t => `IGNF_LIDAR-HD_${t}_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93`;
const mnt = flottants(await wms(lidar('MNT'), wm, hm, 'image/x-bil;bits=32')), mnh = flottants(await wms(lidar('MNH'), wh, hh, 'image/x-bil;bits=32'));
if (mnt.length !== wm * hm || mnt.some(v => !(v > -400 && v < 5000))) throw new Error('Relief LiDAR HD indisponible ou incomplet sur cette zone.');
const photo = await wms('HR.ORTHOIMAGERY.ORTHOPHOTOS', Math.round(L * f), Math.round(H * f), 'image/jpeg');

const dm = new Uint8Array(mnt.length * 2);
for (let k = 0, avant = 0; k < mnt.length; k++) { const v = Math.round(mnt[k] * 10) & 65535, d = (v - avant) & 65535; dm[k] = d & 255; dm[k + mnt.length] = d >> 8; avant = v; }
const haut = Uint8Array.from(mnh, v => Math.max(0, Math.min(255, Math.round((v > -50 ? v : 0) * 5))));
const gz = a => gzipSync(a, { level: 9 }).toString('base64');
const donnees = {
  nom: basename(source), ocd: ocd.toString('base64'), mnt: { w: wm, h: hm, res: L / wm, d: gz(dm) }, mnh: { w: wh, h: hh, res: L / wh, d: gz(haut) },
  photo: photo.toString('base64'), circuit: circuit.trim() ? circuit.trim().split(/\s+/).map(p => p.split(',').map(Number)) : [],
};
const js = s => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const page = readFileSync(join(R, 'index.html'), 'utf8')
  .replace(/<link rel="(icon|stylesheet)"[^>]*>\n?/g, '')
  .replace('</head>', () => `<style>${readFileSync(join(R, 'relief.css'), 'utf8')}</style>\n</head>`)
  .replace('<section id="accueil">', '<section id="accueil" hidden>')
  .replace(/<script type="module"[^>]*><\/script>/, () => `<script>window.__CALCUL=${js(JSON.stringify(calcul))};window.__AUTONOME=${js(JSON.stringify(donnees))};</script>\n<script type="module">${js(app)}</script>`);
writeFileSync(sortie, page);
console.log(`${sortie} : ${(page.length / 1e6).toFixed(1)} Mo`);
