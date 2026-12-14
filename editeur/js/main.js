// Éditeur de cartes de course d'orientation : interface et assemblage.

import { SYMBOLES, SYMBOLE, CATEGORIES } from './symboles.js?v=1';
import { Carte } from './document.js?v=1';
import { Vue, Rendu } from './rendu.js?v=1';
import { OutilSelection, OutilDessin, OutilRectangle, OutilZone, OutilMain, boiteSelection, translater } from './outils.js?v=1';
import { CATALOGUE_WMS, FondWMS, FondImage, canvasDepuisRGBA } from './fonds.js?v=1';
import { projection, SYSTEMES, lisser, simplifier, longueur, aireSignee, boitesSeCroisent, boite } from './geo.js?v=1';
import { telechargerGrille, importerBDTOPO, THEMES_BDTOPO, chercherLieu, objetsDepuisGeometrie } from './ign.js?v=1';
import { importerOSM } from './osm.js?v=1';
import { lireTIFF, lireASC } from './tiff.js?v=1';
import { valeurEn } from './raster.js?v=1';
import * as stockage from './stockage.js?v=1';
import { versGeoJSON, rendreImage, worldFile, imprimer } from './exports.js?v=1';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const fmt = (v, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TYPES = Object.fromEntries(SYMBOLES.map(s => [s.code, s.type]));

const carte = new Carte();
const vue = new Vue();
const canvas = $('#carte');
const rendu = new Rendu(canvas, carte, vue);

const app = {
  carte, vue, rendu,
  symbole: '505',
  options: { aimant: true },
  grilles: {},
  outil: null,
  outils: {},
  statut,
  curseur: c => { canvas.style.cursor = c; },
  demanderTexte: (q, v) => window.prompt(q, v),
};
window.editeur = app; // pour les tests et la console

app.outils = {
  selection: new OutilSelection(app), dessin: new OutilDessin(app), rectangle: new OutilRectangle(app),
  zone: new OutilZone(app), main: new OutilMain(app),
};

// ── Rendu ────────────────────────────────────────────────────────────────
let rafDemande = false, interactif = false, finInteraction = 0;
const instantane = { canvas: document.createElement('canvas'), vue: null };

app.demanderRendu = (interaction = false) => {
  if (interaction) {
    interactif = true; clearTimeout(finInteraction);
    finInteraction = setTimeout(() => { interactif = false; app.demanderRendu(); }, 160);
  }
  if (rafDemande) return;
  rafDemande = true;
  requestAnimationFrame(() => { rafDemande = false; dessiner(); });
};

function dessiner() {
  if (interactif && instantane.vue && rendu.statistiques.ms > 30) { dessinerInstantane(); majZoom(); return; }
  rendu.surcouches = [surcoucheZone, (ctx, r) => app.outil?.surcouche?.(ctx, r)];
  rendu.dessiner();
  const c = instantane.canvas;
  if (c.width !== canvas.width || c.height !== canvas.height) { c.width = canvas.width; c.height = canvas.height; }
  const cc = c.getContext('2d'); cc.setTransform(1, 0, 0, 1, 0, 0); cc.drawImage(canvas, 0, 0);
  instantane.vue = vue.copie();
  majZoom();
}

function dessinerInstantane() {
  const ctx = canvas.getContext('2d'), s = instantane.vue, d = rendu.dpr;
  const [ax, ay] = vue.versEcran(...s.versMonde(0, 0)), f = vue.k / s.k;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(instantane.canvas, ax * d, ay * d, s.w * f * d, s.h * f * d);
}

function surcoucheZone(ctx) {
  const z = carte.meta.zone; if (!z) return;
  const [ax, ay] = vue.versEcran(z[0], z[3]), [bx, by] = vue.versEcran(z[2], z[1]);
  ctx.setLineDash([8, 5]); ctx.lineWidth = 2; ctx.strokeStyle = '#7b2cbf';
  ctx.strokeRect(ax, ay, bx - ax, by - ay);
}

new ResizeObserver(() => {
  const r = $('#zone-carte').getBoundingClientRect();
  rendu.redimensionner(Math.max(50, r.width), Math.max(50, r.height));
  app.demanderRendu();
}).observe($('#zone-carte'));

carte.addEventListener('change', e => {
  if (e.detail.type !== 'meta') {
    for (const id of [...rendu.selection]) if (!carte.get(id)) rendu.selection.delete(id);
  }
  app.demanderRendu();
  planifierPanneauObjet();
  planifierSauvegarde();
  majCompteurs();
});

// ── Outils ───────────────────────────────────────────────────────────────
const AIDES = {
  selection: 'Clic : sélectionner · Maj+clic : ajouter · Glisser : déplacer ou sélectionner par cadre · Poignées : déplacer un sommet · Double-clic sur le trait : ajouter un sommet · Alt+clic sur un sommet : le supprimer',
  ligne: 'Clic : sommet · Glisser : main levée · Double-clic ou Entrée : terminer · Clic sur le 1er sommet : fermer · Retour arrière : enlever le dernier sommet · Maj : sans aimant',
  point: 'Clic : placer · Glisser avant de relâcher : orienter',
  texte: 'Clic : placer un texte',
  rectangle: 'Deux clics : premier côté · Troisième clic : largeur (bâtiments…)',
  main: 'Glisser pour déplacer la vue',
  zone: 'Glisser pour tracer la zone de travail (téléchargements, traitements, imports)',
};

app.choisirOutil = nom => {
  if (app.outil?.nom === nom) return;
  app.outil?.desactiver?.();
  app.outil = app.outils[nom];
  $$('[data-outil]').forEach(b => b.classList.toggle('actif', b.dataset.outil === nom));
  canvas.style.cursor = app.outil.curseur;
  majAide();
  app.demanderRendu();
};

function majAide() {
  const n = app.outil?.nom;
  const t = n === 'dessin' ? (SYMBOLE[app.symbole]?.type === 'surface' ? 'ligne' : SYMBOLE[app.symbole]?.type) : n;
  $('#aide-outil').textContent = AIDES[t] || '';
}

app.selectionChangee = () => { app.demanderRendu(); planifierPanneauObjet(); };

app.definirZone = z => {
  carte.definirMeta({ zone: z.map(v => Math.round(v)) });
  majZone();
};

function zoneCourante() { return carte.meta.zone || vue.boite().map(v => Math.round(v)); }

function majZone() {
  const z = carte.meta.zone;
  $('#info-zone').textContent = z ? `Zone : ${fmt((z[2] - z[0]) / 1000, 2)} × ${fmt((z[3] - z[1]) / 1000, 2)} km` : 'Aucune zone : la vue actuelle sera utilisée.';
  app.demanderRendu();
}

// ── Pointeur, molette, clavier ───────────────────────────────────────────
const pointeurs = new Map();
let deplacementVue = null, pincement = null, espace = false;

function evenement(ev) {
  const r = canvas.getBoundingClientRect();
  const sx = ev.clientX - r.left, sy = ev.clientY - r.top;
  const [x, y] = vue.versMonde(sx, sy);
  return { sx, sy, x, y, ev };
}

canvas.addEventListener('pointerdown', ev => {
  canvas.focus({ preventScroll: true });
  canvas.setPointerCapture(ev.pointerId);
  const e = evenement(ev);
  pointeurs.set(ev.pointerId, [e.sx, e.sy]);
  if (pointeurs.size === 2) {
    // deux doigts : zoom et déplacement
    const [a, b] = [...pointeurs.values()];
    pincement = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    deplacementVue = null;
    app.outil?.annuler?.();
    return;
  }
  if (ev.button === 1 || ev.button === 2 || espace) { deplacementVue = [e.sx, e.sy]; app.curseur('grabbing'); ev.preventDefault(); return; }
  if (ev.button === 0) app.outil?.bas?.(e);
});

canvas.addEventListener('pointermove', ev => {
  const e = evenement(ev);
  majCoordonnees(e);
  if (pointeurs.has(ev.pointerId)) pointeurs.set(ev.pointerId, [e.sx, e.sy]);
  if (pincement && pointeurs.size === 2) {
    const [a, b] = [...pointeurs.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    vue.cx -= (c[0] - pincement.c[0]) / vue.k; vue.cy += (c[1] - pincement.c[1]) / vue.k;
    vue.zoomer(d / pincement.d, c[0], c[1]);
    pincement = { d, c };
    app.demanderRendu(true);
    return;
  }
  if (deplacementVue) {
    vue.cx -= (e.sx - deplacementVue[0]) / vue.k; vue.cy += (e.sy - deplacementVue[1]) / vue.k;
    deplacementVue = [e.sx, e.sy];
    app.demanderRendu(true);
    return;
  }
  app.outil?.deplacer?.(e);
});

const finPointeur = ev => {
  pointeurs.delete(ev.pointerId);
  if (pincement) { if (pointeurs.size < 2) pincement = null; return; }
  if (deplacementVue) { deplacementVue = null; app.curseur(app.outil.curseur); app.demanderRendu(); planifierSauvegarde(); return; }
  if (ev.type === 'pointerup' && ev.button === 0) app.outil?.haut?.(evenement(ev));
};
canvas.addEventListener('pointerup', finPointeur);
canvas.addEventListener('pointercancel', finPointeur);
canvas.addEventListener('dblclick', ev => app.outil?.double?.(evenement(ev)));
canvas.addEventListener('contextmenu', ev => ev.preventDefault());
canvas.addEventListener('wheel', ev => {
  ev.preventDefault();
  const e = evenement(ev);
  const d = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
  vue.zoomer(Math.exp(-d * (ev.ctrlKey ? 0.01 : 0.0018)), e.sx, e.sy);
  app.demanderRendu(true);
  planifierSauvegarde();
}, { passive: false });

const dansChamp = () => /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;

document.addEventListener('keydown', ev => {
  if (ev.key === ' ' && !dansChamp()) { espace = true; if (!deplacementVue) app.curseur('grab'); ev.preventDefault(); return; }
  if (dansChamp() || document.querySelector('dialog[open]')) return;
  const ctrl = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase();
  if (app.outil?.touche?.(ev)) { ev.preventDefault(); return; }
  if (ctrl && k === 'z' && !ev.shiftKey) { action('annuler'); ev.preventDefault(); }
  else if (ctrl && (k === 'y' || (k === 'z' && ev.shiftKey))) { action('retablir'); ev.preventDefault(); }
  else if (ctrl && k === 's') { action('enregistrer'); ev.preventDefault(); }
  else if (ctrl && k === 'o') { action('ouvrir'); ev.preventDefault(); }
  else if (ctrl && k === 'd') { operation('dupliquer'); ev.preventDefault(); }
  else if (ctrl && k === 'a') { carte.liste.forEach(o => { if (!rendu.masquees.has(o.sym)) rendu.selection.add(o.id); }); app.selectionChangee(); ev.preventDefault(); }
  else if (ctrl) return;
  else if (k === 'delete' || k === 'backspace') { operation('supprimer'); ev.preventDefault(); }
  else if (k === 'escape') { rendu.selection.clear(); app.selectionChangee(); }
  else if (k === 'v') app.choisirOutil('selection');
  else if (k === 'd') app.choisirOutil('dessin');
  else if (k === 'r') app.choisirOutil('rectangle');
  else if (k === 'h') app.choisirOutil('main');
  else if (k === 'f') action('cadrer');
  else if (k === '+' || k === '=') { vue.zoomer(1.5); app.demanderRendu(); }
  else if (k === '-') { vue.zoomer(1 / 1.5); app.demanderRendu(); }
  else if (k.startsWith('arrow')) {
    const p = 80 / vue.k;
    if (k === 'arrowleft') vue.cx -= p; else if (k === 'arrowright') vue.cx += p; else if (k === 'arrowup') vue.cy += p; else vue.cy -= p;
    app.demanderRendu(); ev.preventDefault();
  }
});
document.addEventListener('keyup', ev => { if (ev.key === ' ') { espace = false; if (!deplacementVue) app.curseur(app.outil?.curseur || 'default'); } });

// ── Barre d'état ─────────────────────────────────────────────────────────
function statut(msg) { $('#s-message').textContent = msg || ''; }

function majCoordonnees(e) {
  let t = `X ${fmt(e.x)} · Y ${fmt(e.y)}`;
  try { const [lon, lat] = projection(carte.meta.crs).versGeo(e.x, e.y); t += ` · ${lat.toFixed(5)}° N, ${lon.toFixed(5)}° E`; } catch { /* hors projection */ }
  $('#s-coord').textContent = t;
  const z = app.grilles.mnt ? valeurEn(app.grilles.mnt, e.x, e.y) : NaN;
  $('#s-alt').textContent = z === z ? `Altitude ${fmt(z, 1)} m` : '';
}

function majZoom() {
  const ecran = 96000 / 25.4 / vue.k; // échelle à l'écran
  $('#s-zoom').textContent = `Écran ≈ 1:${fmt(Math.round(ecran / 10) * 10)}`;
}

function majCompteurs() { $('#s-objets').textContent = `${fmt(carte.liste.length)} objet${carte.liste.length > 1 ? 's' : ''}`; }

// Tâches longues : barre de progression et arrêt
let tacheEnCours = null;
function progres(p, message) {
  $('#s-progres').hidden = false;
  $('#s-progres progress').value = Math.max(0, Math.min(1, p || 0));
  if (message) statut(message);
}
async function tache(nom, f) {
  if (tacheEnCours) { statut('Un traitement est déjà en cours…'); return null; }
  const ctrl = new AbortController();
  tacheEnCours = ctrl;
  progres(0, nom + '…');
  try { return await f(progres, ctrl.signal); }
  catch (e) {
    if (e.name === 'AbortError' || ctrl.signal.aborted) statut('Traitement arrêté.');
    else { statut('Erreur : ' + e.message); console.error(e); }
    return null;
  } finally { tacheEnCours = null; $('#s-progres').hidden = true; }
}

// ── Worker de traitement ─────────────────────────────────────────────────
let worker, idTravail = 1;
const signauxSuivis = new WeakSet();
const attente = new Map();
function demarrerWorker() {
  worker = new Worker(new URL('./worker.js?v=1', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    const a = attente.get(data.id); if (!a) return;
    if ('progres' in data) { a.progres?.(data.progres, data.message); return; }
    attente.delete(data.id);
    if (data.erreur) a.ko(new Error(data.erreur)); else a.ok(data.resultat);
  };
  worker.onerror = e => { for (const a of attente.values()) a.ko(new Error(e.message || 'Erreur du worker')); attente.clear(); };
}
demarrerWorker();

function travail(op, args = {}, transfert = [], prog, signal) {
  return new Promise((ok, ko) => {
    const id = idTravail++;
    attente.set(id, { ok, ko, progres: prog });
    if (signal && !signauxSuivis.has(signal)) signauxSuivis.add(signal), signal.addEventListener('abort', () => {
      // arrêt : on relance le worker et on lui redonne les grilles
      worker.terminate(); for (const a of attente.values()) a.ko(Object.assign(new Error('Arrêté'), { name: 'AbortError' }));
      attente.clear(); demarrerWorker();
      for (const [nom, r] of Object.entries(app.grilles)) envoyerGrille(nom, r);
    }, { once: true });
    worker.postMessage({ id, op, args }, transfert);
  });
}

function envoyerGrille(nom, r) {
  const data = r.data.slice();
  return travail('charger', { nom, raster: { x0: r.x0, y0: r.y0, res: r.res, w: r.w, h: r.h, data } }, [data.buffer]);
}

async function definirGrille(nom, r) {
  app.grilles[nom] = r;
  await envoyerGrille(nom, r);
  stockage.ecrire('grilles', nom, r).catch(() => statut('Grille trop volumineuse pour la sauvegarde locale.'));
  majEtatDonnees();
}

const NOMS_GRILLES = { mnt: 'MNT', mnh: 'Hauteur de végétation', couvert: 'Couvert (LAZ)', sousbois: 'Sous-bois (LAZ)', batiments: 'Bâtiments (LAZ)', eau: 'Eau (LAZ)' };
function majEtatDonnees() {
  const l = Object.entries(app.grilles).filter(([n]) => NOMS_GRILLES[n])
    .map(([n, r]) => `${NOMS_GRILLES[n]} : ${fmt(r.w * r.res / 1000, 2)} × ${fmt(r.h * r.res / 1000, 2)} km à ${fmt(r.res, 1)} m`);
  $('#etat-donnees').innerHTML = l.length ? 'Données chargées :<br>' + l.map(esc).join('<br>') : 'Aucune donnée LiDAR chargée.';
  const methode = app.grilles.couvert && !app.grilles.mnh?.ign ? 'laz' : 'mnh';
  if ($('#v-methode').value !== methode) { $('#v-methode').value = methode; majClassesVeg(); }
}

const boiteGrille = r => [r.x0, r.y0 - r.h * r.res, r.x0 + r.w * r.res, r.y0];

/** Fond issu d'un traitement (remplace le précédent de même source). */
async function fondTraitement(source, nom, res, { lisse = true, opacite = 1 } = {}) {
  const ancien = rendu.fonds.find(f => f.source === source);
  if (ancien) { opacite = ancien.opacite; supprimerFond(ancien); }
  const f = new FondImage({ nom, boite: boiteGrille(res), image: canvasDepuisRGBA(res.rgba, res.w, res.h), lisse, source, opacite });
  ajouterFond(f, true);
  stockage.ecrire('grilles', 'fond:' + f.id, { rgba: res.rgba, w: res.w, h: res.h }).catch(() => {});
  return f;
}

// ── Fonds ────────────────────────────────────────────────────────────────
function ajouterFond(f, enHaut = false) {
  f.surChange = () => { app.demanderRendu(); majFonds(); };
  if (enHaut) rendu.fonds.push(f); else rendu.fonds.unshift(f);
  majFonds(); app.demanderRendu(); planifierSauvegarde();
}
function supprimerFond(f) {
  rendu.fonds = rendu.fonds.filter(x => x !== f);
  stockage.effacer('grilles', 'fond:' + f.id).catch(() => {});
  majFonds(); app.demanderRendu(); planifierSauvegarde();
}

function majFonds() {
  const l = $('#liste-fonds');
  l.innerHTML = '';
  if (!rendu.fonds.length) { l.innerHTML = '<p class="aide">Aucun fond.</p>'; return; }
  // affichage du haut (dessus) vers le bas
  [...rendu.fonds].reverse().forEach(f => {
    const d = document.createElement('div');
    d.className = 'fond';
    d.innerHTML = `<div class="tete"><input type="checkbox" ${f.visible ? 'checked' : ''} aria-label="Afficher"><span class="nom" title="${esc(f.nom)}">${esc(f.nom)}</span>
      <button data-f="monter" title="Monter" aria-label="Monter">↑</button><button data-f="descendre" title="Descendre" aria-label="Descendre">↓</button><button data-f="suppr" class="danger" title="Retirer" aria-label="Retirer">✕</button></div>
      <input type="range" min="0" max="1" step="0.05" value="${f.opacite}" aria-label="Opacité de ${esc(f.nom)}">
      <label class="case"><input type="checkbox" data-f="dessus" ${f.dessus ? 'checked' : ''}> Au-dessus de la carte</label>
      ${f.erreur ? `<div class="erreur">${esc(f.erreur)}</div>` : ''}`;
    d.querySelector('.tete input').onchange = e => { f.visible = e.target.checked; app.demanderRendu(); planifierSauvegarde(); };
    d.querySelector('input[type=range]').oninput = e => { f.opacite = +e.target.value; app.demanderRendu(); planifierSauvegarde(); };
    d.querySelector('[data-f=dessus]').onchange = e => { f.dessus = e.target.checked; app.demanderRendu(); planifierSauvegarde(); };
    d.querySelector('[data-f=suppr]').onclick = () => supprimerFond(f);
    d.querySelector('[data-f=monter]').onclick = () => deplacerFond(f, 1);
    d.querySelector('[data-f=descendre]').onclick = () => deplacerFond(f, -1);
    l.appendChild(d);
  });
}
function deplacerFond(f, sens) {
  const i = rendu.fonds.indexOf(f), j = i + sens;
  if (j < 0 || j >= rendu.fonds.length) return;
  [rendu.fonds[i], rendu.fonds[j]] = [rendu.fonds[j], rendu.fonds[i]];
  majFonds(); app.demanderRendu(); planifierSauvegarde();
}

// ── Palette des symboles ─────────────────────────────────────────────────
function apercuSymbole(c, sym) {
  const W = 44, H = 26, dpr = 2;
  c.width = W * dpr; c.height = H * dpr;
  const mini = new Carte(); mini.meta.echelle = 15000; mini.meta.facteur = 1;
  const v = new Vue(); v.w = W; v.h = H; v.cx = 0; v.cy = 0;
  let mmPx = 6;
  const r = new Rendu(c, mini, v);
  r.dpr = dpr;
  let o;
  if (sym.type === 'point') {
    let rr = 0.5; for (const e of sym.el) rr = Math.max(rr, (e.r || 0) + (e.l || 0) / 2, ...(e.pts || []).map(p => Math.hypot(...p)), Math.hypot(e.x || 0, e.y || 0) + (e.r || 0));
    mmPx = Math.min(14, 10 / rr);
    o = { sym: sym.code, type: 'point', pts: [[0, 0]] };
  } else if (sym.type === 'ligne') {
    mmPx = 7;
    const L = 19 / mmPx * 15;
    o = { sym: sym.code, type: 'ligne', pts: [[-L, -2], [L, 2]] };
  } else if (sym.type === 'surface') {
    mmPx = 9;
    const L = 22 / mmPx * 15, h = 13 / mmPx * 15;
    o = { sym: sym.code, type: 'surface', pts: [[-L, -h], [L, -h], [L, h], [-L, h]] };
  } else {
    mmPx = 6;
    o = { sym: sym.code, type: 'texte', pts: [[0, 0]], texte: 'Abc' };
  }
  v.k = mmPx / 15;
  mini.modifier('', { ajouter: [o] });
  const ctx = c.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  r.dessinerObjets(ctx, v, dpr);
}

function construirePalette() {
  const l = $('#liste-symboles');
  l.innerHTML = '';
  for (const cat of CATEGORIES) {
    const syms = SYMBOLES.filter(s => s.code[0] === cat.id);
    if (!syms.length) continue;
    const h = document.createElement('div'); h.className = 'categorie'; h.textContent = cat.nom; h.dataset.cat = cat.id;
    l.appendChild(h);
    for (const s of syms) {
      const b = document.createElement('div');
      b.className = 'symbole'; b.dataset.code = s.code; b.tabIndex = 0; b.setAttribute('role', 'button');
      b.title = `${s.code} ${s.nom}`;
      const c = document.createElement('canvas');
      apercuSymbole(c, s);
      b.append(c);
      b.insertAdjacentHTML('beforeend', `<span class="code">${esc(s.code)}</span><span class="nom">${esc(s.nom)}</span><button class="oeil" title="Masquer / afficher ce symbole sur la carte" aria-label="Masquer ${esc(s.nom)}">◉</button>`);
      b.onclick = e => {
        if (e.target.classList.contains('oeil')) { basculerMasque(s.code); return; }
        choisirSymbole(s.code);
      };
      b.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choisirSymbole(s.code); } };
      l.appendChild(b);
    }
  }
}

function basculerMasque(code) {
  rendu.masquees.has(code) ? rendu.masquees.delete(code) : rendu.masquees.add(code);
  $$(`.symbole[data-code="${CSS.escape(code)}"]`).forEach(b => b.classList.toggle('masque', rendu.masquees.has(code)));
  app.demanderRendu(); planifierSauvegarde();
}

function choisirSymbole(code, changerOutil = true) {
  app.symbole = code;
  $$('.symbole').forEach(b => b.classList.toggle('actif', b.dataset.code === code));
  const s = SYMBOLE[code];
  $('#symbole-courant').textContent = s ? `${s.code} — ${s.nom}` : '';
  app.outils.dessin.annuler();
  if (changerOutil) app.choisirOutil('dessin');
  majAide();
  planifierPanneauObjet();
}

$('#filtre-symboles').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase();
  $$('.symbole').forEach(b => { b.hidden = q && !b.title.toLowerCase().includes(q); });
  $$('.categorie').forEach(h => { h.hidden = !$$(`.symbole[data-code^="${h.dataset.cat}"]`).some(b => !b.hidden); });
});

