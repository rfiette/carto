// Outils d'édition : sélection / modification des sommets, dessin, rectangle, zone de travail, main.

import { SYMBOLE, rayonPoint, demiLargeur } from './symboles.js?v=1';
import { distPolyligne, pointDansSurface, aireSignee, boite } from './geo.js?v=1';
import { boiteObjet } from './rendu.js?v=1';

const TOL = 8; // tolérance de clic en px

/** Objet sous le pointeur : points et textes d'abord, puis lignes, puis la plus petite surface. */
export function objetEn(app, x, y, tolPx = TOL) {
  const { carte, rendu, vue } = app;
  const tol = tolPx / vue.k, mmPx = rendu.mmPx;
  let best = null, bestD = Infinity;
  const candidats = carte.liste.filter(o => !rendu.masquees.has(o.sym));
  for (let i = candidats.length - 1; i >= 0; i--) {
    const o = candidats[i];
    if (o.type !== 'point' && o.type !== 'texte') continue;
    const r = Math.max(tol, rayonPoint(SYMBOLE[o.sym]) * mmPx / vue.k);
    const d = Math.hypot(o.pts[0][0] - x, o.pts[0][1] - y);
    if (d <= r && d < bestD) { best = o; bestD = d; }
  }
  if (best) return best;
  for (let i = candidats.length - 1; i >= 0; i--) {
    const o = candidats[i];
    if (o.type !== 'ligne' && o.type !== 'surface') continue;
    const b = boiteObjet(o, carte);
    if (x < b[0] - tol || x > b[2] + tol || y < b[1] - tol || y > b[3] + tol) continue;
    const t = o.type === 'ligne' ? Math.max(tol, demiLargeur(SYMBOLE[o.sym]) * mmPx / vue.k) : tol;
    let d = distPolyligne([x, y], o.pts, o.type === 'surface' || o.ferme).d;
    for (const tr of o.trous || []) d = Math.min(d, distPolyligne([x, y], tr, true).d);
    if (d <= t && d < bestD) { best = o; bestD = d; }
  }
  if (best) return best;
  let aire = Infinity;
  for (let i = candidats.length - 1; i >= 0; i--) {
    const o = candidats[i];
    if (o.type !== 'surface') continue;
    const b = boiteObjet(o, carte);
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
    if (pointDansSurface([x, y], o.pts, o.trous)) {
      const a = Math.abs(aireSignee(o.pts));
      if (a < aire) { aire = a; best = o; }
    }
  }
  return best;
}

/** Aimantation : sommet proche (sinon point le plus proche sur un segment). */
export function aimanter(app, x, y, exclure = null) {
  if (!app.options.aimant) return null;
  const { carte, vue, rendu } = app;
  const tol = 10 / vue.k;
  let best = null, bestD = tol;
  for (const o of carte.liste) {
    if (o === exclure || o.id === exclure?.id || rendu.masquees.has(o.sym)) continue;
    const b = boiteObjet(o, carte);
    if (x < b[0] - tol || x > b[2] + tol || y < b[1] - tol || y > b[3] + tol) continue;
    for (const p of [o.pts, ...(o.trous || [])]) for (const q of p) {
      const d = Math.hypot(q[0] - x, q[1] - y);
      if (d < bestD) { bestD = d; best = { pt: [q[0], q[1]], type: 'sommet' }; }
    }
  }
  if (best) return best;
  bestD = tol * 0.7;
  for (const o of carte.liste) {
    if (o === exclure || o.id === exclure?.id || o.type === 'point' || o.type === 'texte' || rendu.masquees.has(o.sym)) continue;
    const b = boiteObjet(o, carte);
    if (x < b[0] - tol || x > b[2] + tol || y < b[1] - tol || y > b[3] + tol) continue;
    const ferme = o.type === 'surface' || o.ferme;
    const r = distPolyligne([x, y], o.pts, ferme);
    if (r.d < bestD) {
      const a = o.pts[r.i], c = o.pts[(r.i + 1) % o.pts.length];
      bestD = r.d; best = { pt: [a[0] + r.t * (c[0] - a[0]), a[1] + r.t * (c[1] - a[1])], type: 'segment' };
    }
  }
  return best;
}

