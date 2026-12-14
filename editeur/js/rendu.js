// Rendu de la carte sur un canvas 2D, couleur par couleur (ordre d'impression ISOM).

import { COULEURS, COULEUR, SYMBOLE, couleursDuSymbole, rayonPoint, demiLargeur } from './symboles.js?v=1';
import { boite, boitesSeCroisent } from './geo.js?v=1';

/** Vue : centre (m), zoom k (px écran par m), taille en px CSS. */
export class Vue {
  constructor() { this.cx = 0; this.cy = 0; this.k = 0.5; this.w = 800; this.h = 600; }
  versEcran(x, y) { return [(x - this.cx) * this.k + this.w / 2, (this.cy - y) * this.k + this.h / 2]; }
  versMonde(sx, sy) { return [(sx - this.w / 2) / this.k + this.cx, this.cy - (sy - this.h / 2) / this.k]; }
  boite(marge = 0) {
    const dx = this.w / 2 / this.k + marge, dy = this.h / 2 / this.k + marge;
    return [this.cx - dx, this.cy - dy, this.cx + dx, this.cy + dy];
  }
  zoomer(f, sx = this.w / 2, sy = this.h / 2) {
    const [x, y] = this.versMonde(sx, sy);
    this.k = Math.min(400, Math.max(0.002, this.k * f));
    this.cx = x - (sx - this.w / 2) / this.k;
    this.cy = y + (sy - this.h / 2) / this.k;
  }
  cadrer([x0, y0, x1, y1], marge = 0.05) {
    this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2;
    this.k = Math.min(this.w / Math.max(1, (x1 - x0) * (1 + 2 * marge)), this.h / Math.max(1, (y1 - y0) * (1 + 2 * marge)));
  }
  copie() { const v = new Vue(); Object.assign(v, this); return v; }
}

const cacheBoites = new WeakMap();
export function boiteObjet(o, carte) {
  let b = cacheBoites.get(o);
  if (!b) {
    b = boite(o.pts);
    const sym = SYMBOLE[o.sym];
    // marge pour la largeur du symbole (en m)
    const m = (o.type === 'point' ? rayonPoint(sym) : o.type === 'ligne' ? demiLargeur(sym) : o.type === 'texte' ? (sym.taille || 2) * Math.max(1, (o.texte || '').length / 2) : 0) * carte.mParMm;
    b = [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
    cacheBoites.set(o, b);
  }
  return b;
}

/** Polyligne décalée (px) — positif = à gauche du sens de parcours. */
function decaler(p, n, d, ferme) {
  // p : Float64Array [x0,y0,x1,y1…] ; supprime les doublons
  const xs = [], ys = [];
  for (let i = 0; i < n; i++) {
    const x = p[2 * i], y = p[2 * i + 1];
    if (xs.length && Math.abs(x - xs.at(-1)) < 1e-6 && Math.abs(y - ys.at(-1)) < 1e-6) continue;
    xs.push(x); ys.push(y);
  }
  const m = xs.length, out = new Float64Array(2 * m);
  if (m < 2) return { pts: out, n: 0 };
  const normale = (i, j) => { const dx = xs[j] - xs[i], dy = ys[j] - ys[i], L = Math.hypot(dx, dy) || 1; return [dy / L, -dx / L]; };
  for (let i = 0; i < m; i++) {
    const prec = i > 0 ? i - 1 : (ferme ? m - 1 : -1), suiv = i < m - 1 ? i + 1 : (ferme ? 0 : -1);
    let nx, ny;
    if (prec < 0) [nx, ny] = normale(i, suiv);
    else if (suiv < 0) [nx, ny] = normale(prec, i);
    else {
      const [ax, ay] = normale(prec, i), [bx, by] = normale(i, suiv);
      let sx = ax + bx, sy = ay + by; const L = Math.hypot(sx, sy);
      if (L < 1e-6) { nx = ax; ny = ay; }
      else { sx /= L; sy /= L; const c = Math.max(0.35, sx * ax + sy * ay); nx = sx / c; ny = sy / c; }
    }
    out[2 * i] = xs[i] + nx * d; out[2 * i + 1] = ys[i] + ny * d;
  }
  return { pts: out, n: m };
}

/** Positions le long d'une polyligne écran : [{x, y, dx, dy}]. */
function positionsLe(p, n, ferme, distances) {
  const res = [];
  let seg = 0, cumul = 0;
  const N = ferme ? n : n - 1;
  for (const d of distances) {
    while (seg < N) {
      const i = seg, j = (seg + 1) % n;
      const L = Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]);
      if (cumul + L >= d || seg === N - 1) {
        const t = L ? Math.min(1, Math.max(0, (d - cumul) / L)) : 0;
        const dx = L ? (p[2 * j] - p[2 * i]) / L : 1, dy = L ? (p[2 * j + 1] - p[2 * i + 1]) / L : 0;
        res.push({ x: p[2 * i] + t * (p[2 * j] - p[2 * i]), y: p[2 * i + 1] + t * (p[2 * j + 1] - p[2 * i + 1]), dx, dy });
        break;
      }
      cumul += L; seg++;
    }
  }
  return res;
}