// ── Panneau Objet ────────────────────────────────────────────────────────
let minuteriePanneau = 0;
function planifierPanneauObjet() { clearTimeout(minuteriePanneau); minuteriePanneau = setTimeout(majPanneauObjet, 60); }

function majPanneauObjet() {
  const p = $('#p-objet');
  const objs = [...rendu.selection].map(id => carte.get(id)).filter(Boolean);
  if (!objs.length) {
    p.innerHTML = `<h3>Aucun objet sélectionné</h3>
      <p class="aide">Choisissez un symbole à gauche puis dessinez, ou sélectionnez un objet pour le modifier.</p>
      <h3>Raccourcis</h3>
      <div class="raccourcis">
        <div><kbd>V</kbd> sélection · <kbd>D</kbd> dessin · <kbd>R</kbd> rectangle · <kbd>H</kbd> main</div>
        <div><kbd>Espace</kbd> + glisser ou bouton du milieu : déplacer la vue · molette : zoom</div>
        <div><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> annuler / rétablir</div>
        <div><kbd>Suppr</kbd> supprimer · <kbd>Ctrl</kbd>+<kbd>D</kbd> dupliquer · <kbd>F</kbd> tout voir</div>
        <div><kbd>Entrée</kbd> terminer un tracé · <kbd>Échap</kbd> annuler</div>
      </div>`;
    return;
  }
  const syms = [...new Set(objs.map(o => o.sym))];
  const o = objs[0];
  let infos = `<dt>Objets</dt><dd>${objs.length}</dd><dt>Symbole</dt><dd>${syms.length === 1 ? esc(`${o.sym} — ${SYMBOLE[o.sym]?.nom}`) : syms.length + ' différents'}</dd>`;
  if (objs.length === 1) {
    if (o.type === 'ligne') infos += `<dt>Longueur</dt><dd>${fmt(longueur(o.pts, o.ferme), 1)} m</dd><dt>Sommets</dt><dd>${o.pts.length}</dd>`;
    if (o.type === 'surface') infos += `<dt>Surface</dt><dd>${fmt(Math.abs(aireSignee(o.pts)) - (o.trous || []).reduce((s, t) => s + Math.abs(aireSignee(t)), 0))} m²</dd><dt>Sommets</dt><dd>${o.pts.length}</dd>`;
    if (o.auto) infos += `<dt>Origine</dt><dd>${esc(NOMS_AUTO[o.auto] || o.auto)}</dd>`;
  }
  const lignes = objs.some(x => x.type === 'ligne' || x.type === 'surface');
  p.innerHTML = `<h3>Sélection</h3><div class="proprietes"><dl>${infos}</dl></div>
    ${objs.length === 1 && (o.type === 'point' || o.type === 'texte') ? `<label class="curseur">Orientation (°) <input type="number" id="o-rot" step="5" value="${Math.round((o.rot || 0) * 180 / Math.PI)}"></label>` : ''}
    ${objs.length === 1 && o.type === 'texte' ? `<label class="curseur">Texte <input type="text" id="o-texte" value="${esc(o.texte || '')}"></label>` : ''}
    <div class="actions">
      <button data-op="symbole" title="Donner le symbole choisi à gauche (${esc(app.symbole)})">Appliquer ${esc(app.symbole)}</button>
      ${lignes ? '<button data-op="inverser" title="Change le côté des dents (falaises, talus…)">Inverser le sens</button><button data-op="lisser">Lisser</button><button data-op="simplifier">Simplifier</button>' : ''}
      ${objs.length === 1 && o.type === 'ligne' ? `<button data-op="fermer">${o.ferme ? 'Ouvrir' : 'Fermer'} la ligne</button>` : ''}
      <button data-op="meme">Même symbole</button>
      <button data-op="dupliquer">Dupliquer</button>
      <button data-op="supprimer" class="danger">Supprimer</button>
    </div>`;
  p.querySelectorAll('[data-op]').forEach(b => b.onclick = () => operation(b.dataset.op));
  const rot = $('#o-rot'); if (rot) rot.onchange = () => carte.modifier('Orientation', { remplacer: [{ ...o, rot: (+rot.value || 0) * Math.PI / 180 }] });
  const tx = $('#o-texte'); if (tx) tx.onchange = () => carte.modifier('Texte', { remplacer: [{ ...o, texte: tx.value }] });
}

