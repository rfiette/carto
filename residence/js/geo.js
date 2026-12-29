// Géométrie locale en mètres et course du soleil.
const R = 111320;
export const repere = (lon0, lat0) => { const k = Math.cos(lat0 * Math.PI / 180); return ([lon, lat]) => [(lon - lon0) * R * k, (lat - lat0) * 110574]; };
export function distSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  const x = a[0] + t * dx, y = a[1] + t * dy;
  return [Math.hypot(p[0] - x, p[1] - y), [x, y]];
}
const croise = (a, b, c, d) => {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
};
export const anneaux = g => g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map(p => p[0]);
export const lignes = g => g.type === 'LineString' ? [g.coordinates] : g.coordinates;
export function dansAnneau([x, y], a) {
  let d = false;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++)
    if ((a[i][1] > y) !== (a[j][1] > y) && x < (a[j][0] - a[i][0]) * (y - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0]) d = !d;
  return d;
}
/** Distance d'un anneau (parcelle) à une ligne, en mètres, coordonnées déjà projetées. 0 si elles se touchent. */
export function distAnneauLigne(an, li) {
  let m = Infinity;
  for (let i = 1; i < li.length; i++) for (let j = 1; j < an.length; j++) {
    if (croise(an[j - 1], an[j], li[i - 1], li[i])) return 0;
    m = Math.min(m, distSeg(li[i], an[j - 1], an[j])[0], distSeg(an[j], li[i - 1], li[i])[0]);
  }
  return dansAnneau(li[0], an) ? 0 : m;
}
export const aire = an => Math.abs(an.reduce((s, [x, y], i) => { const [u, v] = an[(i + 1) % an.length]; return s + x * v - u * y; }, 0)) / 2;
export function centre(an) {
  let a = 0, x = 0, y = 0;
  const [x0, y0] = an[0];
  for (let i = 1; i < an.length; i++) {
    const ax = an[i - 1][0] - x0, ay = an[i - 1][1] - y0, bx = an[i][0] - x0, by = an[i][1] - y0, f = ax * by - bx * ay;
    a += f; x += (ax + bx) * f; y += (ay + by) * f;
  }
  return a ? [x0 + x / (3 * a), y0 + y / (3 * a)] : an[0];
}

const rad = Math.PI / 180;
/** Position du soleil : heure solaire h (0 = midi), déclinaison en degrés. Azimut depuis le nord. */
export function soleil(lat, decl, h) {
  const p = lat * rad, d = decl * rad, w = 15 * h * rad;
  const haut = Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(w)) / rad;
  const az = (Math.atan2(Math.sin(w), Math.cos(w) * Math.sin(p) - Math.tan(d) * Math.cos(p)) / rad + 540) % 360;
  return [az, haut];
}
/** Heures de soleil direct, relief compris. horizon = [[azimut, hauteur]…] trié. */
export function ensoleillement(lat, decl, horizon) {
  const h0 = az => {
    if (az <= horizon[0][0]) return horizon[0][1];
    for (let i = 1; i < horizon.length; i++) if (az <= horizon[i][0]) {
      const [a, x] = horizon[i - 1], [b, y] = horizon[i];
      return x + (y - x) * (az - a) / (b - a);
    }
    return horizon.at(-1)[1];
  };
  let n = 0, debut = null, fin = null;
  for (let h = -8; h <= 8; h += 1 / 30) {
    const [az, haut] = soleil(lat, decl, h);
    if (haut > Math.max(0, h0(az))) { n++; debut ??= h; fin = h; }
  }
  return { heures: n / 30, debut, fin };
}
