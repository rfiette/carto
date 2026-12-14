// Traitements de grilles (MNT, MNH, masques). Fonctions pures, utilisées dans le worker.
// Grille : {x0, y0, res, w, h, data: Float32Array} — x0/y0 = coin haut-gauche (X min, Y max),
// ligne 0 en haut ; centre de la cellule (i, j) = (x0 + (j + .5) res, y0 - (i + .5) res).

import { simplifier, lisser, aireSignee, longueur, boite, pointDansAnneau, decouperAnneau } from './geo.js?v=1';

export const versMonde = (r, x, y) => [r.x0 + (x + 0.5) * r.res, r.y0 - (y + 0.5) * r.res];

/** Échantillonnage bilinéaire d'une grille en coordonnées terrain (NaN hors grille). */
export function valeurEn(r, X, Y) {
  const x = (X - r.x0) / r.res - 0.5, y = (r.y0 - Y) / r.res - 0.5;
  const j = Math.floor(x), i = Math.floor(y);
  if (j < 0 || i < 0 || j >= r.w - 1 || i >= r.h - 1) {
    const jj = Math.min(r.w - 1, Math.max(0, Math.round(x))), ii = Math.min(r.h - 1, Math.max(0, Math.round(y)));
    return (x < -1 || y < -1 || x > r.w || y > r.h) ? NaN : r.data[ii * r.w + jj];
  }
  const fx = x - j, fy = y - i, w = r.w, d = r.data;
  const a = d[i * w + j], b = d[i * w + j + 1], c = d[(i + 1) * w + j], e = d[(i + 1) * w + j + 1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
}

/** Bouche les trous (NaN) par pyramide de moyennes, sur place. */
export function combler(data, w, h) {
  let trous = 0;
  for (let k = 0; k < data.length; k++) if (data[k] !== data[k]) trous++;
  if (!trous || trous === data.length) return data;
  const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2);
  const g = new Float32Array(w2 * h2);
  for (let i = 0; i < h2; i++) for (let j = 0; j < w2; j++) {
    let s = 0, n = 0;
    for (let di = 0; di < 2; di++) for (let dj = 0; dj < 2; dj++) {
      const ii = 2 * i + di, jj = 2 * j + dj;
      if (ii < h && jj < w) { const v = data[ii * w + jj]; if (v === v) { s += v; n++; } }
    }
    g[i * w2 + j] = n ? s / n : NaN;
  }
  combler(g, w2, h2);
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) {
    const k = i * w + j;
    if (data[k] === data[k]) continue;
    const y = Math.min(h2 - 1, Math.max(0, (i + 0.5) / 2 - 0.5)), x = Math.min(w2 - 1, Math.max(0, (j + 0.5) / 2 - 0.5));
    const i0 = Math.floor(y), j0 = Math.floor(x), i1 = Math.min(h2 - 1, i0 + 1), j1 = Math.min(w2 - 1, j0 + 1);
    const fy = y - i0, fx = x - j0;
    data[k] = (g[i0 * w2 + j0] * (1 - fx) + g[i0 * w2 + j1] * fx) * (1 - fy) + (g[i1 * w2 + j0] * (1 - fx) + g[i1 * w2 + j1] * fx) * fy;
  }
  return data;
}

function flouBoite(src, dst, w, h, r) {
  // horizontal
  const tmp = new Float32Array(w * h), n = 2 * r + 1;
  for (let i = 0; i < h; i++) {
    const o = i * w;
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[o + Math.min(w - 1, Math.max(0, k))];
    for (let j = 0; j < w; j++) {
      tmp[o + j] = s / n;
      s += src[o + Math.min(w - 1, j + r + 1)] - src[o + Math.max(0, j - r)];
    }
  }
  for (let j = 0; j < w; j++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, k)) * w + j];
    for (let i = 0; i < h; i++) {
      dst[i * w + j] = s / n;
      s += tmp[Math.min(h - 1, i + r + 1) * w + j] - tmp[Math.max(0, i - r) * w + j];
    }
  }
}