function operation(op) {
  const objs = [...rendu.selection].map(id => carte.get(id)).filter(Boolean);
  if (!objs.length) return;
  const tol = carte.meta.echelle / 10000 * 0.8;
  switch (op) {
    case 'supprimer': carte.modifier('Suppression', { supprimer: objs.map(o => o.id) }); rendu.selection.clear(); break;
    case 'dupliquer': {
      const d = 2 * carte.mParMm;
      const n = carte.modifier('Duplication', { ajouter: objs.map(o => { const { id, ...r } = translater(o, d, -d); return r; }) });
      rendu.selection.clear(); n.forEach(o => rendu.selection.add(o.id));
      break;
    }
    case 'symbole': {
      const s = SYMBOLE[app.symbole];
      const r = objs.filter(o => (o.type === 'point') === (s.type === 'point') && (o.type === 'texte') === (s.type === 'texte') && !(s.type === 'surface' && o.pts.length < 3))
        .map(o => ({ ...o, sym: s.code, type: s.type, ferme: o.type === 'surface' ? true : o.ferme, trous: s.type === 'surface' ? o.trous : undefined }));
      if (r.length < objs.length) statut('Certains objets n\'ont pas pu changer de symbole (point ↔ ligne impossible).');
      carte.modifier('Changement de symbole', { remplacer: r });
      break;
    }
    case 'inverser': carte.modifier('Inversion du sens', { remplacer: objs.filter(o => o.pts.length > 1).map(o => ({ ...o, pts: [...o.pts].reverse() })) }); break;
    case 'lisser': carte.modifier('Lissage', { remplacer: objs.filter(o => o.pts.length > 2).map(o => ({ ...o, pts: simplifier(lisser(o.pts, 2, o.type === 'surface' || o.ferme), tol / 4, o.type === 'surface' || o.ferme) })) }); break;
    case 'simplifier': carte.modifier('Simplification', { remplacer: objs.filter(o => o.pts.length > 2).map(o => ({ ...o, pts: simplifier(o.pts, tol, o.type === 'surface' || o.ferme), trous: o.trous?.map(t => simplifier(t, tol, true)) })) }); break;
    case 'fermer': carte.modifier(objs[0].ferme ? 'Ouverture' : 'Fermeture', { remplacer: [{ ...objs[0], ferme: !objs[0].ferme }] }); break;
    case 'meme': {
      const syms = new Set(objs.map(o => o.sym));
      carte.liste.forEach(o => { if (syms.has(o.sym)) rendu.selection.add(o.id); });
      app.selectionChangee();
      break;
    }
  }
}

