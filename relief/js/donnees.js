// Relief, hauteur des arbres et photo aérienne : services ouverts de l'IGN (Géoplateforme).
import { Grille } from './geometrie.js';

const WMS = 'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&EXCEPTIONS=text/xml';
const couche = (nom, b, epsg, w, h, format) => `${WMS}&CRS=EPSG:${epsg}&BBOX=${b.x0},${b.y0},${b.x1},${b.y1}&LAYERS=${nom}&WIDTH=${w}&HEIGHT=${h}&FORMAT=${format}`;

async function grilleWms(noms, b, epsg, res, min) {
  const L = b.x1 - b.x0, H = b.y1 - b.y0, w = Math.round(L / res), h = Math.round(H / res);
  for (const nom of noms) {
    try {
      const r = await fetch(couche(nom, b, epsg, w, h, 'image/x-bil;bits=32'));
      if (!r.ok) continue;
      const buf = await r.arrayBuffer();
      if (buf.byteLength !== w * h * 4) continue;
      const a = new Float32Array(buf);
      let vides = 0;
      for (let k = 0; k < a.length; k++) if (!(a[k] > min && a[k] < 5000)) { a[k] = NaN; vides++; }
      if (vides > a.length * 0.2) continue;
      if (vides) boucher(a, w, h);
      return new Grille(a, w, h, res);
    } catch { /* couche suivante */ }
  }
  return null;
}
function boucher(a, w, h) {
  for (const sens of [1, -1]) for (let n = 0, k = sens > 0 ? 0 : w * h - 1; n < w * h; n++, k += sens) {
    if (a[k] === a[k]) continue;
    const u = a[k - sens], v = a[k - sens * w];
    a[k] = u === u ? u : v;
  }
  for (let k = 0; k < a.length; k++) if (a[k] !== a[k]) a[k] = 0;
}

export async function chargerTerrain(b, geo) {
  if (!geo.reel) return { mnt: null, mnh: null, photo: null };
  const cote = Math.max(b.x1 - b.x0, b.y1 - b.y0), res = Math.max(1, Math.ceil((cote / 3500) * 2) / 2);
  const suf = geo.epsg === 2154 ? ['LAMB93'] : [], lidar = t => suf.map(s => `IGNF_LIDAR-HD_${t}_ELEVATION.ELEVATIONGRIDCOVERAGE.${s}`);
  const [mnt, mnh, photo] = await Promise.all([
    grilleWms([...lidar('MNT'), 'ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES'], b, geo.epsg, res, -400),
    grilleWms(lidar('MNH'), b, geo.epsg, res, -50),
    chargerPhoto(b, geo.epsg),
  ]);
  return { mnt, mnh, photo };
}
async function chargerPhoto(b, epsg) {
  const L = b.x1 - b.x0, H = b.y1 - b.y0, f = 4096 / Math.max(L, H);
  try {
    const r = await fetch(couche('HR.ORTHOIMAGERY.ORTHOPHOTOS', b, epsg, Math.round(L * f), Math.round(H * f), 'image/jpeg'));
    return r.ok && /image/.test(r.headers.get('content-type')) ? await createImageBitmap(await r.blob()) : null;
  } catch { return null; }
}

// WGS84 → Lambert-93 (projection conique, ellipsoïde GRS80), pour les circuits IOF XML
export function lambert93(lon, lat) {
  const e = 0.0818191910428158, r = Math.PI / 180, n = 0.725607765053267, C = 11754255.4261, X = 700000, Y = 12655612.0499;
  const f = lat * r, L = Math.log(Math.tan(Math.PI / 4 + f / 2) * ((1 - e * Math.sin(f)) / (1 + e * Math.sin(f))) ** (e / 2));
  const R = C * Math.exp(-n * L), t = n * (lon - 3) * r;
  return [X + R * Math.sin(t), Y - R * Math.cos(t)];
}