function dessinerPoignee(ctx, x, y, plein = false, couleur = '#e8197d') {
  ctx.beginPath(); ctx.rect(x - 4, y - 4, 8, 8);
  ctx.fillStyle = plein ? couleur : '#fff'; ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = couleur; ctx.setLineDash([]); ctx.stroke();
}

function dessinerAimant(ctx, app, a) {
  if (!a) return;
  const [sx, sy] = app.vue.versEcran(...a.pt);
  ctx.beginPath(); ctx.arc(sx, sy, 7, 0, 2 * Math.PI);
  ctx.lineWidth = 2; ctx.strokeStyle = a.type === 'sommet' ? '#00a86b' : '#0077ff'; ctx.setLineDash([]); ctx.stroke();
}

// ── Sélection et modification ────────────────────────────────────────────
export class OutilSelection {
  constructor(app) { this.app = app; this.nom = 'selection'; this.curseur = 'default'; this.etat = null; }

  get sel() { return this.app.rendu.selection; }
  seul() {
    if (this.sel.size !== 1) return null;
    const o = this.app.carte.get([...this.sel][0]);
    return o && (o.type === 'ligne' || o.type === 'surface') ? o : null;
  }

  /** Poignée de sommet sous le pointeur : {anneau (-1 = contour), i}. */
  sommetEn(o, sx, sy) {
    const anneaux = [o.pts, ...(o.trous || [])];
    for (let a = 0; a < anneaux.length; a++) for (let i = 0; i < anneaux[a].length; i++) {
      const [px, py] = this.app.vue.versEcran(...anneaux[a][i]);
      if (Math.abs(px - sx) <= 6 && Math.abs(py - sy) <= 6) return { a: a - 1, i };
    }
    return null;
  }

  bas(e) {
    const { app } = this;
    const o = this.seul();
    if (o) {
      const h = this.sommetEn(o, e.sx, e.sy);
      if (h) {
        if (e.ev.altKey || e.ev.ctrlKey || e.ev.metaKey) { this.supprimerSommet(o, h); return; }
        this.etat = { mode: 'sommet', o, h, apercu: o };
        return;
      }
    }
    const cible = objetEn(app, e.x, e.y);
    if (cible && this.sel.has(cible.id) && !e.ev.shiftKey) {
      this.etat = { mode: 'deplacer', x0: e.x, y0: e.y, dx: 0, dy: 0 };
      return;
    }
    if (cible) {
      if (e.ev.shiftKey) { this.sel.has(cible.id) ? this.sel.delete(cible.id) : this.sel.add(cible.id); }
      else { this.sel.clear(); this.sel.add(cible.id); }
      this.etat = e.ev.shiftKey ? null : { mode: 'deplacer', x0: e.x, y0: e.y, dx: 0, dy: 0 };
      app.selectionChangee();
      return;
    }
    this.etat = { mode: 'cadre', sx0: e.sx, sy0: e.sy, sx1: e.sx, sy1: e.sy, ajout: e.ev.shiftKey };
  }

  deplacer(e) {
    const { app } = this;
    const s = this.etat;
    if (!s) {
      const o = this.seul();
      const h = o && this.sommetEn(o, e.sx, e.sy);
      app.curseur(h ? 'crosshair' : objetEn(app, e.x, e.y) ? 'pointer' : 'default');
      return;
    }
    if (s.mode === 'cadre') { s.sx1 = e.sx; s.sy1 = e.sy; app.demanderRendu(); }
    else if (s.mode === 'deplacer') { s.dx = e.x - s.x0; s.dy = e.y - s.y0; app.demanderRendu(); }
    else if (s.mode === 'sommet') {
      const a = aimanter(app, e.x, e.y, s.o);
      s.aimant = a;
      const p = a ? a.pt : [e.x, e.y];
      s.apercu = this.avecSommet(s.o, s.h, p);
      app.demanderRendu();
    }
  }