// ── Objets générés (courbes, imports…) ──────────────────────────────────
const NOMS_AUTO = { courbes: 'Courbes LiDAR', falaises: 'Falaises LiDAR', vegetation: 'Végétation LiDAR', 'batiments-lidar': 'Bâtiments LiDAR', 'eau-lidar': 'Eau LiDAR', bdtopo: 'BD TOPO', osm: 'OpenStreetMap', geojson: 'GeoJSON' };
function majObjetsAuto() {
  const n = {};
  for (const o of carte.liste) if (o.auto) n[o.auto] = (n[o.auto] || 0) + 1;
  const l = $('#liste-auto');
  const e = Object.entries(n);
  l.innerHTML = e.length ? '' : '<p class="aide">Aucun. Les objets modifiés à la main ne sont plus comptés ici.</p>';
  for (const [k, v] of e) {
    const d = document.createElement('div'); d.className = 'auto';
    const nom = esc(NOMS_AUTO[k] || k);
    d.innerHTML = `<span class="nom">${nom} <small>(${fmt(v)})</small></span><button data-a="sel" title="Sélectionner les objets : ${nom}">Sélect.</button><button data-a="suppr" class="danger" title="Supprimer les objets : ${nom}">Suppr.</button>`;
    d.querySelector('[data-a=sel]').onclick = () => { rendu.selection.clear(); carte.liste.forEach(o => { if (o.auto === k) rendu.selection.add(o.id); }); app.selectionChangee(); };
    d.querySelector('[data-a=suppr]').onclick = () => { const nb = carte.supprimerSi(`Suppression : ${NOMS_AUTO[k] || k}`, o => o.auto === k); statut(`${fmt(nb)} objets supprimés (Ctrl+Z pour annuler).`); };
    l.appendChild(d);
  }
}
carte.addEventListener('change', () => { clearTimeout(majObjetsAuto.t); majObjetsAuto.t = setTimeout(majObjetsAuto, 200); });