/** Flou gaussien approché (3 flous boîte). sigma en cellules. Renvoie une nouvelle grille. */
export function flou(data, w, h, sigma) {
  const out = Float32Array.from(data);
  if (!(sigma > 0.3)) return out;
  const wIdeal = Math.sqrt(12 * sigma * sigma / 3 + 1);
  let wl = Math.floor(wIdeal); if (wl % 2 === 0) wl--;
  const wu = wl + 2, m = Math.round((12 * sigma * sigma - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4));
  for (let p = 0; p < 3; p++) flouBoite(out, out, w, h, ((p < m ? wl : wu) - 1) / 2);
  return out;
}

/**
 * Isolignes par carrés marchants. Renvoie [{pts: [[x, y]...] (coord. grille), ferme}].
 * Orientation constante : les valeurs hautes sont à gauche du sens de parcours (repère terrain, y vers le haut).
 */
export function isolignes(v, w, h, L) {
  const nH = h * (w - 1), N = nH + (h - 1) * w;
  const ex = new Float64Array(N), ey = new Float64Array(N);
  const next = new Int32Array(N).fill(-1), entrant = new Uint8Array(N);
  const haut = x => x >= L;
  const pointH = (e, i, j) => { const a = v[i * w + j], b = v[i * w + j + 1]; ex[e] = j + (L - a) / (b - a); ey[e] = i; };
  const pointV = (e, i, j) => { const a = v[i * w + j], b = v[(i + 1) * w + j]; ex[e] = j; ey[e] = i + (L - a) / (b - a); };
  const seg = (e1, e2, cx, cy, cHaut) => {
    // produit vectoriel > 0 : coin à gauche (au sens mathématique) dans le repère grille.
    // On veut les valeurs hautes à droite dans la grille, donc à gauche une fois y inversé (terrain).
    const dx = ex[e2] - ex[e1], dy = ey[e2] - ey[e1];
    const cr = dx * (cy - ey[e1]) - dy * (cx - ex[e1]);
    if ((cr > 0) === cHaut) { const t = e1; e1 = e2; e2 = t; }
    next[e1] = e2; entrant[e2] = 1;
  };
  for (let i = 0; i < h - 1; i++) for (let j = 0; j < w - 1; j++) {
    const tl = v[i * w + j], tr = v[i * w + j + 1], br = v[(i + 1) * w + j + 1], bl = v[(i + 1) * w + j];
    if (tl !== tl || tr !== tr || br !== br || bl !== bl) continue;
    const a = haut(tl), b = haut(tr), c = haut(br), d = haut(bl);
    if (a === b && b === c && c === d) continue;
    const T = i * (w - 1) + j, B = (i + 1) * (w - 1) + j, G = nH + i * w + j, D = nH + i * w + j + 1;
    if (a !== b) pointH(T, i, j);
    if (d !== c) pointH(B, i + 1, j);
    if (a !== d) pointV(G, i, j);
    if (b !== c) pointV(D, i, j + 1);
    if (a !== b && b !== c && c !== d && d !== a) {
      // col : décider avec la valeur au centre
      const centre = haut((tl + tr + br + bl) / 4);
      if (centre === a) { seg(T, D, j + 1, i, b); seg(B, G, j, i + 1, d); }
      else { seg(T, G, j, i, a); seg(D, B, j + 1, i + 1, c); }
      continue;
    }
    const e = [];
    if (a !== b) e.push('T');
    if (b !== c) e.push('D');
    if (c !== d) e.push('B');
    if (d !== a) e.push('G');
    const id = { T, B, G, D };
    const k = e.join('');
    // coin de référence : coin commun aux deux arêtes, sinon coin haut-gauche
    let cx = j, cy = i, ch = a;
    if (k === 'TD') { cx = j + 1; ch = b; }
    else if (k === 'DB') { cx = j + 1; cy = i + 1; ch = c; }
    else if (k === 'BG') { cy = i + 1; ch = d; }
    seg(id[e[0]], id[e[1]], cx, cy, ch);
  }
  const vu = new Uint8Array(N), lignes = [];
  const suivre = (e0, ferme) => {
    const pts = [];
    for (let k = e0; k >= 0 && !vu[k]; k = next[k]) { vu[k] = 1; pts.push([ex[k], ey[k]]); }
    if (pts.length > 1) lignes.push({ pts, ferme });
  };
  // lignes ouvertes (elles touchent le bord ou un trou) : départ sur une arête sans entrée
  for (let e = 0; e < N; e++) if (next[e] >= 0 && !entrant[e] && !vu[e]) suivre(e, false);
  // puis les boucles fermées
  for (let e = 0; e < N; e++) if (next[e] >= 0 && !vu[e]) suivre(e, true);
  return lignes;
}