  haut(e) {
    const { app } = this;
    const s = this.etat; this.etat = null;
    if (!s) return;
    if (s.mode === 'cadre') {
      const [x0, y0] = app.vue.versMonde(Math.min(s.sx0, s.sx1), Math.max(s.sy0, s.sy1));
      const [x1, y1] = app.vue.versMonde(Math.max(s.sx0, s.sx1), Math.min(s.sy0, s.sy1));
      if (!s.ajout) this.sel.clear();
      if (Math.abs(s.sx1 - s.sx0) > 3 || Math.abs(s.sy1 - s.sy0) > 3) {
        for (const o of app.carte.liste) {
          if (app.rendu.masquees.has(o.sym)) continue;
          const b = boiteObjet(o, app.carte);
          if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue;
          if (o.pts.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)) this.sel.add(o.id);
        }
      }
      app.selectionChangee();
    } else if (s.mode === 'deplacer') {
      if (Math.hypot(s.dx, s.dy) * app.vue.k < 2) { app.demanderRendu(); return; }
      const remplacer = [...this.sel].map(id => app.carte.get(id)).filter(Boolean).map(o => translater(o, s.dx, s.dy));
      app.carte.modifier('Déplacement', { remplacer });
    } else if (s.mode === 'sommet') {
      if (s.apercu !== s.o) app.carte.modifier('Modification de sommet', { remplacer: [s.apercu] });
    }
    app.demanderRendu();
  }

  double(e) {
    // double-clic sur un segment de l'objet sélectionné : ajoute un sommet
    const o = this.seul(); if (!o) return;
    const anneaux = [o.pts, ...(o.trous || [])];
    let best = null;
    anneaux.forEach((pts, a) => {
      const r = distPolyligne([e.x, e.y], pts, o.type === 'surface' || o.ferme);
      if (r.d * this.app.vue.k < TOL && (!best || r.d < best.d)) best = { ...r, a: a - 1 };
    });
    if (!best) return;
    const n = { ...o, pts: o.pts.map(p => p.slice()), trous: o.trous?.map(t => t.map(p => p.slice())) };
    const cible = best.a < 0 ? n.pts : n.trous[best.a];
    cible.splice(best.i + 1, 0, [e.x, e.y]);
    this.app.carte.modifier('Ajout de sommet', { remplacer: [n] });
  }

  avecSommet(o, h, p) {
    const n = { ...o, pts: o.pts.slice(), trous: o.trous?.map(t => t.slice()) };
    if (h.a < 0) n.pts[h.i] = p; else n.trous[h.a][h.i] = p;
    return n;
  }

  supprimerSommet(o, h) {
    const n = { ...o, pts: o.pts.slice(), trous: o.trous?.map(t => t.slice()) };
    const cible = h.a < 0 ? n.pts : n.trous[h.a];
    const min = o.type === 'surface' ? 3 : 2;
    if (cible.length <= min) { this.app.statut('Impossible : trop peu de sommets.'); return; }
    cible.splice(h.i, 1);
    this.app.carte.modifier('Suppression de sommet', { remplacer: [n] });
  }

  surcouche(ctx, rendu) {
    const { app } = this; const s = this.etat;
    if (s?.mode === 'cadre') {
      ctx.setLineDash([4, 3]); ctx.lineWidth = 1; ctx.strokeStyle = '#0077ff'; ctx.fillStyle = 'rgba(0,119,255,.08)';
      ctx.beginPath(); ctx.rect(s.sx0, s.sy0, s.sx1 - s.sx0, s.sy1 - s.sy0); ctx.fill(); ctx.stroke();
    }
    if (s?.mode === 'deplacer' && (s.dx || s.dy)) {
      ctx.setLineDash([]); ctx.lineWidth = 1.5; ctx.strokeStyle = '#e8197d';
      for (const id of this.sel) {
        const o = app.carte.get(id); if (!o) continue;
        const t = translater(o, s.dx, s.dy);
        contour(ctx, rendu, t);
      }
    }
    const o = s?.mode === 'sommet' ? s.apercu : this.seul();
    if (o) {
      if (s?.mode === 'sommet') { ctx.setLineDash([]); ctx.lineWidth = 1.5; ctx.strokeStyle = '#e8197d'; contour(ctx, rendu, o); dessinerAimant(ctx, app, s.aimant); }
      [o.pts, ...(o.trous || [])].forEach(pts => pts.forEach((p, i) => {
        const [sx, sy] = app.vue.versEcran(...p); dessinerPoignee(ctx, sx, sy, i === 0);
      }));
    }
  }
}