/** Remplace les objets générés d'un type (dans la zone si donnée) par de nouveaux, en une seule étape d'annulation. */
function remplacerAuto(label, auto, objets, zone = null) {
  const anciens = carte.liste.filter(o => o.auto === auto && (!zone || boitesSeCroisent(boite(o.pts), zone))).map(o => o.id);
  const n = carte.modifier(label, { supprimer: anciens, ajouter: objets.map(o => ({ ...o, auto })) });
  statut(`${label} : ${fmt(n.length)} objets créés${anciens.length ? `, ${fmt(anciens.length)} anciens remplacés` : ''}. Ctrl+Z pour annuler.`);
  return n;
}

// ── LiDAR et traitements ─────────────────────────────────────────────────
async function telechargerLidar() {
  if (carte.meta.crs !== 'EPSG:2154') { statut('Le LiDAR HD IGN est disponible en Lambert-93 : changez le système dans les réglages.'); return; }
  const zone = zoneCourante();
  const res = +$('#res-ign').value;
  const quoi = ['mnt', 'mnh'].filter(k => $('#ign-' + k).checked);
  if (!quoi.length) return;
  const km2 = (zone[2] - zone[0]) * (zone[3] - zone[1]) / 1e6;
  if (km2 > 50) { statut(`Zone trop grande (${fmt(km2, 1)} km²) : tracez une zone de travail plus petite (onglet LiDAR).`); return; }
  await tache('LiDAR HD', async (prog, signal) => {
    for (let i = 0; i < quoi.length; i++) {
      const r = await telechargerGrille(quoi[i], zone, res, (p, m) => prog((i + p) / quoi.length, m), signal);
      if (quoi[i] === 'mnh') r.ign = true;
      await definirGrille(quoi[i], r);
      if (r.couverture < 0.98) statut(`Attention : ${fmt((1 - r.couverture) * 100)} % de la zone sans données.`);
    }
    if (quoi.includes('mnt')) await calculerOmbrage(prog, signal);
    if (!carte.meta.zone) app.definirZone(zone);
    statut('LiDAR HD chargé. Générez maintenant les courbes, les falaises ou la végétation.');
  });
}

async function calculerOmbrage(prog = () => {}, signal) {
  prog(0.9, 'Ombrage…');
  const r = await travail('ombrage', { exag: 1.5 }, [], prog, signal);
  await fondTraitement('lidar:ombrage', 'Ombrage du MNT', r, { opacite: 0.6 });
}

async function lireLAZ(liste) {
  const fichiers = [...liste];
  if (!fichiers.length) return;
  const taille = fichiers.reduce((s, f) => s + f.size, 0);
  if (taille > 1.5e9) { statut('Fichiers trop volumineux pour le navigateur (> 1,5 Go) : traitez-les par petits groupes.'); return; }
  await tache('Nuage de points', async (prog, signal) => {
    prog(0, 'Lecture des fichiers…');
    const buffers = await Promise.all(fichiers.map(async f => ({ nom: f.name, buffer: await f.arrayBuffer() })));
    const r = await travail('laz', { fichiers: buffers, resMnt: +$('#res-laz-mnt').value, resVeg: +$('#res-laz-veg').value, zone: carte.meta.zone }, buffers.map(b => b.buffer), prog, signal);
    for (const n of ['mnt', 'mnh', 'couvert', 'sousbois', 'batiments', 'eau']) {
      app.grilles[n] = r[n];
      stockage.ecrire('grilles', n, r[n]).catch(() => {});
    }
    majEtatDonnees();
    $('#v-methode').value = 'laz'; majClassesVeg();
    await calculerOmbrage(prog, signal);
    if (!carte.meta.zone) app.definirZone(boiteGrille(r.mnt));
    const b = boiteGrille(r.mnt);
    if (!boitesSeCroisent(b, vue.boite())) { vue.cadrer(b); app.demanderRendu(); }
    statut(`${fmt(r.points)} points traités${r.aSol ? '' : ' (pas de classe sol : MNT approché par les points les plus bas)'}.`);
  });
}

async function lireMNT(f) {
  await tache('MNT', async () => {
    let r;
    if (/\.asc$/i.test(f.name)) r = lireASC(await f.text());
    else {
      const t = await lireTIFF(await f.arrayBuffer());
      if (!t.geo) throw new Error('GeoTIFF sans géoréférencement.');
      const d = Float32Array.from(t.donnees[0], v => (t.nodata !== null && v === t.nodata) || v <= -9999 ? NaN : v);
      r = { x0: t.geo.x0, y0: t.geo.y0, res: t.geo.resX, w: t.w, h: t.h, data: d };
    }
    await definirGrille('mnt', r);
    await calculerOmbrage();
    const b = boiteGrille(r);
    if (!carte.meta.zone) app.definirZone(b);
    if (!boitesSeCroisent(b, vue.boite())) { vue.cadrer(b); app.demanderRendu(); }
    statut(`MNT chargé : ${r.w} × ${r.h} cellules de ${fmt(r.res, 2)} m.`);
  });
}

async function genererCourbes() {
  const options = {
    equidistance: +$('#c-eq').value || 5, maitresse: +$('#c-maitresse').value || 5, lissage: +$('#c-lissage').value,
    longueurMin: +$('#c-lmin').value, intercalaires: $('#c-intercalaires').checked,
    // petites courbes fermées (moins de 1,2 mm sur la carte) → butte ou dépression
    diametreButte: $('#c-buttes').checked ? 1.2 * carte.meta.echelle / 1000 : 0,
  };
  carte.definirMeta({ equidistance: options.equidistance });
  await tache('Courbes de niveau', async (prog, signal) => {
    const objets = await travail('courbes', { options }, [], prog, signal);
    remplacerAuto('Courbes de niveau', 'courbes', objets.map(({ z, ...o }) => o));
  });
}

async function detecterFalaises() {
  await tache('Falaises', async (prog, signal) => {
    const objets = await travail('falaises', { options: { penteMin: +$('#f-pente').value, hauteurMin: +$('#f-haut').value } }, [], prog, signal);
    remplacerAuto('Falaises', 'falaises', objets.map(({ hauteur, ...o }) => o));
  });
}

// Classes de végétation
const SYMS_VEG = ['', '401', '402', '403', '404', '406', '407', '408', '409', '410', '413', '520'];
const CLASSES_VEG = {
  mnh: [
    { c: 1, nom: 'Ouvert', sym: '403', couleur: '#ffba36' },
    { c: 2, nom: 'Végétation basse', sym: '408', couleur: '#3dff17' },
    { c: 3, nom: 'Arbustes, jeunes arbres', sym: '406', couleur: '#8bff74' },
  ],
  laz: [
    { c: 1, nom: 'Ouvert', sym: '403', couleur: '#ffba36' },
    { c: 2, nom: 'Sous-bois peu dense', sym: '406', couleur: '#c5ffb9' },
    { c: 3, nom: 'Sous-bois dense', sym: '408', couleur: '#8bff74' },
    { c: 4, nom: 'Sous-bois très dense', sym: '410', couleur: '#3dff17' },
  ],
};
function majClassesVeg() {
  const m = $('#v-methode').value;
  const seuils = m === 'mnh'
    ? `<div class="seuils">Ouvert &lt; <input type="number" id="vs-a" value="0.5" step="0.1" min="0"> m · basse &lt; <input type="number" id="vs-b" value="2" step="0.5" min="0"> m · arbustes &lt; <input type="number" id="vs-c" value="5" step="0.5" min="0"> m</div>`
    : `<div class="seuils">Ouvert : couvert &lt; <input type="number" id="vs-cv" value="0.2" step="0.05" min="0" max="1"></div>
       <div class="seuils">Sous-bois : <input type="number" id="vs-s1" value="0.15" step="0.05" min="0" max="1"> <input type="number" id="vs-s2" value="0.3" step="0.05" min="0" max="1"> <input type="number" id="vs-s3" value="0.5" step="0.05" min="0" max="1"></div>`;
  $('#v-classes').innerHTML = seuils + CLASSES_VEG[m].map(k => `<div class="classe"><span class="pastille" style="background:${k.couleur}"></span><span>${esc(k.nom)}</span>
    <select data-classe="${k.c}" aria-label="Symbole pour ${esc(k.nom)}">${SYMS_VEG.map(s => `<option value="${s}" ${s === k.sym ? 'selected' : ''}>${s ? esc(s + ' ' + SYMBOLE[s].nom) : '— aucun'}</option>`).join('')}</select></div>`).join('')
    + `<p class="aide">${m === 'mnh' ? 'Au-delà : forêt (blanc). Le MNH voit la hauteur, pas la densité du sous-bois.' : 'Densité de points entre 0,5 et 2,5 m sous le couvert (style Karttapullautin).'}</p>`;
}
$('#v-methode').addEventListener('change', majClassesVeg);

