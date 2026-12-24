// Recherche d'itinéraires sur la grille de course (A* à 16 directions, temps en secondes).
import { CL, VITESSES, estChemin } from './isom.js';
import { Grille, reechantillonner } from './geometrie.js';

export const REGLAGES = { allure: 270, foret: 76, semi: 74, vert1: 52, vert2: 28, montee: 100 };

// Coût de la course selon la pente (Minetti et al., 2002), rapporté au plat. La descente, limitée par
// l'appui plus que par l'énergie, fait gagner 12 % au mieux puis fait perdre du temps.
export function effortPente(g, montee = 1) {
  if (g >= 0) {
    const p = Math.min(g, 0.45);
    const c = (((((155.4 * p - 30.4) * p - 43.3) * p + 46.3) * p + 19.5) * p + 3.6) / 3.6;
    return 1 + (c - 1 + (g - p) * 14) * montee;
  }
  const d = -g;
  if (d < 0.1) return 1 - 1.2 * d;
  if (d < 0.2) return 0.88 + 1.2 * (d - 0.1);
  return 1 + 4 * (d - 0.2) + 6 * (d - 0.2) ** 2;
}
const PENTE_MAX = 1.5, N_PENTE = 600;

export class Chercheur {
  constructor(grille) {
    Object.assign(this, grille);
    this.n = this.w * this.h; this.relief = new Grille(this.z, this.w, this.h, this.res);
    this.g = new Float32Array(this.n); this.vu = new Int32Array(this.n); this.prec = new Int32Array(this.n); this.tour = 0;
    this.tas = new Tas();
    const { w, res } = this;
    this.pas = [];
    for (const [a, b] of [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]]) for (const sa of a ? [1, -1] : [1]) for (const sb of b ? [1, -1] : [1]) {
      const i = a * sa, j = b * sb, via = [];
      if (a === 1 && b === 1) via.push(i * w, j);
      if (a === 1 && b === 2) via.push(sb, i * w + sb);
      if (a === 2 && b === 1) via.push(sa * w, sa * w + j);
      this.pas.push({ d: i * w + j, l: Math.hypot(a, b) * res, via, saut: a + b === 3 });
    }
    this.regler(REGLAGES);
  }

  regler(r) {
    const v = { ...VITESSES, [CL.FORET]: r.foret / 100, [CL.SEMI]: r.semi / 100, [CL.VERT1]: r.vert1 / 100, [CL.VERT2]: r.vert2 / 100 };
    this.sm = r.allure / 1000; // secondes par mètre sur piste plate
    this.rapide = Math.max(...Object.values(v));
    this.lent = new Float32Array(this.n); // secondes par mètre à plat, 0 = infranchissable
    for (let k = 0; k < this.n; k++) {
      const c = this.cls[k], f = v[c];
      if (!f) continue;
      const s = this.raide[k];
      this.lent[k] = estChemin(c) ? this.sm / f : (this.sm / f) * (100 / this.mul[k]) * (1 + 2 * s * s);
    }
    this.pente = new Float32Array(2 * N_PENTE + 1);
    for (let i = 0; i <= 2 * N_PENTE; i++) this.pente[i] = effortPente(((i - N_PENTE) / N_PENTE) * PENTE_MAX, r.montee / 100);
  }
  effort(g) { return this.pente[Math.round((Math.max(-PENTE_MAX, Math.min(PENTE_MAX, g)) / PENTE_MAX) * N_PENTE) + N_PENTE]; }

  case(p) { return Math.floor(p[1] / this.res) * this.w + Math.floor(p[0] / this.res); }
  // Un poste est souvent sur une falaise ou un bloc : on part de la case praticable la plus proche
  accroche(p, max = 25) {
    const ci = Math.floor(p[1] / this.res), cj = Math.floor(p[0] / this.res), R = Math.ceil(max / this.res);
    let best = -1, bd = Infinity;
    for (let i = Math.max(2, ci - R); i <= Math.min(this.h - 3, ci + R); i++) for (let j = Math.max(2, cj - R); j <= Math.min(this.w - 3, cj + R); j++) {
      const k = i * this.w + j, d = (i - ci) ** 2 + (j - cj) ** 2;
      if (this.lent[k] > 0 && this.lent[k] < this.sm * 8 && d < bd && d <= R * R) { bd = d; best = k; }
    }
    return best;
  }

  // hors : multiplicateur hors chemin ; malus : multiplicateur par case (ou null)
  chercher(a, b, hors = 1, malus = null) {
    const { w, res, g, vu, prec, lent, cls, z, tas, pas } = this, tour = ++this.tour;
    const bi = Math.floor(b / w), bj = b % w, hmin = (this.sm / this.rapide) * 0.88 * res;
    const h = k => Math.hypot(Math.floor(k / w) - bi, (k % w) - bj) * hmin;
    const cout = k => lent[k] * (hors !== 1 && !estChemin(cls[k]) ? hors : 1) * (malus ? malus[k] : 1);
    tas.vider(); g[a] = 0; vu[a] = tour; prec[a] = -1; tas.ajouter(h(a), a);
    const clos = this.clos || (this.clos = new Int32Array(this.n));
    while (tas.n) {
      const k = tas.retirer();
      if (clos[k] === tour) continue;
      clos[k] = tour;
      if (k === b) return this.remonter(b);
      const ck = cout(k), gk = g[k], zk = z[k];
      for (const p of pas) {
        const v = k + p.d;
        if (v < 0 || v >= this.n || !lent[v] || clos[v] === tour) continue;
        let m = ck + cout(v), nb = 2;
        if (p.saut) {
          const x = lent[k + p.via[0]] ? cout(k + p.via[0]) : 0, y = lent[k + p.via[1]] ? cout(k + p.via[1]) : 0;
          if (!x || !y) continue;
          m += x + y; nb = 4;
        } else if (p.via.length && !lent[k + p.via[0]] && !lent[k + p.via[1]]) continue;
        const t = gk + (m / nb) * p.l * this.effort((z[v] - zk) / p.l);
        if (vu[v] !== tour || t < g[v]) { vu[v] = tour; g[v] = t; prec[v] = k; tas.ajouter(t + h(v), v); }
      }
    }
    return null;
  }
  remonter(b) {
    const r = [];
    for (let k = b; k >= 0; k = this.prec[k]) r.push([((k % this.w) + 0.5) * this.res, (Math.floor(k / this.w) + 0.5) * this.res]);
    return r.reverse();
  }

  // Temps d'un segment droit ; Infinity s'il traverse un obstacle infranchissable. Un pas élémentaire
  // de la grille peut frôler le coin d'une case bloquée : strict = false l'accepte.
  segment(a, b, hors = 1, malus = null, strict = true) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!l) return 0;
    // Pente mesurée tous les 4 m : un ravin traversé en ligne droite doit coûter sa descente et sa remontée
    const m = Math.max(1, Math.round(l / 4)), n = Math.max(1, Math.ceil(l / m / (this.res * 0.5))), pt = u => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    let total = 0, kp = this.case(a), z0 = this.alt(a);
    for (let j = 0; j < m; j++) {
      let t = 0;
      for (let i = 0; i < n; i++) {
        let k = this.case(pt((j + (i + 0.5) / n) / m));
        if (!this.lent[k]) { if (strict) return Infinity; k = kp; }
        kp = k;
        t += this.lent[k] * (estChemin(this.cls[k]) ? 1 : hors) * (malus ? malus[k] : 1);
      }
      const z1 = this.alt(pt((j + 1) / m));
      total += (t / n) * (l / m) * this.effort((z1 - z0) / (l / m));
      z0 = z1;
    }
    return total;
  }
  alt(p) { return this.relief.val(p[0], p[1]); }

  // Remplace les escaliers de la grille par des lignes droites tant que ça ne coûte pas de temps
  lisser(pts, hors, malus) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + this.segment(pts[i - 1], pts[i], hors, malus, false));
    const res = [pts[0]];
    for (let i = 0; i < pts.length - 1;) {
      let j = i + 1;
      for (const saut of [16, 11, 8, 6, 4, 3, 2]) {
        const c = Math.min(pts.length - 1, i + saut);
        if (c > i + 1 && this.segment(pts[i], pts[c], hors, malus) <= (cum[c] - cum[i]) * 1.003) { j = c; break; }
      }
      res.push(pts[j]); i = j;
    }
    return res;
  }

  mesurer(pts) {
    const r = reechantillonner(pts, 5), profil = [], horaire = [0];
    let d = 0, t = 0, chemin = 0, dplus = 0, bas = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      d += l; t += this.segment(pts[i - 1], pts[i], 1, null, false); horaire.push(t);
      const n = Math.max(1, Math.round(l / 2));
      for (let u = 0; u < n; u++) if (estChemin(this.cls[this.case([0, 1].map(c => pts[i - 1][c] + ((pts[i][c] - pts[i - 1][c]) * (u + 0.5)) / n))])) chemin += l / n;
    }
    let s = 0;
    r.forEach((p, i) => {
      const z = this.alt(p);
      if (i) s += Math.hypot(p[0] - r[i - 1][0], p[1] - r[i - 1][1]);
      profil.push([s, z]);
      if (z < bas) bas = z; else if (z > bas + 1) { dplus += z - bas; bas = z; } // 1 m de marge contre le bruit
    });
    return { pts, distance: d, temps: t, chemin: d ? chemin / d : 0, dplus, profil, horaire };
  }

  // Part de l'itinéraire qui suit (à moins de r mètres) un autre itinéraire
  recouvrement(pts, autre, r = 30) {
    const a = reechantillonner(pts, 10), b = reechantillonner(autre, 10);
    let n = 0;
    for (const p of a) if (b.some(q => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 <= r * r)) n++;
    return n / a.length;
  }

  // Cases proches des itinéraires déjà trouvés : pénalisées, sauf aux abords des postes
  malusAutour(itis, a, b, force) {
    const m = new Float32Array(this.n).fill(1), { w, h, res } = this, R = Math.round(45 / res);
    const libre = Math.min(80, 0.15 * Math.hypot(a[0] - b[0], a[1] - b[1]));
    for (const it of itis) for (const p of reechantillonner(it.pts, 15)) {
      if (Math.hypot(p[0] - a[0], p[1] - a[1]) < libre || Math.hypot(p[0] - b[0], p[1] - b[1]) < libre) continue;
      const ci = Math.floor(p[1] / res), cj = Math.floor(p[0] / res);
      for (let i = Math.max(0, ci - R); i <= Math.min(h - 1, ci + R); i++) for (let j = Math.max(0, cj - R); j <= Math.min(w - 1, cj + R); j++)
        if ((i - ci) ** 2 + (j - cj) ** 2 <= R * R) m[i * w + j] = force;
    }
    return m;
  }

  interposte(a, b) {
    const direct = Math.hypot(a[0] - b[0], a[1] - b[1]), ka = this.accroche(a), kb = this.accroche(b);
    if (ka < 0 || kb < 0) return { direct, erreur: 'Un des deux postes est hors carte ou en zone interdite.' };
    const trouver = (hors, malus) => {
      const brut = this.chercher(ka, kb, hors, malus);
      return brut && this.mesurer(this.lisser(brut, hors, malus));
    };
    const rapide = trouver(1, null);
    if (!rapide) return { direct, erreur: 'Aucun passage possible entre ces deux postes.' };
    const res = { direct, rapide, chemin: null, autre: null };

    // Par les chemins : quitter le chemin « coûte » 3 fois plus, moins si le détour devient absurde
    for (const hors of [3, 2, 1.5]) {
      const c = trouver(hors, null);
      if (c.temps > rapide.temps * 1.8) continue;
      if (this.recouvrement(c.pts, rapide.pts) > 0.9 && this.recouvrement(rapide.pts, c.pts) > 0.9) break;
      if (c.temps <= rapide.temps) res.rapide = c; // à égalité près, le chemin l'emporte
      else res.chemin = c;
      break;
    }
    const connus = [res.rapide, res.chemin].filter(Boolean);
    let meilleur = null;
    for (const force of [1.6, 2.5, 4]) {
      const c = trouver(1, this.malusAutour(connus, a, b, force));
      if (!c || c.temps > rapide.temps * 1.45) break;
      if (connus.every(k => this.recouvrement(c.pts, k.pts) < 0.55)) { meilleur = c; break; }
    }
    if (meilleur && meilleur.temps < res.rapide.temps) [res.rapide, meilleur] = [meilleur, res.rapide];
    res.autre = meilleur;
    return res;
  }
}

class Tas {
  constructor() { this.c = new Float32Array(1 << 16); this.v = new Int32Array(1 << 16); this.n = 0; }
  vider() { this.n = 0; }
  ajouter(c, v) {
    if (this.n === this.c.length) {
      const a = new Float32Array(this.n * 2), b = new Int32Array(this.n * 2);
      a.set(this.c); b.set(this.v); this.c = a; this.v = b;
    }
    let i = this.n++;
    while (i) { const p = (i - 1) >> 1; if (this.c[p] <= c) break; this.c[i] = this.c[p]; this.v[i] = this.v[p]; i = p; }
    this.c[i] = c; this.v[i] = v;
  }
  retirer() {
    const r = this.v[0], c = this.c[--this.n], v = this.v[this.n];
    let i = 0;
    for (;;) {
      let f = 2 * i + 1;
      if (f >= this.n) break;
      if (f + 1 < this.n && this.c[f + 1] < this.c[f]) f++;
      if (this.c[f] >= c) break;
      this.c[i] = this.c[f]; this.v[i] = this.v[f]; i = f;
    }
    this.c[i] = c; this.v[i] = v;
    return r;
  }
}
