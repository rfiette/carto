// Projections (Lambert-93, UTM) et outils de géométrie. Sans dépendance : utilisable dans un worker.

const RAD = Math.PI / 180;

// ── Lambert conique conforme 2 parallèles (Snyder) ──────────────────────
function lcc({ a, f, lat1, lat2, lat0, lon0, x0, y0 }) {
  const e2 = f * (2 - f), e = Math.sqrt(e2);
  const m = p => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const t = p => Math.tan(Math.PI / 4 - p / 2) / ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2);
  const p1 = lat1 * RAD, p2 = lat2 * RAD, p0 = lat0 * RAD, l0 = lon0 * RAD;
  const n = (Math.log(m(p1)) - Math.log(m(p2))) / (Math.log(t(p1)) - Math.log(t(p2)));
  const F = m(p1) / (n * t(p1) ** n);
  const rho0 = a * F * t(p0) ** n;
  return {
    versProj(lon, lat) {
      const rho = a * F * t(lat * RAD) ** n, th = n * (lon * RAD - l0);
      return [x0 + rho * Math.sin(th), y0 + rho0 - rho * Math.cos(th)];
    },
    versGeo(x, y) {
      const dx = x - x0, dy = rho0 - (y - y0);
      const rho = Math.sign(n) * Math.hypot(dx, dy);
      const th = Math.atan2(Math.sign(n) * dx, Math.sign(n) * dy);
      const tt = (rho / (a * F)) ** (1 / n);
      let p = Math.PI / 2 - 2 * Math.atan(tt);
      for (let i = 0; i < 10; i++) {
        const es = e * Math.sin(p);
        p = Math.PI / 2 - 2 * Math.atan(tt * ((1 - es) / (1 + es)) ** (e / 2));
      }
      return [(th / n + l0) / RAD, p / RAD];
    },
  };
}

// ── Mercator transverse (UTM, Snyder) ───────────────────────────────────
function utm(zone, sud) {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const l0 = ((zone - 1) * 6 - 180 + 3) * RAD;
  const x0 = 500000, y0 = sud ? 10000000 : 0;
  const M = p => a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p
    - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p)
    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p)
    - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
  return {
    versProj(lon, lat) {
      const p = lat * RAD, l = lon * RAD;
      const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = ep2 * Math.cos(p) ** 2;
      const A = Math.cos(p) * (l - l0);
      const x = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
      const y = k0 * (M(p) + N * Math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
        + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
      return [x0 + x, y0 + y];
    },
    versGeo(x, y) {
      const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
      const mu = (y - y0) / k0 / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
      const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
        + (151 * e1 ** 3 / 96) * Math.sin(6 * mu);
      const N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2), T1 = Math.tan(p1) ** 2, C1 = ep2 * Math.cos(p1) ** 2;
      const R1 = a * (1 - e2) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = (x - x0) / (N1 * k0);
      const lat = p1 - (N1 * Math.tan(p1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
        + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
      const lon = l0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(p1);
      return [lon / RAD, lat / RAD];
    },
  };
}

const L93 = lcc({ a: 6378137, f: 1 / 298.257222101, lat1: 49, lat2: 44, lat0: 46.5, lon0: 3, x0: 700000, y0: 6600000 });

export const SYSTEMES = [
  { code: 'EPSG:2154', nom: 'Lambert-93 (France)' },
  ...Array.from({ length: 60 }, (_, i) => ({ code: `EPSG:${32601 + i}`, nom: `UTM ${i + 1} Nord (WGS 84)` })),
  ...Array.from({ length: 60 }, (_, i) => ({ code: `EPSG:${32701 + i}`, nom: `UTM ${i + 1} Sud (WGS 84)` })),
];

/** Projection d'un code EPSG : {versProj(lon, lat) → [x, y], versGeo(x, y) → [lon, lat]}. */
export function projection(code) {
  if (code === 'EPSG:2154') return L93;
  const n = +String(code).replace('EPSG:', '');
  if (n > 32600 && n <= 32660) return utm(n - 32600, false);
  if (n > 32700 && n <= 32760) return utm(n - 32700, true);
  throw new Error('Système de coordonnées non géré : ' + code);
}

/** Zone UTM qui convient à une longitude/latitude. */
export function codeUTM(lon, lat) {
  const z = Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));
  return `EPSG:${(lat >= 0 ? 32600 : 32700) + z}`;
}