function seuilsVeg() {
  const m = $('#v-methode').value;
  return m === 'mnh'
    ? { methode: m, seuils: { hauteurs: [+$('#vs-a').value, +$('#vs-b').value, +$('#vs-c').value] } }
    : { methode: m, seuils: { couvertOuvert: +$('#vs-cv').value, sousbois: [+$('#vs-s1').value, +$('#vs-s2').value, +$('#vs-s3').value] } };
}

async function classerVegetation(prog, signal) {
  const r = await travail('classerVegetation', seuilsVeg(), [], prog, signal);
  await fondTraitement('lidar:vegetation', 'Végétation (aperçu)', r, { lisse: false, opacite: 0.7 });
  return r;
}

async function vectoriserVegetation() {
  await tache('Végétation', async (prog, signal) => {
    await classerVegetation(prog, signal);
    const objets = [];
    const choix = $$('#v-classes select').filter(s => s.value);
    for (let i = 0; i < choix.length; i++) {
      prog(i / choix.length, `Vectorisation : ${SYMBOLE[choix[i].value].nom}…`);
      const surf = await travail('vectoriser', { valeurs: [+choix[i].dataset.classe], lissage: +$('#v-lissage').value, aireMin: +$('#v-aire').value }, [], null, signal);
      for (const s of surf) objets.push({ sym: choix[i].value, type: 'surface', pts: s.pts, trous: s.trous });
    }
    remplacerAuto('Végétation', 'vegetation', objets);
    const f = rendu.fonds.find(x => x.source === 'lidar:vegetation'); if (f) { f.visible = false; majFonds(); }
  });
}

async function vectoriserMasqueLaz(source, sym, auto, label, aireMin) {
  if (!app.grilles[source]) { statut('Traitez d\'abord des fichiers LAZ (classes 6 bâtiments, 9 eau).'); return; }
  await tache(label, async (prog, signal) => {
    const surf = await travail('vectoriser', { source, lissage: 0.6, aireMin, tol: 0.4 }, [], prog, signal);
    remplacerAuto(label, auto, surf.map(s => ({ sym, type: 'surface', pts: s.pts, trous: s.trous })));
  });
}

// ── Imports BD TOPO, OSM, fichiers ──────────────────────────────────────
function construireThemes() {
  $('#themes-bdtopo').innerHTML = THEMES_BDTOPO.map(t => `<label class="case" style="display:flex"><input type="checkbox" value="${t.id}" ${t.id !== 'details' ? 'checked' : ''}> ${esc(t.nom)}</label>`).join('');
}

async function importerBD() {
  const zone = zoneCourante();
  const km2 = (zone[2] - zone[0]) * (zone[3] - zone[1]) / 1e6;
  if (km2 > 40) { statut(`Zone trop grande (${fmt(km2, 1)} km²) : tracez une zone de travail (onglet LiDAR).`); return; }
  const themes = $$('#themes-bdtopo input:checked').map(i => i.value);
  await tache('BD TOPO', async (prog, signal) => {
    const { objets, echecs } = await importerBDTOPO(zone, themes, carte.meta.crs, TYPES, prog, signal);
    remplacerAuto('Import BD TOPO', 'bdtopo', objets, zone);
    if (echecs.length) statut($('#s-message').textContent + ` Non chargé (service IGN sans réponse) : ${echecs.join(', ')} — relancez l'import plus tard.`);
    if (!carte.meta.zone) app.definirZone(zone);
  });
}

async function importerOpenStreetMap() {
  const zone = zoneCourante();
  const km2 = (zone[2] - zone[0]) * (zone[3] - zone[1]) / 1e6;
  if (km2 > 40) { statut(`Zone trop grande (${fmt(km2, 1)} km²) : tracez une zone de travail.`); return; }
  await tache('OpenStreetMap', async (prog, signal) => {
    const { objets } = await importerOSM(zone, projection(carte.meta.crs), TYPES, prog, signal);
    remplacerAuto('Import OpenStreetMap', 'osm', objets, zone);
    if (!carte.meta.zone) app.definirZone(zone);
  });
}

async function importerGeoJSON(f) {
  await tache('GeoJSON', async () => {
    const j = JSON.parse(await f.text());
    const feats = j.type === 'FeatureCollection' ? j.features : j.type === 'Feature' ? [j] : [{ type: 'Feature', geometry: j, properties: {} }];
    // coordonnées en degrés ? → projection de la carte
    const crs = j.crs?.properties?.name || '';
    const enDegres = !/EPSG::?(2154|32[67]\d\d)/.test(crs) && feats.some(ft => { const c = JSON.stringify(ft.geometry?.coordinates || []).match(/-?\d+\.?\d*/g); return c && c.slice(0, 4).every(v => Math.abs(+v) <= 180); });
    const P = projection(carte.meta.crs);
    const proj = g => {
      if (!enDegres || !g) return g;
      const m = c => typeof c[0] === 'number' ? P.versProj(c[0], c[1]) : c.map(m);
      return { ...g, coordinates: m(g.coordinates) };
    };
    const tout = [-Infinity, -Infinity, Infinity, Infinity];
    const objets = [];
    for (const ft of feats) {
      const code = SYMBOLE[ft.properties?.symbole] ? ft.properties.symbole : app.symbole;
      const objs = objetsDepuisGeometrie(proj(ft.geometry), code, TYPES[code], tout, 'geojson');
      for (const o of objs) {
        if (ft.properties?.texte) o.texte = ft.properties.texte;
        if (ft.properties?.rotation) o.rot = ft.properties.rotation * Math.PI / 180;
      }
      objets.push(...objs);
    }
    const n = carte.modifier('Import GeoJSON', { ajouter: objets });
    statut(`${fmt(n.length)} objets importés.`);
    const b = carte.emprise(); if (b) { vue.cadrer(b); app.demanderRendu(); }
  });
}

async function ajouterImages(fichiers) {
  const liste = [...fichiers];
  const images = liste.filter(f => /\.(jpe?g|png|tiff?)$/i.test(f.name));
  for (const img of images) {
    await tache('Image', async () => {
      const base = img.name.replace(/\.[^.]+$/, '');
      const wf = liste.find(f => f !== img && f.name.startsWith(base + '.') && /\.(jgw|pgw|tfw|wld|jpgw|pngw|tifw)$/i.test(f.name));
      let bitmap, w, h, geo = null;
      if (/\.tiff?$/i.test(img.name)) {
        const t = await lireTIFF(await img.arrayBuffer());
        w = t.w; h = t.h; geo = t.geo;
        const rgba = new Uint8ClampedArray(w * h * 4);
        const norm = t.bits === 16 ? 1 / 257 : 1;
        for (let k = 0; k < w * h; k++) {
          const g = t.donnees[0][k] * norm;
          rgba[4 * k] = g; rgba[4 * k + 1] = (t.donnees[1]?.[k] ?? t.donnees[0][k]) * norm; rgba[4 * k + 2] = (t.donnees[2]?.[k] ?? t.donnees[0][k]) * norm; rgba[4 * k + 3] = 255;
        }
        bitmap = canvasDepuisRGBA(rgba, w, h);
      } else {
        bitmap = await createImageBitmap(img); w = bitmap.width; h = bitmap.height;
      }
      if (wf) {
        const v = (await wf.text()).trim().split(/\s+/).map(Number);
        if (Math.abs(v[1]) > 1e-9 || Math.abs(v[2]) > 1e-9) statut('Image tournée : la rotation du fichier de calage est ignorée.');
        geo = { x0: v[4] - v[0] / 2, y0: v[5] - v[3] / 2, resX: v[0], resY: -v[3] };
      }
      if (!geo) throw new Error(`${img.name} : aucun calage (fichier .jgw/.pgw/.tfw à sélectionner avec l'image).`);
      const b = [geo.x0, geo.y0 - h * geo.resY, geo.x0 + w * geo.resX, geo.y0];
      const f = new FondImage({ nom: img.name, boite: b, image: bitmap, source: 'fichier' });
      ajouterFond(f, true);
      stockage.ecrire('grilles', 'fond:' + f.id, { blob: img, tiff: /\.tiff?$/i.test(img.name) }).catch(() => {});
      if (!boitesSeCroisent(b, vue.boite())) { vue.cadrer(b); app.demanderRendu(); }
      statut(`${img.name} ajouté aux fonds.`);
    });
  }
}