function longueurEcran(p, n, ferme) {
  let L = 0;
  for (let i = 1; i < n; i++) L += Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]);
  if (ferme && n > 2) L += Math.hypot(p[0] - p[2 * n - 2], p[1] - p[2 * n - 1]);
  return L;
}

export class Rendu {
  constructor(canvas, carte, vue) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.carte = carte; this.vue = vue;
    this.fonds = [];               // couches de fond (voir fonds.js) : {visible, opacite, dessiner(ctx, vue, rendu)}
    this.opaciteCarte = 1;
    this.masquees = new Set();     // codes de symboles masqués
    this.selection = new Set();
    this.surcouches = [];          // fonctions (ctx, rendu) pour l'outil courant
    this.dpr = window.devicePixelRatio || 1;
    this.statistiques = { objets: 0, ms: 0 };
  }

  get mmPx() { return this.carte.mParMm * this.vue.k; }

  redimensionner(w, h) {
    this.dpr = window.devicePixelRatio || 1;
    this.vue.w = w; this.vue.h = h;
    this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
  }

  /** Transforme une matrice en coordonnées CSS px vers le canvas (tient compte du dpr). */
  tf(ctx, a, b, c, d, e, f) { const r = this.dpr; ctx.setTransform(a * r, b * r, c * r, d * r, e * r, f * r); }

  /** Rendu complet. */
  dessiner() {
    const t0 = performance.now();
    const { ctx, vue } = this;
    this.tf(ctx, 1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, vue.w, vue.h);
    for (const f of this.fonds) if (f.visible && !f.dessus) { ctx.save(); ctx.globalAlpha = f.opacite; f.dessiner(ctx, vue, this); ctx.restore(); this.tf(ctx, 1, 0, 0, 1, 0, 0); }
    if (this.opaciteCarte < 1) {
      // carte semi-transparente : rendu hors écran puis composition
      if (!this._hors || this._hors.width !== this.canvas.width || this._hors.height !== this.canvas.height) {
        this._hors = document.createElement('canvas'); this._hors.width = this.canvas.width; this._hors.height = this.canvas.height;
      }
      const c2 = this._hors.getContext('2d');
      c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, this._hors.width, this._hors.height);
      this.dessinerObjets(c2, vue, this.dpr);
      this.tf(ctx, 1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = this.opaciteCarte;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this._hors, 0, 0);
      ctx.globalAlpha = 1;
    } else this.dessinerObjets(ctx, vue, this.dpr);
    for (const f of this.fonds) if (f.visible && f.dessus) { ctx.save(); ctx.globalAlpha = f.opacite; f.dessiner(ctx, vue, this); ctx.restore(); }
    this.tf(ctx, 1, 0, 0, 1, 0, 0);
    this.dessinerSelection(ctx);
    for (const s of this.surcouches) { ctx.save(); this.tf(ctx, 1, 0, 0, 1, 0, 0); s(ctx, this); ctx.restore(); }
    this.statistiques.ms = performance.now() - t0;
  }

  /**
   * Dessine les objets de la carte dans ctx pour la vue donnée (utilisé aussi pour l'export).
   * dpr : facteur pixels / px CSS.
   */
  dessinerObjets(ctx, vue, dpr = 1, carte = this.carte) {
    const sauveVue = this.vue, sauveDpr = this.dpr, sauveCarte = this.carte;
    this.vue = vue; this.dpr = dpr; this.carte = carte;
    try {
      const vb = vue.boite();
      const parRang = COULEURS.map(() => []);
      let n = 0;
      const ecran = new Map();
      const mmPx = this.mmPx;
      for (const o of carte.liste) {
        if (this.masquees.has(o.sym)) continue;
        if (!boitesSeCroisent(boiteObjet(o, carte), vb)) continue;
        const sym = SYMBOLE[o.sym]; if (!sym) continue;
        n++;
        for (const [c, els] of couleursDuSymbole(sym)) parRang[COULEUR[c].rang].push(o, els);
      }
      this.statistiques.objets = n;
      const pts = o => {
        let p = ecran.get(o);
        if (!p) {
          p = this.versEcran(o.pts, vue);
          if (o.trous) p.trous = o.trous.map(t => this.versEcran(t, vue));
          ecran.set(o, p);
        }
        return p;
      };
      for (let r = COULEURS.length - 1; r >= 0; r--) {
        const liste = parRang[r]; if (!liste.length) continue;
        const couleur = COULEURS[r].rgb;
        ctx.fillStyle = couleur; ctx.strokeStyle = couleur;
        for (let i = 0; i < liste.length; i += 2) {
          const o = liste[i], els = liste[i + 1];
          const p = pts(o);
          for (const e of els) this.dessinerElement(ctx, o, p, e, mmPx, couleur);
        }
      }
    } finally {
      this.vue = sauveVue; this.dpr = sauveDpr; this.carte = sauveCarte;
    }
  }

  versEcran(pts, vue = this.vue) {
    const a = new Float64Array(pts.length * 2);
    const { cx, cy, k, w, h } = vue;
    for (let i = 0; i < pts.length; i++) { a[2 * i] = (pts[i][0] - cx) * k + w / 2; a[2 * i + 1] = (cy - pts[i][1]) * k + h / 2; }
    return a;
  }

  chemin(ctx, p, n, ferme) {
    ctx.moveTo(p[0], p[1]);
    for (let i = 1; i < n; i++) ctx.lineTo(p[2 * i], p[2 * i + 1]);
    if (ferme) ctx.closePath();
  }

  cheminSurface(ctx, p) {
    ctx.beginPath();
    this.chemin(ctx, p, p.length / 2, true);
    for (const t of p.trous || []) this.chemin(ctx, t, t.length / 2, true);
  }

  dessinerElement(ctx, o, p, e, mmPx, couleur) {
    const n = p.length / 2;
    if (o.type === 'point') return this.dessinerPoint(ctx, p[0], p[1], o.rot || 0, e, mmPx);
    if (o.type === 'texte') return this.dessinerTexte(ctx, o, p, mmPx);
    this.tf(ctx, 1, 0, 0, 1, 0, 0);
    if (o.type === 'surface') {
      switch (e.t) {
        case 'aplat': this.cheminSurface(ctx, p); ctx.fill('evenodd'); return;
        case 'bord': {
          ctx.lineWidth = Math.max(0.5, e.l * mmPx); ctx.setLineDash(e.tirets ? e.tirets.map(v => v * mmPx) : []);
          ctx.lineJoin = 'round';
          this.cheminSurface(ctx, p); ctx.stroke(); ctx.setLineDash([]); return;
        }
        case 'hachures': return this.dessinerHachures(ctx, o, p, e, mmPx);
        case 'semis': return this.dessinerSemis(ctx, o, p, e, mmPx, couleur);
      }
      return;
    }
    // ligne
    const ferme = !!o.ferme;
    switch (e.t) {
      case 'trait': {
        let q = p, m = n;
        if (e.decal) { const r = decaler(p, n, e.decal * mmPx, ferme); q = r.pts; m = r.n; }
        if (m < 2) return;
        ctx.lineWidth = Math.max(0.6, e.l * mmPx);
        ctx.lineCap = e.tirets ? 'butt' : 'butt'; ctx.lineJoin = 'round';
        ctx.setLineDash(e.tirets && e.tirets[0] * mmPx > 0.8 ? e.tirets.map(v => v * mmPx) : []);
        ctx.beginPath(); this.chemin(ctx, q, m, ferme); ctx.stroke();
        ctx.setLineDash([]);
        return;
      }
      case 'motifs': {
        if (mmPx * e.pas < 1.2) {
          // trop petit à cette échelle : un trait fin pour garder la ligne visible
          if (!SYMBOLE[o.sym].el.some(x => x.t === 'trait')) { ctx.lineWidth = 0.6; ctx.beginPath(); this.chemin(ctx, p, n, ferme); ctx.stroke(); }
          return;
        }
        const L = longueurEcran(p, n, ferme);
        const fin = e.fin * mmPx, pas = e.pas * mmPx;
        const ds = [];
        if (L <= 2 * fin) ds.push(L / 2);
        else {
          const nb = Math.max(1, Math.round((L - 2 * fin) / pas)), s = (L - 2 * fin) / nb;
          for (let k = 0; k <= nb; k++) ds.push(fin + k * s);
        }
        if (e.extremites && L > fin) { ds.unshift(0.06 * mmPx); ds.push(L - 0.06 * mmPx); }
        for (const q of positionsLe(p, n, ferme, ds)) this.dessinerLocal(ctx, q.x, q.y, q.dx, q.dy, e.el, mmPx);
        return;
      }
      case 'sommets': {
        for (let i = 0; i < n; i++) {
          const a = i > 0 ? i - 1 : i, b = i < n - 1 ? i + 1 : i;
          let dx = p[2 * b] - p[2 * a], dy = p[2 * b + 1] - p[2 * a + 1]; const L = Math.hypot(dx, dy) || 1;
          this.dessinerLocal(ctx, p[2 * i], p[2 * i + 1], dx / L, dy / L, e.el, mmPx);
        }
        return;
      }
      case 'bouts': {
        const [q0] = positionsLe(p, n, false, [0]);
        const L = longueurEcran(p, n, false);
        const [q1] = positionsLe(p, n, false, [L]);
        this.dessinerLocal(ctx, q0.x, q0.y, q0.dx, q0.dy, e.el, mmPx);
        this.dessinerLocal(ctx, q1.x, q1.y, q1.dx, q1.dy, e.el.map(s => ({ ...s, pts: s.pts.map(([x, y]) => [-x, y]) })), mmPx);
        return;
      }
    }
  }

  /** Éléments ponctuels dans le repère d'une ligne (x le long, y à gauche). */
  dessinerLocal(ctx, x, y, dx, dy, els, mmPx) {
    // local (u, v) → écran : (x, y) + s·u·(dx, dy) + s·v·(dy, -dx)
    this.tf(ctx, mmPx * dx, mmPx * dy, mmPx * dy, -mmPx * dx, x, y);
    for (const s of els) this.formeLocale(ctx, s, mmPx);
    this.tf(ctx, 1, 0, 0, 1, 0, 0);
  }

  dessinerPoint(ctx, sx, sy, rot, e, mmPx) {
    const c = Math.cos(rot), s = Math.sin(rot);
    // local (x, y) y vers le haut, rotation trigonométrique → écran (y vers le bas)
    this.tf(ctx, mmPx * c, -mmPx * s, -mmPx * s, -mmPx * c, sx, sy);
    this.formeLocale(ctx, e, mmPx);
    this.tf(ctx, 1, 0, 0, 1, 0, 0);
  }

  /** Dessine un élément de forme en unités mm (transformation déjà posée). */
  formeLocale(ctx, e, mmPx) {
    const minL = 0.6 / Math.max(mmPx, 1e-6);
    switch (e.t) {
      case 'disque':
        ctx.beginPath(); ctx.arc(e.x || 0, e.y || 0, Math.max(e.r, 0.5 / Math.max(mmPx, 1e-6)), 0, 2 * Math.PI); ctx.fill(); return;
      case 'ellipse':
        ctx.beginPath(); ctx.ellipse(0, 0, e.rx, e.ry, 0, 0, 2 * Math.PI); ctx.fill(); return;
      case 'cercle':
        ctx.lineWidth = Math.max(e.l, minL); ctx.beginPath(); ctx.arc(0, 0, e.r, 0, 2 * Math.PI); ctx.stroke(); return;
      case 'arc':
        ctx.lineWidth = Math.max(e.l, minL); ctx.lineCap = 'butt'; ctx.beginPath();
        ctx.arc(e.x || 0, e.y || 0, e.r, e.a0 * Math.PI / 180, e.a1 * Math.PI / 180); ctx.stroke(); return;
      case 'segment':
        ctx.lineWidth = Math.max(e.l, minL); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
        ctx.beginPath(); ctx.moveTo(e.pts[0][0], e.pts[0][1]);
        for (let i = 1; i < e.pts.length; i++) ctx.lineTo(e.pts[i][0], e.pts[i][1]);
        if (e.ferme) ctx.closePath();
        ctx.stroke(); return;
      case 'poly':
        ctx.beginPath(); ctx.moveTo(e.pts[0][0], e.pts[0][1]);
        for (let i = 1; i < e.pts.length; i++) ctx.lineTo(e.pts[i][0], e.pts[i][1]);
        ctx.closePath(); ctx.fill(); return;
    }
  }

  dessinerTexte(ctx, o, p, mmPx) {
    const sym = SYMBOLE[o.sym];
    const taille = sym.taille * mmPx;
    if (taille < 2) return;
    const c = Math.cos(o.rot || 0), s = Math.sin(o.rot || 0);
    this.tf(ctx, c, -s, s, c, p[0], p[1]);
    ctx.font = `${taille}px "Arial", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(o.texte || '', 0, 0);
    this.tf(ctx, 1, 0, 0, 1, 0, 0);
  }

  /** Repère du motif : coordonnées « mm de symbole » tournées, ancrées sur l'origine du système. */
  repere(angle) {
    const a = angle * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), m = this.carte.mParMm, v = this.vue;
    return {
      // terrain → (u le long des rangées, w perpendiculaire)
      versMotif: (X, Y) => { const U = X / m, V = Y / m; return [U * ca + V * sa, -U * sa + V * ca]; },
      versEcran: (u, w) => { const U = u * ca - w * sa, V = u * sa + w * ca; return [(U * m - v.cx) * v.k + v.w / 2, (v.cy - V * m) * v.k + v.h / 2]; },
      ca, sa,
    };
  }

  zoneMotif(o, angle) {
    // emprise visible de la surface, exprimée dans le repère du motif
    const b = boiteObjet(o, this.carte), vb = this.vue.boite();
    const x0 = Math.max(b[0], vb[0]), y0 = Math.max(b[1], vb[1]), x1 = Math.min(b[2], vb[2]), y1 = Math.min(b[3], vb[3]);
    if (x0 >= x1 || y0 >= y1) return null;
    const R = this.repere(angle);
    let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    for (const [X, Y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
      const [u, w] = R.versMotif(X, Y);
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w);
    }
    return { R, u0, u1, w0, w1 };
  }

  dessinerHachures(ctx, o, p, e, mmPx) {
    const z = this.zoneMotif(o, e.angle); if (!z) return;
    const pasPx = e.pas * mmPx;
    ctx.save();
    this.cheminSurface(ctx, p); ctx.clip('evenodd');
    if (pasPx < 2.5) {
      // trop serré : teinte moyenne
      ctx.globalAlpha *= Math.min(1, e.l / e.pas);
      this.cheminSurface(ctx, p); ctx.fill('evenodd');
    } else {
      ctx.lineWidth = Math.max(0.5, e.l * mmPx); ctx.lineCap = 'butt';
      ctx.beginPath();
      for (let k = Math.ceil(z.w0 / e.pas); k * e.pas <= z.w1; k++) {
        const [ax, ay] = z.R.versEcran(z.u0, k * e.pas), [bx, by] = z.R.versEcran(z.u1, k * e.pas);
        ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  dessinerSemis(ctx, o, p, e, mmPx, couleur) {
    const z = this.zoneMotif(o, e.angle); if (!z) return;
    const pasPx = Math.min(e.pas, e.pasLigne) * mmPx;
    ctx.save();
    this.cheminSurface(ctx, p); ctx.clip('evenodd');
    const nb = ((z.u1 - z.u0) / e.pas + 1) * ((z.w1 - z.w0) / e.pasLigne + 1);
    if (pasPx < 4 || nb > 60000) {
      // teinte moyenne : surface couverte par les éléments
      let a = 0;
      for (const s of e.el) a += s.t === 'disque' ? Math.PI * s.r * s.r : s.t === 'segment' ? s.l * Math.hypot(s.pts[1][0] - s.pts[0][0], s.pts[1][1] - s.pts[0][1]) : s.t === 'poly' ? 0.3 : 0.05;
      ctx.globalAlpha *= Math.min(1, a / (e.pas * e.pasLigne));
      this.tf(ctx, 1, 0, 0, 1, 0, 0);
      this.cheminSurface(ctx, p); ctx.fill('evenodd');
    } else {
      const { ca, sa } = z.R;
      for (let k = Math.floor(z.w0 / e.pasLigne) - 1; k * e.pasLigne <= z.w1 + e.pasLigne; k++) {
        const dec = e.quinconce && (k & 1) ? e.pas / 2 : 0;
        for (let m = Math.floor(z.u0 / e.pas) - 1; m * e.pas <= z.u1 + e.pas; m++) {
          const [sx, sy] = z.R.versEcran(m * e.pas + dec, k * e.pasLigne);
          // repère local tourné de l'angle du motif (y vers le haut)
          this.tf(ctx, mmPx * ca, -mmPx * sa, -mmPx * sa, -mmPx * ca, sx, sy);
          for (const s of e.el) this.formeLocale(ctx, s, mmPx);
        }
      }
    }
    ctx.restore();
  }

  dessinerSelection(ctx) {
    if (!this.selection.size) return;
    ctx.save();
    ctx.lineWidth = 2; ctx.strokeStyle = '#e8197d'; ctx.fillStyle = 'rgba(232,25,125,.12)';
    ctx.setLineDash([6, 4]);
    for (const id of this.selection) {
      const o = this.carte.get(id); if (!o) continue;
      const p = this.versEcran(o.pts);
      ctx.beginPath();
      if (o.type === 'point' || o.type === 'texte') {
        const r = Math.max(6, rayonPoint(SYMBOLE[o.sym]) * this.mmPx + 3);
        ctx.arc(p[0], p[1], r, 0, 2 * Math.PI); ctx.stroke();
      } else {
        this.chemin(ctx, p, p.length / 2, o.type === 'surface' || o.ferme);
        for (const t of o.trous || []) { const q = this.versEcran(t); this.chemin(ctx, q, q.length / 2, true); }
        if (o.type === 'surface') ctx.fill('evenodd');
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}