function contour(ctx, rendu, o) {
  const p = rendu.versEcran(o.pts);
  ctx.beginPath();
  if (o.type === 'point' || o.type === 'texte') ctx.arc(p[0], p[1], 6, 0, 2 * Math.PI);
  else {
    rendu.chemin(ctx, p, p.length / 2, o.type === 'surface' || o.ferme);
    for (const t of o.trous || []) { const q = rendu.versEcran(t); rendu.chemin(ctx, q, q.length / 2, true); }
  }
  ctx.stroke();
}

export function translater(o, dx, dy) {
  const t = pts => pts.map(([x, y]) => [x + dx, y + dy]);
  return { ...o, pts: t(o.pts), trous: o.trous?.map(t) };
}

// ── Dessin (point, ligne, surface, texte selon le symbole) ───────────────
export class OutilDessin {
  constructor(app) { this.app = app; this.nom = 'dessin'; this.curseur = 'crosshair'; this.pts = []; this.souris = null; this.appui = null; }

  get sym() { return SYMBOLE[this.app.symbole]; }
  desactiver() { this.annuler(); }
  annuler() { this.pts = []; this.appui = null; this.app.demanderRendu(); }

  position(e) {
    const a = e.ev.shiftKey ? null : aimanter(this.app, e.x, e.y);
    this.aimant = a;
    return a ? a.pt : [e.x, e.y];
  }

  bas(e) {
    const sym = this.sym; if (!sym) return;
    const p = this.position(e);
    if (sym.type === 'point') { this.appui = { p, rot: 0, sx: e.sx, sy: e.sy }; return; }
    if (sym.type === 'texte') {
      const texte = this.app.demanderTexte('Texte :', '');
      if (texte) this.app.carte.modifier('Texte', { ajouter: [{ sym: sym.code, type: 'texte', pts: [p], texte }] });
      return;
    }
    // ligne / surface : fermer en cliquant sur le premier sommet
    if (this.pts.length >= 3) {
      const [fx, fy] = this.app.vue.versEcran(...this.pts[0]);
      if (Math.hypot(fx - e.sx, fy - e.sy) < 8) { this.terminer(true); return; }
    }
    this.pts.push(p);
    this.appui = { main: false, sx: e.sx, sy: e.sy };
    this.app.demanderRendu();
  }

  deplacer(e) {
    this.souris = this.position(e);
    const sym = this.sym;
    if (this.appui && sym?.type === 'point') {
      const [x0, y0] = this.appui.p;
      if (Math.hypot(e.sx - this.appui.sx, e.sy - this.appui.sy) > 6) this.appui.rot = Math.atan2(e.y - y0, e.x - x0);
    } else if (this.appui && this.pts.length) {
      // tracé à main levée tant que le bouton est enfoncé
      if (!this.appui.main && Math.hypot(e.sx - this.appui.sx, e.sy - this.appui.sy) > 6) this.appui.main = true;
      if (this.appui.main) {
        const [lx, ly] = this.app.vue.versEcran(...this.pts.at(-1));
        if (Math.hypot(e.sx - lx, e.sy - ly) > 4) this.pts.push([e.x, e.y]);
      }
    }
    this.app.demanderRendu();
  }