// ── Fichiers projet, exports ─────────────────────────────────────────────
function nomFichier() { return (carte.meta.nom || 'carte').replace(/[^\p{L}\p{N}_-]+/gu, '_'); }

function enregistrer() {
  const j = { ...carte.versJSON(), fonds: rendu.fonds.filter(f => f.type === 'wms').map(f => f.config()) };
  stockage.telecharger(nomFichier() + '.carte.json', JSON.stringify(j), 'application/json');
  statut('Carte enregistrée dans le dossier de téléchargement.');
}

async function ouvrir(f) {
  await tache('Ouverture', async () => {
    const j = JSON.parse(await f.text());
    carte.depuisJSON(j);
    if (j.fonds?.length) {
      for (const x of rendu.fonds.filter(x => x.type === 'wms')) supprimerFond(x);
      for (const c of j.fonds) ajouterFond(new FondWMS(c), true);
    }
    rendu.selection.clear();
    const b = carte.meta.zone || carte.emprise(); if (b) vue.cadrer(b);
    majReglages(); majZone(); app.demanderRendu();
    statut(`${f.name} ouvert : ${fmt(carte.liste.length)} objets.`);
  });
}

async function nouveau() {
  if (carte.liste.length && !confirm('Commencer une nouvelle carte ? La carte actuelle sera effacée (pensez à l\'enregistrer).')) return;
  carte.reinitialiser();
  rendu.selection.clear();
  for (const f of rendu.fonds.filter(f => f.type !== 'wms')) supprimerFond(f);
  app.grilles = {};
  await travail('oublier', { noms: ['mnt', 'mnh', 'couvert', 'sousbois', 'batiments', 'eau', 'classes'] });
  for (const k of ['mnt', 'mnh', 'couvert', 'sousbois', 'batiments', 'eau']) stockage.effacer('grilles', k).catch(() => {});
  majEtatDonnees(); majReglages(); majZone();
  statut('Nouvelle carte.');
}

function zoneExport(type) {
  if (type === 'zone' && carte.meta.zone) return carte.meta.zone;
  if (type === 'vue') return vue.boite();
  const b = carte.emprise();
  if (!b) return null;
  const m = 5 * carte.mParMm;
  return [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
}

async function dialogueExport(mode) {
  const d = $('#dlg-export');
  $('#e-titre').textContent = mode === 'imprimer' ? 'Imprimer / PDF' : 'Exporter une image PNG';
  d.returnValue = '';
  d.showModal();
  await new Promise(r => d.addEventListener('close', r, { once: true }));
  if (d.returnValue !== 'ok') return;
  const zone = zoneExport($('#e-zone').value);
  if (!zone) { statut('La carte est vide.'); return; }
  await tache('Export', async prog => {
    prog(0.2, 'Rendu à l\'échelle…');
    await new Promise(r => setTimeout(r, 30));
    const { canvas: c, k } = rendreImage(rendu, zone, +$('#e-dpi').value, $('#e-fonds').checked);
    if (mode === 'imprimer') { imprimer(c, zone, carte.meta.echelle, carte.meta.nom); return; }
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    stockage.telecharger(nomFichier() + '.png', blob);
    stockage.telecharger(nomFichier() + '.pgw', worldFile(zone, k), 'text/plain');
    statut(`Image exportée (${c.width} × ${c.height} px) avec son fichier de calage .pgw.`);
  });
}

function exporterGeoJSON() {
  stockage.telecharger(nomFichier() + '.geojson', JSON.stringify(versGeoJSON(carte)), 'application/geo+json');
}

// ── Réglages ─────────────────────────────────────────────────────────────
function majReglages() {
  $('#btn-reglages').textContent = '1:' + fmt(carte.meta.echelle);
  $('#c-eq').value = carte.meta.equidistance;
}
async function dialogueReglages() {
  const d = $('#dlg-reglages');
  $('#r-nom').value = carte.meta.nom;
  $('#r-echelle').value = carte.meta.echelle;
  $('#r-facteur').value = carte.meta.facteur || '';
  $('#r-crs').value = carte.meta.crs;
  d.returnValue = '';
  d.showModal();
  await new Promise(r => d.addEventListener('close', r, { once: true }));
  if (d.returnValue !== 'ok') return;
  carte.definirMeta({ nom: $('#r-nom').value.trim() || 'Carte', echelle: +$('#r-echelle').value, facteur: +$('#r-facteur').value || null, crs: $('#r-crs').value });
  majReglages(); app.demanderRendu();
}

// ── Recherche de lieu ────────────────────────────────────────────────────
let minuterieLieu = 0;
async function rechercherLieu(q) {
  const liste = $('#lieux');
  if (q.trim().length < 3) { liste.hidden = true; return; }
  // coordonnées saisies : « x y » dans le système de la carte, ou « lat, lon »
  const nums = q.match(/-?\d+(?:[.,]\d+)?/g)?.map(v => +v.replace(',', '.'));
  if (nums?.length === 2 && /^[\s\d.,;-]+$/.test(q)) {
    const [a, b] = nums;
    const p = Math.abs(a) <= 90 && Math.abs(b) <= 180 ? projection(carte.meta.crs).versProj(b, a) : [a, b];
    liste.innerHTML = `<button data-x="${p[0]}" data-y="${p[1]}">Aller à ${esc(q)}</button>`; liste.hidden = false;
  } else {
    try {
      const r = await chercherLieu(q);
      liste.innerHTML = r.map(l => { const p = projection(carte.meta.crs).versProj(l.lon, l.lat); return `<button data-x="${p[0]}" data-y="${p[1]}">${esc(l.label)}</button>`; }).join('') || '<button disabled>Aucun résultat</button>';
      liste.hidden = false;
    } catch { liste.innerHTML = '<button disabled>Recherche indisponible</button>'; liste.hidden = false; }
  }
  liste.querySelectorAll('button[data-x]').forEach(b => b.onclick = () => {
    vue.cx = +b.dataset.x; vue.cy = +b.dataset.y; vue.k = Math.max(vue.k, vue.w / 2500);
    liste.hidden = true; $('#lieu').blur(); app.demanderRendu(); planifierSauvegarde();
  });
}
$('#lieu').addEventListener('input', e => { clearTimeout(minuterieLieu); minuterieLieu = setTimeout(() => rechercherLieu(e.target.value), 350); });
$('#form-lieu').addEventListener('submit', e => { e.preventDefault(); rechercherLieu($('#lieu').value).then(() => $('#lieux button[data-x]')?.click()); });
document.addEventListener('click', e => { if (!e.target.closest('#form-lieu')) $('#lieux').hidden = true; });

// ── Actions des boutons ──────────────────────────────────────────────────
function choisirFichier(sel) { return new Promise(r => { const i = $(sel); i.value = ''; i.onchange = () => r(i.files); i.click(); }); }

async function action(a) {
  switch (a) {
    case 'annuler': { const l = carte.annuler(); statut(l ? `Annulé : ${l}` : 'Rien à annuler.'); break; }
    case 'retablir': { const l = carte.retablir(); statut(l ? `Rétabli : ${l}` : 'Rien à rétablir.'); break; }
    case 'enregistrer': enregistrer(); break;
    case 'ouvrir': { const f = await choisirFichier('#f-projet'); if (f[0]) ouvrir(f[0]); break; }
    case 'nouveau': nouveau(); break;
    case 'export-png': dialogueExport('png'); break;
    case 'imprimer': dialogueExport('imprimer'); break;
    case 'export-geojson': exporterGeoJSON(); break;
    case 'cadrer': { const b = carte.emprise() || carte.meta.zone || Object.values(app.grilles)[0] && boiteGrille(Object.values(app.grilles)[0]); if (b) { vue.cadrer(b); app.demanderRendu(); } break; }
    case 'reglages': dialogueReglages(); break;
    case 'ajouter-wms': {
      const c = CATALOGUE_WMS.find(x => x.id === $('#catalogue-wms').value);
      if (c) ajouterFond(new FondWMS({ nom: c.nom, couche: c.couche, format: c.format, opacite: c.id === 'ombrage' ? 0.7 : 1 }), true);
      break;
    }
    case 'ajouter-image': { const f = await choisirFichier('#f-image'); if (f.length) ajouterImages(f); break; }
    case 'zone-vue': app.definirZone(vue.boite()); break;
    case 'telecharger-lidar': telechargerLidar(); break;
    case 'ouvrir-laz': { const f = await choisirFichier('#f-laz'); if (f.length) lireLAZ(f); break; }
    case 'ouvrir-mnt': { const f = await choisirFichier('#f-mnt'); if (f[0]) lireMNT(f[0]); break; }
    case 'ombrage': tache('Ombrage', calculerOmbrage); break;
    case 'pentes': tache('Pentes', async (prog, signal) => { const r = await travail('pentes', { min: 30, max: 60 }, [], prog, signal); await fondTraitement('lidar:pentes', 'Pentes fortes (30–60°)', r, { opacite: 0.7 }); }); break;
    case 'courbes': genererCourbes(); break;
    case 'falaises': detecterFalaises(); break;
    case 'vegetation-apercu': tache('Végétation', classerVegetation); break;
    case 'vegetation-vecto': vectoriserVegetation(); break;
    case 'batiments-laz': vectoriserMasqueLaz('batiments', '521', 'batiments-lidar', 'Bâtiments LiDAR', 8); break;
    case 'eau-laz': vectoriserMasqueLaz('eau', '301', 'eau-lidar', 'Eau LiDAR', 30); break;
    case 'bdtopo': importerBD(); break;
    case 'osm': importerOpenStreetMap(); break;
    case 'ouvrir-geojson': { const f = await choisirFichier('#f-geojson'); if (f[0]) importerGeoJSON(f[0]); break; }
    case 'arreter': tacheEnCours?.abort(); break;
  }
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-action]'); if (b) { action(b.dataset.action); $$('.menu-liste').forEach(m => { if (m.id !== 'lieux') m.hidden = true; }); return; }
  const o = e.target.closest('[data-outil]'); if (o) { app.choisirOutil(o.dataset.outil); return; }
  const m = e.target.closest('[data-menu]');
  if (m) { const l = $('#menu-' + m.dataset.menu); l.hidden = !l.hidden; return; }
  if (!e.target.closest('.menu')) $$('.menu-liste').forEach(x => { if (x.id !== 'lieux') x.hidden = true; });
});