/** Dérivées de Horn. Renvoie {gx, gy} (pente vers l'est, vers le nord). */
function horn(d, w, h, i, j, res) {
  const at = (ii, jj) => d[Math.min(h - 1, Math.max(0, ii)) * w + Math.min(w - 1, Math.max(0, jj))];
  const a = at(i - 1, j - 1), b = at(i - 1, j), c = at(i - 1, j + 1);
  const dd = at(i, j - 1), f = at(i, j + 1);
  const g = at(i + 1, j - 1), hh = at(i + 1, j), k = at(i + 1, j + 1);
  return {
    gx: ((c + 2 * f + k) - (a + 2 * dd + g)) / (8 * res),
    gy: ((a + 2 * b + c) - (g + 2 * hh + k)) / (8 * res),
  };
}

/** Ombrage multidirectionnel. Renvoie une image RGBA (Uint8ClampedArray). */
export function ombrage(r, { exag = 1.5 } = {}) {
  const { w, h, res, data } = r;
  const img = new Uint8ClampedArray(w * h * 4);
  const alt = 45 * Math.PI / 180;
  // soleils (azimut depuis le nord, sens horaire) et poids
  const soleils = [[225, 0.25], [270, 0.25], [315, 0.35], [360, 0.15]].map(([az, p]) => {
    const a = az * Math.PI / 180;
    return [Math.sin(a) * Math.cos(alt) * p, Math.cos(a) * Math.cos(alt) * p, Math.sin(alt) * p];
  });
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) {
    const k = i * w + j;
    if (data[k] !== data[k]) continue;
    const { gx, gy } = horn(data, w, h, i, j, res);
    // normale (est, nord, haut)
    const nx = -gx * exag, ny = -gy * exag, n = Math.hypot(nx, ny, 1);
    let s = 0;
    for (const [sx, sy, sz] of soleils) s += Math.max(0, (nx * sx + ny * sy + sz) / n);
    const v = Math.max(0, Math.min(255, Math.round(255 * Math.min(1, s / 0.75))));
    img[4 * k] = img[4 * k + 1] = img[4 * k + 2] = v; img[4 * k + 3] = 255;
  }
  return img;
}

/** Pente en degrés. */
export function pente(r) {
  const { w, h, res, data } = r;
  const out = new Float32Array(w * h);
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) {
    const { gx, gy } = horn(data, w, h, i, j, res);
    out[i * w + j] = Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI;
  }
  return out;
}

/** Image de pente : transparente en dessous de min, du jaune au rouge vers max. */
export function imagePente(p, w, h, min = 25, max = 60) {
  const img = new Uint8ClampedArray(w * h * 4);
  for (let k = 0; k < w * h; k++) {
    const v = p[k];
    if (!(v >= min)) continue;
    const t = Math.min(1, (v - min) / (max - min));
    img[4 * k] = 255; img[4 * k + 1] = Math.round(220 * (1 - t)); img[4 * k + 2] = 0; img[4 * k + 3] = Math.round(90 + 140 * t);
  }
  return img;
}

/**
 * Courbes de niveau. Renvoie des objets {sym, pts, ferme} (ou {sym, type:'point', pts:[p]} pour buttes et dépressions).
 */