  haut(e) {
    const sym = this.sym;
    if (this.appui && sym?.type === 'point') {
      const { p, rot } = this.appui;
      this.app.carte.modifier('Point', { ajouter: [{ sym: sym.code, type: 'point', pts: [p], rot }] });
    } else if (this.appui?.main) {
      this.pts.push(this.position(e));
    }
    this.appui = null;
    this.app.demanderRendu();
  }

  double() {
    // le double-clic a déjà ajouté deux fois le même point
    if (this.pts.length > 1) { const a = this.pts.at(-1), b = this.pts.at(-2); if (Math.hypot(a[0] - b[0], a[1] - b[1]) * this.app.vue.k < 3) this.pts.pop(); }
    this.terminer(false);
  }

  terminer(ferme) {
    const sym = this.sym;
    const pts = this.pts.filter((p, i, t) => i === 0 || Math.hypot(p[0] - t[i - 1][0], p[1] - t[i - 1][1]) > 1e-3);
    this.pts = [];
    if (!sym) return;
    if (sym.type === 'surface' && pts.length >= 3) this.app.carte.modifier('Surface', { ajouter: [{ sym: sym.code, type: 'surface', pts }] });
    else if (sym.type === 'ligne' && pts.length >= 2) this.app.carte.modifier('Ligne', { ajouter: [{ sym: sym.code, type: 'ligne', pts, ferme: ferme && pts.length > 2 }] });
    this.app.demanderRendu();
  }

  touche(ev) {
    if (ev.key === 'Enter') { this.terminer(false); return true; }
    if (ev.key === 'Escape') { if (this.pts.length) { this.annuler(); return true; } return false; }
    if (ev.key === 'Backspace' && this.pts.length) { this.pts.pop(); this.app.demanderRendu(); return true; }
    return false;
  }

  surcouche(ctx, rendu) {
    const { app } = this;
    const sym = this.sym;
    if (this.appui && sym?.type === 'point') {
      const o = { id: -1, sym: sym.code, type: 'point', pts: [this.appui.p], rot: this.appui.rot };
      ctx.save(); rendu.carte = app.carte;
      for (const e of sym.el) { ctx.fillStyle = ctx.strokeStyle = '#e8197d'; rendu.dessinerPoint(ctx, ...app.vue.versEcran(...o.pts[0]), o.rot, e, rendu.mmPx); }
      ctx.restore();
    }
    if (this.pts.length) {
      const pts = this.souris && !this.appui?.main ? [...this.pts, this.souris] : this.pts;
      const p = rendu.versEcran(pts);
      ctx.setLineDash([]); ctx.lineWidth = 2; ctx.strokeStyle = '#e8197d';
      ctx.beginPath(); rendu.chemin(ctx, p, p.length / 2, sym?.type === 'surface'); ctx.stroke();
      if (sym?.type === 'surface') { ctx.fillStyle = 'rgba(232,25,125,.1)'; ctx.fill(); }
      this.pts.forEach((q, i) => { const [sx, sy] = app.vue.versEcran(...q); if (i === 0 || i === this.pts.length - 1 || this.pts.length < 60) dessinerPoignee(ctx, sx, sy, i === 0); });
    }
    dessinerAimant(ctx, app, this.aimant);
  }
}

