// Transforme les objets de la carte en grille « où peut-on courir, et à quelle vitesse ».
import { CL, SURFACES, RALENTIT, LIGNES, SURFACES_INTERDITES, POINTS_INTERDITS, POINTS_GENANTS, CHEMINS, estTerrain } from './isom.js';
import { Grille, bande, flou, reechantillonner, remplir } from './geometrie.js';

// Rectangle utile, en coordonnées terrain, ajusté à la zone cartographiée
export function emprise(objets) {
  const b = empriseBrute(objets), z = zoneCartographiee(versLocal(objets, b), b.x1 - b.x0, b.y1 - b.y0);
  let i0 = z.h, i1 = 0, j0 = z.w, j1 = 0;
  for (let i = 0, k = 0; i < z.h; i++) for (let j = 0; j < z.w; j++, k++) if (z.a[k]) { i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
  const m = 40, r = z.res;
  return { x0: b.x0 + j0 * r - m, x1: b.x0 + (j1 + 1) * r + m, y1: b.y1 - i0 * r + m, y0: b.y1 - (i1 + 1) * r - m };
}

// Le plus gros groupe d'objets (écarte légendes et logos)
function empriseBrute(objets, marge = 40) {
  const C = 100, cases = new Map();
  const visiter = f => { for (const o of objets) if (estTerrain(o.code)) for (const p of o.parties) for (const q of reechantillonner(p, C / 2)) f(q); };
  visiter(q => { const k = Math.floor(q[0] / C) + ':' + Math.floor(q[1] / C); cases.set(k, (cases.get(k) || 0) + 1); });
  if (!cases.size) throw new Error('Aucun symbole de terrain ISOM reconnu dans ce fichier.');
  let garde = null, max = 0;
  const vu = new Set();
  for (const k0 of cases.keys()) {
    if (vu.has(k0)) continue;
    const groupe = new Set([k0]), pile = [k0]; let n = 0; vu.add(k0);
    while (pile.length) {
      const k = pile.pop(), [i, j] = k.split(':').map(Number); n += cases.get(k);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const v = (i + a) + ':' + (j + b);
        if (cases.has(v) && !vu.has(v)) { vu.add(v); groupe.add(v); pile.push(v); }
      }
    }
    if (n > max) { max = n; garde = groupe; }
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  visiter(q => {
    if (!garde.has(Math.floor(q[0] / C) + ':' + Math.floor(q[1] / C))) return;
    x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
  });
  const bas = v => Math.floor((v - marge) / 10) * 10, haut = v => Math.ceil((v + marge) / 10) * 10;
  return { x0: bas(x0), y0: bas(y0), x1: haut(x1), y1: haut(y1) };
}

// Passe en mètres locaux : x vers l'est, y vers le sud, depuis le coin nord-ouest
export function versLocal(objets, b) {
  return objets.map(o => ({ ...o, parties: o.parties.map(p => p.map(q => [q[0] - b.x0, b.y1 - q[1]])) }));
}

// Zone réellement cartographiée : tout ce qui est à moins de 60 m d'un objet, sans déborder du contour
export function zoneCartographiee(objets, L, H) {
  // Calcul sur une grille élargie de BORD cases, pour que son bord ne fausse pas les distances
  const res = 10, R = 6, BORD = R + 2, w0 = Math.ceil(L / res), h0 = Math.ceil(H / res), w = w0 + 2 * BORD, h = h0 + 2 * BORD, n = w * h, occ = new Uint8Array(n);
  const mettre = k => { occ[k] = 1; }, d = BORD * res;
  for (const o of objets) {
    if (!estTerrain(o.code) || CHEMINS[o.code]) continue; // un chemin qui sort de la carte ne l'agrandit pas
    const parties = o.parties.map(p => p.map(q => [q[0] + d, q[1] + d]));
    if (o.type === 3) remplir(w, h, res, parties, mettre);
    for (const p of parties) bande(w, h, res, p, res * 0.75, mettre);
  }
  const dist = (src, val) => { // distance (en cases) à la case la plus proche valant val
    const t = new Float32Array(n);
    for (let k = 0; k < n; k++) t[k] = src[k] === val ? 0 : 1e9;
    const passe = (i, j, s) => {
      const k = i * w + j;
      for (const [a, b, c] of [[0, -s, 1], [-s, 0, 1], [-s, -s, 1.414], [-s, s, 1.414]]) {
        const y = i + a, x = j + b;
        if (y >= 0 && y < h && x >= 0 && x < w) t[k] = Math.min(t[k], t[y * w + x] + c);
      }
    };
    for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) passe(i, j, 1);
    for (let i = h - 1; i >= 0; i--) for (let j = w - 1; j >= 0; j--) passe(i, j, -1);
    return t;
  };
  const d1 = dist(occ, 1), gros = new Uint8Array(n), m = new Float32Array(w0 * h0);
  for (let k = 0; k < n; k++) gros[k] = d1[k] <= R ? 1 : 0;
  const d2 = dist(gros, 0);
  for (let i = 0; i < h0; i++) for (let j = 0; j < w0; j++) { const k = (i + BORD) * w + j + BORD; m[i * w0 + j] = occ[k] || d2[k] > R + 0.5 ? 1 : 0; }
  return new Grille(plusGrandMorceau(m, w0), w0, h0, res);
}