export function courbesDeNiveau(r, o) {
  const { w, h, res } = r;
  const eq = o.equidistance || 5, maitresse = o.maitresse || 5;
  const lisse = flou(combler(Float32Array.from(r.data), w, h), w, h, (o.lissage || 0) / res);
  let min = Infinity, max = -Infinity;
  for (const v of lisse) { if (v < min) min = v; if (v > max) max = v; }
  const objets = [];
  const niveaux = [];
  for (let z = Math.ceil(min / eq) * eq; z <= max; z += eq) niveaux.push({ z, sym: Math.abs(z / (eq * maitresse) - Math.round(z / (eq * maitresse))) < 1e-6 ? '102' : '101' });
  if (o.intercalaires) for (let z = Math.ceil(min / eq) * eq - eq / 2; z <= max; z += eq) if (z >= min) niveaux.push({ z, sym: '103' });
  const tol = o.simplification ?? res * 0.4;
  const lmin = o.longueurMin ?? 10;
  const dButte = o.diametreButte ?? 0;
  const rr = { ...r, data: lisse };
  let n = 0;
  for (const { z, sym } of niveaux) {
    for (const l of isolignes(lisse, w, h, z)) {
      let pts = l.pts.map(([x, y]) => versMonde(r, x, y));
      pts = simplifier(pts, tol, l.ferme);
      if (pts.length < 2) continue;
      const L = longueur(pts, l.ferme);
      if (l.ferme && dButte > 0) {
        const [x0, y0, x1, y1] = boite(pts);
        const diam = Math.max(x1 - x0, y1 - y0);
        if (diam < dButte && sym !== '103') {
          // petite courbe fermée : butte ou dépression selon l'altitude au centre
          const c = [(x0 + x1) / 2, (y0 + y1) / 2];
          const zc = valeurEn(rr, c[0], c[1]);
          if (diam > dButte * 0.25) objets.push({ sym: zc > z ? '109' : '111', type: 'point', pts: [c] });
          continue;
        }
      }
      if (L < (sym === '103' ? lmin * 3 : lmin)) continue;
      objets.push({ sym, type: 'ligne', pts: o.lisser ? lisser(pts, 1, l.ferme) : pts, ferme: l.ferme, z });
      n++;
    }
  }
  return objets;
}

/**
 * Vectorisation d'un masque (1 = dedans) en surfaces avec trous.
 * lissage : sigma en cellules ; aireMin en m² ; tol : simplification en m.
 */
export function vectoriserMasque(r, masque, { lissage = 1, aireMin = 0, tol = 0.5, seuil = 0.5 } = {}) {
  const { w, h } = r;
  // Marge : R cellules qui prolongent le masque au-delà de la grille (les surfaces qui touchent le bord
  // ne sont pas arrondies par le lissage), puis Z cellules à 0 pour fermer tous les contours.
  // Les anneaux sont ensuite découpés à l'emprise de la grille.
  const R = Math.ceil(lissage) + 2, Z = Math.ceil(3 * lissage) + 2, P = R + Z;
  const W = w + 2 * P, H = h + 2 * P;
  const m = new Float32Array(W * H);
  for (let i = Z; i < H - Z; i++) {
    const si = Math.min(h - 1, Math.max(0, i - P));
    for (let j = Z; j < W - Z; j++) {
      const sj = Math.min(w - 1, Math.max(0, j - P));
      m[i * W + j] = masque[si * w + sj] ? 1 : 0;
    }
  }
  const lm = flou(m, W, H, lissage);
  const rr = { ...r, x0: r.x0 - P * r.res, y0: r.y0 + P * r.res, w: W, h: H };
  const emprise = [r.x0, r.y0 - h * r.res, r.x0 + w * r.res, r.y0];
  const anneaux = [];
  for (const l of isolignes(lm, W, H, seuil)) {
    if (!l.ferme) continue;
    let pts = l.pts.map(([x, y]) => versMonde(rr, x, y));
    const b = boite(pts);
    if (b[0] < emprise[0] || b[1] < emprise[1] || b[2] > emprise[2] || b[3] > emprise[3]) pts = decouperAnneau(pts, emprise);
    pts = simplifier(pts, tol, true);
    if (pts.length < 3) continue;
    const a = aireSignee(pts);
    if (!a) continue;
    anneaux.push({ pts, a, b: boite(pts) });
  }
  // haut à gauche → extérieurs dans le sens trigonométrique (aire > 0), trous dans l'autre sens
  const ext = anneaux.filter(x => x.a > 0).sort((p, q) => p.a - q.a);
  const trous = anneaux.filter(x => x.a < 0);
  const surfaces = ext.map(e => ({ pts: e.pts, trous: [], a: e.a, b: e.b }));
  for (const t of trous) {
    const p = t.pts[0];
    // la plus petite surface extérieure qui contient le trou
    const s = surfaces.find(s => s.a > -t.a && p[0] >= s.b[0] && p[0] <= s.b[2] && p[1] >= s.b[1] && p[1] <= s.b[3] && pointDansAnneau(p, s.pts));
    if (s) { s.trous.push(t.pts); s.a += t.a; }
  }
  return surfaces.filter(s => s.a >= aireMin).map(s => ({ pts: s.pts, trous: s.trous.filter(t => -aireSignee(t) >= aireMin) }));
}