$$('[role=tab]').forEach(t => t.addEventListener('click', () => {
  $$('[role=tab]').forEach(x => x.setAttribute('aria-selected', x === t));
  $$('.panneau').forEach(p => { p.hidden = p.id !== 'p-' + t.dataset.onglet; });
}));
$('#aimant').addEventListener('change', e => { app.options.aimant = e.target.checked; });
$('#opacite-carte').addEventListener('input', e => { rendu.opaciteCarte = +e.target.value; app.demanderRendu(); planifierSauvegarde(); });

// ── Sauvegarde locale automatique ────────────────────────────────────────
let minuterieSauvegarde = 0, restaurationFaite = false;
function planifierSauvegarde() {
  if (!restaurationFaite) return;
  clearTimeout(minuterieSauvegarde);
  minuterieSauvegarde = setTimeout(sauverLocal, 1200);
}
async function sauverLocal() {
  try {
    await stockage.ecrire('projet', 'courant', {
      carte: carte.versJSON(), fonds: rendu.fonds.map(f => f.config()), vue: { cx: vue.cx, cy: vue.cy, k: vue.k },
      symbole: app.symbole, masquees: [...rendu.masquees], opaciteCarte: rendu.opaciteCarte,
    });
  } catch (e) { statut('Sauvegarde locale impossible : ' + e.message); }
}
window.addEventListener('beforeunload', () => { if (restaurationFaite) sauverLocal(); });

async function restaurer() {
  let p = null;
  try { p = await stockage.lire('projet', 'courant'); } catch { /* navigation privée… */ }
  if (p?.carte) {
    carte.depuisJSON(p.carte);
    carte.historique = []; carte.futur = [];
    Object.assign(vue, p.vue || {});
    if (p.masquees) p.masquees.forEach(c => rendu.masquees.add(c));
    rendu.opaciteCarte = p.opaciteCarte ?? 1; $('#opacite-carte').value = rendu.opaciteCarte;
    for (const c of p.fonds || []) {
      if (c.type === 'wms') { ajouterFond(new FondWMS(c), true); continue; }
      const d = await stockage.lire('grilles', 'fond:' + c.id).catch(() => null);
      if (!d) continue;
      let image;
      if (d.rgba) image = canvasDepuisRGBA(d.rgba, d.w, d.h);
      else if (d.blob && !d.tiff) image = await createImageBitmap(d.blob);
      else if (d.blob) { const t = await lireTIFF(await d.blob.arrayBuffer()); const rgba = new Uint8ClampedArray(t.w * t.h * 4); for (let k = 0; k < t.w * t.h; k++) { rgba[4 * k] = t.donnees[0][k]; rgba[4 * k + 1] = (t.donnees[1] || t.donnees[0])[k]; rgba[4 * k + 2] = (t.donnees[2] || t.donnees[0])[k]; rgba[4 * k + 3] = 255; } image = canvasDepuisRGBA(rgba, t.w, t.h); }
      ajouterFond(new FondImage({ ...c, image }), true);
    }
    for (const n of ['mnt', 'mnh', 'couvert', 'sousbois', 'batiments', 'eau']) {
      const r = await stockage.lire('grilles', n).catch(() => null);
      if (r) { app.grilles[n] = r; envoyerGrille(n, r); }
    }
    if (p.symbole && SYMBOLE[p.symbole]) app.symbole = p.symbole;
    statut(`Carte « ${carte.meta.nom} » restaurée (${fmt(carte.liste.length)} objets).`);
  } else {
    // premier lancement : France entière, Plan IGN, orthophoto et ombrage LiDAR prêts à afficher
    vue.cadrer([100000, 6050000, 1250000, 7120000], 0);
    ajouterFond(new FondWMS({ nom: 'Plan IGN', couche: 'GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', format: 'image/png' }), true);
    ajouterFond(new FondWMS({ nom: 'Orthophoto IGN', couche: 'HR.ORTHOIMAGERY.ORTHOPHOTOS', format: 'image/jpeg', visible: false }), true);
    ajouterFond(new FondWMS({ nom: 'Ombrage LiDAR HD (MNT)', couche: 'IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW', format: 'image/png', visible: false, opacite: 0.7 }), true);
    statut('Bienvenue ! Cherchez un lieu en haut, tracez une zone de travail (onglet LiDAR) puis téléchargez le LiDAR HD.');
  }
  restaurationFaite = true;
}

// ── Démarrage ────────────────────────────────────────────────────────────
{ const r = $('#zone-carte').getBoundingClientRect(); rendu.redimensionner(Math.max(50, r.width), Math.max(50, r.height)); }
$('#catalogue-wms').innerHTML = CATALOGUE_WMS.map(c => `<option value="${c.id}">${esc(c.nom)}</option>`).join('');
$('#r-crs').innerHTML = SYSTEMES.map(s => `<option value="${s.code}">${esc(s.nom)} — ${s.code}</option>`).join('');
construirePalette();
construireThemes();
majClassesVeg();
app.choisirOutil('selection');
await restaurer();
choisirSymbole(app.symbole, false);
rendu.masquees.forEach(c => $$(`.symbole[data-code="${CSS.escape(c)}"]`).forEach(b => b.classList.add('masque')));
majReglages(); majZone(); majEtatDonnees(); majFonds(); majCompteurs(); majObjetsAuto(); majPanneauObjet();
app.demanderRendu();
app.pret = true;