// ── Rectangle (bâtiments) : deux clics pour un côté, un troisième pour la largeur ──
export class OutilRectangle {
  constructor(app) { this.app = app; this.nom = 'rectangle'; this.curseur = 'crosshair'; this.pts = []; this.souris = null; }
  desactiver() { this.pts = []; }
  coins() {
    const [a, b] = this.pts, c = this.souris;
    if (!a || !b || !c) return null;
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L, ny = dx / L, d = (c[0] - b[0]) * nx + (c[1] - b[1]) * ny;
    return [a, b, [b[0] + nx * d, b[1] + ny * d], [a[0] + nx * d, a[1] + ny * d]];
  }
  bas(e) {
    const a = aimanter(this.app, e.x, e.y); const p = a ? a.pt : [e.x, e.y];
    this.souris = p;
    if (this.pts.length < 2) { this.pts.push(p); return; }
    const c = this.coins(); this.pts = [];
    const sym = SYMBOLE[this.app.symbole];
    if (!c || !sym || sym.type === 'point' || sym.type === 'texte') return;
    if (sym.type === 'surface') this.app.carte.modifier('Rectangle', { ajouter: [{ sym: sym.code, type: 'surface', pts: c }] });
    else this.app.carte.modifier('Rectangle', { ajouter: [{ sym: sym.code, type: 'ligne', pts: c, ferme: true }] });
  }
  deplacer(e) { this.souris = [e.x, e.y]; this.app.demanderRendu(); }
  haut() {}
  touche(ev) { if (ev.key === 'Escape' && this.pts.length) { this.pts = []; this.app.demanderRendu(); return true; } return false; }
  surcouche(ctx, rendu) {
    const pts = this.pts.length === 2 ? this.coins() : this.pts.length === 1 && this.souris ? [this.pts[0], this.souris] : null;
    if (!pts) return;
    const p = rendu.versEcran(pts);
    ctx.setLineDash([]); ctx.lineWidth = 2; ctx.strokeStyle = '#e8197d';
    ctx.beginPath(); rendu.chemin(ctx, p, p.length / 2, pts.length > 2); ctx.stroke();
  }
}

// ── Zone de travail (pour les téléchargements et traitements) ────────────
export class OutilZone {
  constructor(app) { this.app = app; this.nom = 'zone'; this.curseur = 'crosshair'; this.debut = null; this.fin = null; }
  bas(e) { this.debut = [e.x, e.y]; this.fin = [e.x, e.y]; }
  deplacer(e) { if (this.debut) { this.fin = [e.x, e.y]; this.app.demanderRendu(); } }
  haut() {
    if (!this.debut) return;
    const [x0, y0] = this.debut, [x1, y1] = this.fin; this.debut = null;
    if (Math.abs(x1 - x0) * this.app.vue.k < 5) return;
    this.app.definirZone([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]);
    this.app.choisirOutil('selection');
  }
  surcouche(ctx) {
    if (!this.debut) return;
    const [ax, ay] = this.app.vue.versEcran(...this.debut), [bx, by] = this.app.vue.versEcran(...this.fin);
    ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.strokeStyle = '#7b2cbf';
    ctx.strokeRect(ax, ay, bx - ax, by - ay);
  }
}

// ── Main : déplacer la vue avec le bouton gauche ─────────────────────────
export class OutilMain {
  constructor(app) { this.app = app; this.nom = 'main'; this.curseur = 'grab'; }
  bas(e) { this.p = [e.sx, e.sy]; this.app.curseur('grabbing'); }
  deplacer(e) {
    if (!this.p) return;
    const v = this.app.vue; v.cx -= (e.sx - this.p[0]) / v.k; v.cy += (e.sy - this.p[1]) / v.k; this.p = [e.sx, e.sy];
    this.app.demanderRendu(true);
  }
  haut() { this.p = null; this.app.curseur('grab'); this.app.demanderRendu(); }
}

// ── Opérations sur la sélection ──────────────────────────────────────────
export function boiteSelection(app) {
  const objs = [...app.rendu.selection].map(id => app.carte.get(id)).filter(Boolean);
  if (!objs.length) return null;
  return boite(objs.flatMap(o => o.pts));
}