function plusGrandMorceau(m, w) {
  const nom = new Int32Array(m.length); let num = 0, gagnant = 0, max = 0;
  for (let k0 = 0; k0 < m.length; k0++) {
    if (!m[k0] || nom[k0]) continue;
    const pile = [k0]; let t = 0; nom[k0] = ++num;
    while (pile.length) {
      const k = pile.pop(); t++;
      for (const v of [k - w, k + w, k % w ? k - 1 : -1, (k + 1) % w ? k + 1 : -1]) if (v >= 0 && v < m.length && m[v] && !nom[v]) { nom[v] = num; pile.push(v); }
    }
    if (t > max) { max = t; gagnant = num; }
  }
  return m.map((v, k) => (nom[k] === gagnant ? 1 : 0));
}

export function grilleCourse(objets, L, H, mnt, zone) {
  const res = Math.max(1, Math.min(2, Math.ceil(Math.sqrt((L * H) / 1.4e6) * 2) / 2)) * (L * H > 8e6 ? Math.sqrt((L * H) / 8e6) : 1);
  const w = Math.floor(L / res), h = Math.floor(H / res), n = w * h;
  const cls = new Uint8Array(n), mul = new Uint8Array(n).fill(100), z = new Float32Array(n);
  // La zone déborde des derniers objets de 12,5 m au plus : sans ce retrait, on contournerait une falaise hors de la carte
  const R = 14, dansCarte = (x, y) => [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R]].every(([a, b]) => zone.val(x + a, y + b) >= 0.5);
  for (let i = 0, k = 0; i < h; i++) for (let j = 0; j < w; j++, k++) {
    const x = (j + 0.5) * res, y = (i + 0.5) * res;
    z[k] = mnt.val(x, y);
    cls[k] = dansCarte(x, y) ? CL.FORET : CL.HORS;
  }
  const par = {};
  for (const o of objets) (par[o.code] = par[o.code] || []).push(o);
  const de = (code, type) => (par[code] || []).filter(o => o.type === type);
  const dedans = f => k => { if (cls[k] !== CL.HORS) f(k); };

  for (const [code, c] of SURFACES) for (const o of de(code, 3)) remplir(w, h, res, o.parties, dedans(k => { cls[k] = c; }));
  for (const [code, [m, r]] of Object.entries(RALENTIT)) {
    const ralentir = dedans(k => { mul[k] = Math.min(mul[k], m * 100); });
    for (const o of de(code, 3)) remplir(w, h, res, o.parties, ralentir);
    if (r) for (const o of de(code, 1)) bande(w, h, res, o.parties[0], r, ralentir);
  }
  // Demi-largeur ≥ 1 case : pas de fuite en diagonale à travers une falaise
  const barre = [];
  for (const [code, c] of Object.entries(LIGNES)) for (const o of de(code, 2)) barre.push([c, o, res * 1.01]);
  for (const [code, [c, r]] of Object.entries(POINTS_GENANTS)) for (const o of de(code, 1)) barre.push([c, o, Math.max(r, res)]);
  for (const [code, r] of Object.entries(POINTS_INTERDITS)) for (const o of de(code, 1)) barre.push([CL.INTERDIT, o, Math.max(r, res)]);
  barre.sort((a, b) => (a[0] === CL.INTERDIT) - (b[0] === CL.INTERDIT));
  for (const [c, o, r] of barre) for (const p of o.parties) bande(w, h, res, p, r, dedans(k => { cls[k] = c; }));
  for (const code of SURFACES_INTERDITES) if (code !== 709) for (const o of de(code, 3)) remplir(w, h, res, o.parties, k => { cls[k] = CL.INTERDIT; });
  // Les chemins passent par-dessus tout : ils franchissent murs et ruisseaux, et longent les falaises
  for (const [code, [c, l]] of Object.entries(CHEMINS).sort((a, b) => b[1][0] - a[1][0]))
    for (const o of de(code, 2)) for (const p of o.parties) bande(w, h, res, p, Math.max(l / 2, res * 0.95), k => { cls[k] = c; mul[k] = 100; });
  for (const code of [709, 521]) for (const o of de(code, 3)) remplir(w, h, res, o.parties, k => { cls[k] = CL.INTERDIT; });

  const zl = flou(z, w, h, Math.max(1, Math.round(3 / res)), 2), raide = new Float32Array(n);
  for (let i = 1; i < h - 1; i++) for (let j = 1; j < w - 1; j++) {
    const k = i * w + j;
    raide[k] = Math.hypot(zl[k + 1] - zl[k - 1], zl[k + w] - zl[k - w]) / (2 * res);
  }
  for (let i = 0; i < h; i++) cls[i * w] = cls[i * w + w - 1] = CL.HORS;
  for (let j = 0; j < w; j++) cls[j] = cls[(h - 1) * w + j] = CL.HORS;
  return { w, h, res, cls, mul, z: zl, raide };
}