// ── Géométrie (coordonnées [x, y]) ──────────────────────────────────────

export function boite(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
export const boitesSeCroisent = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

export function longueur(pts, ferme = false) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (ferme && pts.length > 2) L += Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]);
  return L;
}

/** Aire signée (positive si sens trigonométrique). */
export function aireSignee(pts) {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]);
  return s / 2;
}

export function pointDansAnneau([x, y], ring) {
  let dedans = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

export function pointDansSurface(p, pts, trous) {
  if (!pointDansAnneau(p, pts)) return false;
  for (const t of trous || []) if (pointDansAnneau(p, t)) return false;
  return true;
}

/** Distance d'un point à un segment, et paramètre t de la projection. */
export function distSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(px - ax - t * dx, py - ay - t * dy), t };
}

export function distPolyligne(p, pts, ferme = false) {
  let best = { d: Infinity, i: -1, t: 0 };
  const n = pts.length;
  for (let i = 0; i < n - 1 + (ferme ? 1 : 0); i++) {
    const r = distSegment(p, pts[i], pts[(i + 1) % n]);
    if (r.d < best.d) best = { d: r.d, i, t: r.t };
  }
  if (n === 1) best = { d: Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]), i: 0, t: 0 };
  return best;
}

/** Douglas-Peucker (itératif). */
export function simplifier(pts, tol, ferme = false) {
  const n = pts.length;
  if (n < 3 || tol <= 0) return pts.slice();
  if (ferme) {
    // couper l'anneau au point le plus éloigné du premier pour garder une forme stable
    let k = 0, dmax = -1;
    for (let i = 1; i < n; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > dmax) { dmax = d; k = i; } }
    const a = simplifier(pts.slice(0, k + 1), tol), b = simplifier([...pts.slice(k), pts[0]], tol);
    const r = [...a.slice(0, -1), ...b.slice(0, -1)];
    return r.length >= 3 ? r : pts.slice();
  }
  const garde = new Uint8Array(n); garde[0] = garde[n - 1] = 1;
  const pile = [[0, n - 1]];
  while (pile.length) {
    const [i0, i1] = pile.pop();
    let dmax = 0, k = -1;
    for (let i = i0 + 1; i < i1; i++) { const d = distSegment(pts[i], pts[i0], pts[i1]).d; if (d > dmax) { dmax = d; k = i; } }
    if (dmax > tol) { garde[k] = 1; pile.push([i0, k], [k, i1]); }
  }
  return pts.filter((_, i) => garde[i]);
}

/** Lissage de Chaikin (n passes). */
export function lisser(pts, passes = 2, ferme = false) {
  let p = pts;
  for (let k = 0; k < passes; k++) {
    if (p.length < 3) return p;
    const q = [];
    const n = p.length;
    if (!ferme) q.push(p[0]);
    for (let i = 0; i < (ferme ? n : n - 1); i++) {
      const a = p[i], b = p[(i + 1) % n];
      q.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    if (!ferme) q.push(p[n - 1]);
    p = q;
  }
  return p;
}

/** Arrondi des coordonnées (cm) pour des fichiers compacts. */
export const arrondir = pts => pts.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);

/** Découpe une polyligne par un rectangle [x0, y0, x1, y1] (Liang-Barsky). Renvoie des morceaux. */
export function decouperLigne(pts, [x0, y0, x1, y1]) {
  const morceaux = [];
  let cour = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const dx = bx - ax, dy = by - ay;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; }
      else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
    }
    if (!ok) { cour = null; continue; }
    const A = [ax + t0 * dx, ay + t0 * dy], B = [ax + t1 * dx, ay + t1 * dy];
    if (!cour || t0 > 0) { cour = [A]; morceaux.push(cour); }
    cour.push(B);
    if (t1 < 1) cour = null;
  }
  return morceaux.filter(m => m.length > 1);
}

/** Découpe un anneau par un rectangle (Sutherland-Hodgman). */
export function decouperAnneau(ring, [x0, y0, x1, y1]) {
  let out = ring;
  const bords = [
    [p => p[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
    [p => p[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [p => p[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
    [p => p[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]],
  ];
  for (const [dedans, inter] of bords) {
    if (!out.length) break;
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[(i + src.length - 1) % src.length], b = src[i];
      if (dedans(b)) { if (!dedans(a)) out.push(inter(a, b)); out.push(b); }
      else if (dedans(a)) out.push(inter(a, b));
    }
  }
  return out;
}