/**
 * Falaises probables : zones de forte pente, découpées en composantes,
 * chacune résumée par une ligne le long de son axe (dents vers le bas).
 */
export function falaises(r, { penteMin = 55, hauteurMin = 1.5, hauteurInfranchissable = 3 } = {}) {
  const { w, h, res, data } = r;
  const dem = combler(Float32Array.from(data), w, h);
  const p = pente({ ...r, data: dem });
  const marque = new Int32Array(w * h).fill(-1);
  const objets = [];
  const pile = [];
  for (let k0 = 0; k0 < w * h; k0++) {
    if (marque[k0] !== -1 || !(p[k0] >= penteMin)) continue;
    const cellules = [];
    pile.push(k0); marque[k0] = k0;
    while (pile.length) {
      const k = pile.pop(); cellules.push(k);
      const i = (k / w) | 0, j = k % w;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= h || jj >= w) continue;
        const kk = ii * w + jj;
        if (marque[kk] === -1 && p[kk] >= penteMin) { marque[kk] = k0; pile.push(kk); }
      }
    }
    if (cellules.length < 3) continue;
    // hauteur : écart d'altitude autour de la composante (cellules voisines comprises)
    let zmin = Infinity, zmax = -Infinity, sx = 0, sy = 0, gxs = 0, gys = 0;
    for (const k of cellules) {
      const i = (k / w) | 0, j = k % w;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const ii = Math.min(h - 1, Math.max(0, i + di)), jj = Math.min(w - 1, Math.max(0, j + dj));
        const z = dem[ii * w + jj]; if (z < zmin) zmin = z; if (z > zmax) zmax = z;
      }
      sx += j; sy += i;
      const at = (ii, jj) => dem[Math.min(h - 1, Math.max(0, ii)) * w + Math.min(w - 1, Math.max(0, jj))];
      gxs += at(i, j + 1) - at(i, j - 1); gys += at(i - 1, j) - at(i + 1, j);
    }
    const haut = zmax - zmin;
    if (haut < hauteurMin) continue;
    const n = cellules.length, cx = sx / n, cy = sy / n;
    let cxx = 0, cyy = 0, cxy = 0;
    for (const k of cellules) { const dx = k % w - cx, dy = ((k / w) | 0) - cy; cxx += dx * dx; cyy += dy * dy; cxy += dx * dy; }
    const ang = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    // axe principal en coordonnées terrain (y vers le haut)
    let ux = Math.cos(ang), uy = -Math.sin(ang);
    // dents (à droite de la ligne) vers la descente : -gradient
    const gx = gxs, gy = gys; // vers la montée, repère terrain
    if (uy * -gx + -ux * -gy < 0) { ux = -ux; uy = -uy; }
    // profil le long de l'axe, par tranches de 2 m
    const pas = Math.max(res, 2);
    const tranches = new Map();
    for (const k of cellules) {
      const [X, Y] = versMonde(r, k % w, (k / w) | 0);
      const [CX, CY] = versMonde(r, cx, cy);
      const s = (X - CX) * ux + (Y - CY) * uy, t = -(X - CX) * uy + (Y - CY) * ux;
      const b = Math.round(s / pas);
      if (!tranches.has(b)) tranches.set(b, [0, 0]);
      const v = tranches.get(b); v[0] += t; v[1]++;
    }
    const cles = [...tranches.keys()].sort((a, b) => a - b);
    if (cles.length < 2 && n < 6) continue;
    const [CX, CY] = versMonde(r, cx, cy);
    let pts = cles.map(b => { const [st, c] = tranches.get(b); const s = b * pas, t = st / c; return [CX + s * ux - t * uy, CY + s * uy + t * ux]; });
    if (pts.length === 1) pts = [[pts[0][0] - ux * pas / 2, pts[0][1] - uy * pas / 2], [pts[0][0] + ux * pas / 2, pts[0][1] + uy * pas / 2]];
    pts = simplifier(pts, res * 0.5);
    objets.push({ sym: haut >= hauteurInfranchissable ? '201' : '202', type: 'ligne', pts, hauteur: Math.round(haut * 10) / 10 });
  }
  return objets;
}
