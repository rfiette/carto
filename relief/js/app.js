import { lireOcad } from './ocad.js';
import { emprise, versLocal, zoneCartographiee, grilleCourse } from './terrain.js';
import { chargerTerrain, lambert93 } from './donnees.js';
import { Grille } from './geometrie.js';
import { REGLAGES } from './itineraires.js';
import { Vue3D } from './scene.js';
import { Replay } from './replay.js';

const $ = id => document.getElementById(id);
const attendre = () => new Promise(r => setTimeout(r, 20));
const html = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const temps = s => { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const metres = d => (d >= 1000 ? (d / 1000).toFixed(2).replace('.', ',') + ' km' : Math.round(d / 10) * 10 + ' m');
const SORTES = { rapide: ['Le plus rapide', '#d6246e'], chemin: ['Par les chemins', '#2a78d6'], autre: ['Autre option', '#c98500'] };

let replay = null, onglet = 'itis';
let vue = null, ouvrier = null, carte = null; // carte : { nom, b, L, H, epsg, cle }
let postes = [], legs = [], actif = 0, seuls = new Set(Object.keys(SORTES)), reglages = { ...REGLAGES }, serie = 0;

// --- ouverture d'une carte ---
function dire(t) { $('attente').hidden = !t; $('attente-texte').textContent = t || ''; }
function erreur(t) { $('erreur-texte').textContent = t; $('erreur').hidden = !t; }

async function ouvrir(nom, buffer, fourni = null) {
  erreur('');
  try {
    dire('Lecture de la carte…'); await attendre();
    const ocad = lireOcad(buffer), b = emprise(ocad.objets), L = b.x1 - b.x0, H = b.y1 - b.y0, objets = versLocal(ocad.objets, b);
    const zone = zoneCartographiee(objets, L, H);
    dire('Relief, arbres et photo aérienne (IGN)…'); await attendre();
    const t = fourni ? await fourni(b) : await chargerTerrain(b, ocad.geo);
    const plat = !t.mnt;
    if (plat) t.mnt = new Grille(new Float32Array(100), 10, 10, Math.max(L, H) / 9);
    dire('Analyse du terrain…'); await attendre();
    const grille = grilleCourse(objets, L, H, t.mnt, zone);
    $('accueil').hidden = true; $('outil').hidden = false;
    vue = vue || new Vue3D($('vue')); vue.taille();
    vue.surPoser = p => { postes.push(p); actif = postes.length - 1; changer(); };
    vue.surDeplacer = (i, p, fini) => { Object.assign(postes[i], p); if (fini) changer(); else dessiner(); };
    await vue.charger({ objets, L, H, zone, grille, echelle: ocad.geo.echelle, ...t }, dire);
    ouvrier?.terminate();
    ouvrier = window.__CALCUL ? new Worker(URL.createObjectURL(new Blob([window.__CALCUL], { type: 'text/javascript' }))) : new Worker(new URL('./calcul.js?v=1', import.meta.url), { type: 'module' });
    ouvrier.onmessage = recevoir;
    ouvrier.onerror = e => erreur("Le calcul d'itinéraires s'est arrêté : " + e.message);
    ouvrier.postMessage({ type: 'grille', grille }); ouvrier.postMessage({ type: 'reglages', reglages });
    carte = { nom, b, L, H, epsg: ocad.geo.epsg, cle: `cartoco-relief:${nom}:${buffer.byteLength}` };
    replay = replay || new Replay({
      vue, temps, metres, html, erreur, nomPoste, postes: () => postes, legs: () => legs, actif: () => actif, choisirLeg,
      projeter: (lon, lat) => { if (carte.epsg !== 2154) throw new Error("L'import de traces ne marche que pour les cartes en Lambert-93."); const [x, y] = lambert93(lon, lat); return [x - carte.b.x0, carte.b.y1 - y]; },
      dedans: p => p.x > 0 && p.y > 0 && p.x < carte.L && p.y < carte.H,
    });
    window.__relief = { vue, replay, etat: () => ({ postes, legs, actif, carte }) }; // pour les tests

    $('nom').textContent = nom.replace(/\.ocd$/i, '').replace(/_/g, ' ');
    $('infos').textContent = `1:${ocad.geo.echelle.toLocaleString('fr-FR')} · ${(zone.a.reduce((s, v) => s + v, 0) / 1e4).toFixed(1).replace('.', ',')} km²` + (plat ? '' : ` · altitude ${Math.round(vue.bas)} m et plus`) + (vue.nbArbres ? ` · ${vue.nbArbres.toLocaleString('fr-FR')} arbres repérés au LiDAR` : '');
    $('credit').textContent = plat ? '' : 'Relief, végétation et photo © IGN';
    document.querySelector('[data-habit=photo]').hidden = !t.photo;
    postes = relire() || (window.__AUTONOME?.circuit || []).map(([e, n]) => ({ x: e - b.x0, y: b.y1 - n }));
    replay.vider(); choisirOnglet('itis');
    actif = Math.min(1, postes.length - 1); editer(!postes.length); habiller('naturel'); changer();
    if (plat) erreur(ocad.geo.reel ? "L'IGN n'a pas fourni le relief de cette zone : le terrain est affiché à plat et les temps ignorent la pente." : "Cette carte n'est pas géoréférencée : le terrain est affiché à plat et les temps ignorent la pente.");
    else if (objets.some(o => o.code === 526 && o.type === 3)) erreur("Cette carte semble dessinée avec les anciens symboles ISOM 2000 : certains chemins et obstacles peuvent être mal interprétés.");
  } catch (e) {
    console.error(e); erreur(e.message);
    if (!carte) { $('accueil').hidden = false; $('outil').hidden = true; }
  }
  dire('');
}
async function ouvrirFichier(f) { if (f) await ouvrir(f.name, await f.arrayBuffer()); }
$('fichier').onchange = e => { ouvrirFichier(e.target.files[0]); e.target.value = ''; };
$('erreur-ok').onclick = () => erreur('');
$('b-changer').onclick = () => $('fichier').click();
addEventListener('dragover', e => { e.preventDefault(); $('depot').classList.add('dessus'); });
addEventListener('dragleave', () => $('depot').classList.remove('dessus'));
addEventListener('drop', e => { e.preventDefault(); $('depot').classList.remove('dessus'); ouvrirFichier(e.dataTransfer.files[0]); });

// --- circuit ---
const enregistrer = () => { try { localStorage.setItem(carte.cle, JSON.stringify(postes.map(p => [p.x, p.y]))); } catch { /* stockage indisponible */ } };
const relire = () => { try { const l = JSON.parse(localStorage.getItem(carte.cle)); return l?.length ? l.map(([x, y]) => ({ x, y })) : null; } catch { return null; } };
const nomPoste = i => (i === 0 ? 'D' : i === postes.length - 1 ? 'A' : String(i));

function changer(memeCarte = true) {
  if (memeCarte) enregistrer();
  actif = Math.max(postes.length > 1 ? 1 : 0, Math.min(actif, postes.length - 1));
  // On ne recalcule que les interpostes dont un poste a bougé
  const anciens = legs; legs = [];
  for (let i = 1; i < postes.length; i++) {
    const a = [postes[i - 1].x, postes[i - 1].y], b = [postes[i].x, postes[i].y], cle = JSON.stringify([a, b, reglages]);
    legs[i] = anciens.find(l => l && l.cle === cle) || { cle, id: ++serie, a, b, r: null };
    if (!legs[i].demande) { legs[i].demande = true; ouvrier.postMessage({ type: 'interposte', id: legs[i].id, a, b }); }
  }
  afficher(); dessiner(); replay.changer();
}
function choisirLeg(i) { actif = i; afficher(); dessiner(); replay.surLeg(); if (replay.scene.camera === 'libre') vue.cadrer(postes[i - 1], postes[i]); }
function recevoir({ data }) {
  const i = legs.findIndex(l => l && l.id === data.id);
  if (i < 0) return;
  legs[i].r = data.r; afficher(); if (i === actif) dessiner();
}
function dessiner() {
  const r = legs[actif]?.r, itis = onglet === 'itis' && r && !r.erreur ? ['autre', 'chemin', 'rapide'].filter(s => r[s] && seuls.has(s)).map(s => ({ pts: r[s].pts, couleur: SORTES[s][1] })) : [];
  vue.dessiner(postes.map((p, i) => ({ ...p, nom: nomPoste(i) })), actif, itis);
}
function editer(v) {
  vue.edition = v; $('vue').classList.toggle('edition', v);
  $('b-editer').setAttribute('aria-pressed', v); $('b-editer').textContent = v ? 'Terminer le placement' : 'Placer les postes';
  const doigt = matchMedia('(pointer: coarse)').matches;
  $('aide').textContent = v ? 'Cliquez sur le terrain pour ajouter un poste, faites-le glisser pour le déplacer.' : doigt ? 'Un doigt : se déplacer · deux doigts : tourner et zoomer' : 'Glisser : se déplacer · clic droit : tourner · molette : zoomer';
}
$('b-editer').onclick = () => editer(!vue.edition);
$('b-annuler').onclick = () => { postes.pop(); changer(); };
$('b-effacer').onclick = () => { if (postes.length < 3 || confirm(`Effacer les ${postes.length} postes de ce circuit ?`)) { postes = []; changer(); editer(true); } };

// --- circuit IOF XML 3.0 ---
let circuits = [];
$('xml').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const d = new DOMParser().parseFromString(await f.text(), 'application/xml'), tous = (n, s) => [...n.getElementsByTagNameNS('*', s)], fils = (n, s) => [...n.children].find(c => c.localName === s);
    if (tous(d, 'parsererror').length) throw new Error("Ce fichier n'est pas un XML valide.");
    if (carte.epsg !== 2154) throw new Error("L'import de circuit ne marche que pour les cartes en Lambert-93.");
    const pos = {};
    for (const c of tous(d, 'Control')) {
      const p = fils(c, 'Position'), id = fils(c, 'Id');
      if (p && id) { const [x, y] = lambert93(+p.getAttribute('lng'), +p.getAttribute('lat')); pos[id.textContent.trim()] = { x: x - carte.b.x0, y: carte.b.y1 - y }; }
    }
    circuits = tous(d, 'Course').map(c => ({ nom: fils(c, 'Name')?.textContent || 'Circuit', postes: tous(c, 'CourseControl').map(k => pos[fils(k, 'Control')?.textContent.trim()]).filter(Boolean) })).filter(c => c.postes.length > 1);
    if (!circuits.length) throw new Error('Aucun circuit avec des positions géographiques dans ce fichier (format IOF XML 3.0 attendu).');
    if (!circuits.some(c => c.postes.some(p => p.x > 0 && p.y > 0 && p.x < carte.L && p.y < carte.H))) throw new Error('Ce circuit est situé en dehors de la carte ouverte.');
    $('choix-circuit').innerHTML = circuits.map((c, i) => `<option value="${i}">${html(c.nom)} (${c.postes.length} postes)</option>`).join('');
    $('choix-circuit').hidden = circuits.length < 2; prendre(0);
  } catch (x) { erreur(x.message); }
};
function prendre(i) { postes = circuits[i].postes.map(p => ({ ...p })); actif = 1; editer(false); changer(); }
$('choix-circuit').onchange = e => prendre(+e.target.value);

// --- panneau ---
function afficher() {
  $('b-annuler').disabled = $('b-effacer').disabled = !postes.length;
  const box = $('legs');
  if (postes.length < 2) { box.innerHTML = `<p class="vide">${postes.length ? 'Placez un deuxième poste pour comparer les itinéraires.' : 'Placez le départ sur le terrain, puis les postes dans l’ordre. Le dernier posé devient l’arrivée.'}</p>`; return; }
  const finis = legs.filter(l => l?.r && !l.r.erreur), somme = f => finis.reduce((s, l) => s + f(l.r), 0);
  let t = '';
  if (finis.length === postes.length - 1) t += `<div class="total"><span>Circuit : <strong>${metres(somme(r => r.direct))}</strong> à vol d'oiseau</span><span>Au plus rapide <strong>${temps(somme(r => r.rapide.temps))}</strong></span><span>Par les chemins <strong>${temps(somme(r => (r.chemin || r.rapide).temps))}</strong></span></div>`;
  for (let i = 1; i < postes.length; i++) {
    const { r } = legs[i], ouvert = i === actif;
    t += `<div class="leg${ouvert ? ' actif' : ''}"><button class="leg-b" data-leg="${i}" aria-expanded="${ouvert}"><span class="leg-n">${nomPoste(i - 1)} → ${nomPoste(i)}</span><span class="leg-d">${r?.direct ? metres(r.direct) : ''}</span><span class="leg-t">${!r ? 'calcul…' : r.erreur ? 'impossible' : temps(r.rapide.temps)}</span></button>${ouvert && r ? detail(r) : ''}</div>`;
  }
  box.innerHTML = t;
  if (legs[actif]?.r && !legs[actif].r.erreur) brancherProfil(legs[actif].r);
}
function detail(r) {
  if (r.erreur) return `<div class="leg-c"><p>${html(r.erreur)}</p></div>`;
  let t = '<div class="leg-c">';
  for (const s of Object.keys(SORTES)) {
    const it = r[s];
    if (!it) { t += `<p class="it absent">${s === 'chemin' ? 'Pas de variante par les chemins : l’itinéraire le plus rapide les suit déjà, ou le détour serait trop long.' : 'Pas d’autre option crédible : tout autre passage est nettement plus lent.'}</p>`; continue; }
    const e = it.temps - r.rapide.temps;
    t += `<button class="it" data-iti="${s}" aria-pressed="${seuls.has(s)}" style="--c:${SORTES[s][1]}"><i></i><b>${SORTES[s][0]}</b><span>${s !== 'rapide' ? `<span class="ecart">+${temps(Math.max(0, e))}</span> ` : ''}<strong>${temps(it.temps)}</strong></span><small>${metres(it.distance)} · ${Math.round(it.dplus)} m de montée · ${Math.round(it.chemin * 100)} % sur chemin</small></button>`;
  }
  return t + `<div class="profil"><h3>Altitude selon la distance (m)</h3>${profil(r)}<div class="bulle" hidden></div></div></div>`;
}
const G = { w: 368, h: 130, g: 40, d: 8, t: 10, b: 22 };
function echelles(r) {
  const l = Object.keys(SORTES).filter(s => r[s] && seuls.has(s));
  if (!l.length) return null;
  const pts = l.flatMap(s => r[s].profil), dm = Math.max(...pts.map(p => p[0])), a = Math.min(...pts.map(p => p[1])), b = Math.max(...pts.map(p => p[1]));
  const pz = [5, 10, 20, 50, 100, 200].find(v => (b - a) / v <= 4) || 500, z0 = Math.floor(a / pz) * pz, z1 = Math.max(z0 + 2 * pz, Math.ceil(b / pz) * pz);
  return { l, dm, pz, z0, z1, X: d => G.g + (d / dm) * (G.w - G.g - G.d), Y: z => G.h - G.b - ((z - z0) / (z1 - z0)) * (G.h - G.t - G.b) };
}
function profil(r) {
  const e = echelles(r);
  if (!e) return '<p class="note">Affichez au moins un itinéraire.</p>';
  let t = `<svg viewBox="0 0 ${G.w} ${G.h}" role="img" aria-label="Profil d'altitude des itinéraires">`;
  for (let z = e.z0; z <= e.z1; z += e.pz) t += `<line x1="${G.g}" x2="${G.w - G.d}" y1="${e.Y(z)}" y2="${e.Y(z)}" stroke="var(--border)"/><text x="${G.g - 6}" y="${e.Y(z) + 4}" text-anchor="end">${z}</text>`;
  const pd = [100, 200, 250, 500, 1000, 2000].find(v => e.dm / v <= 5) || 5000;
  for (let d = 0; d <= e.dm; d += pd) t += `<text x="${e.X(d)}" y="${G.h - 6}" text-anchor="${d ? 'middle' : 'start'}">${d ? metres(d).replace(/,?0+ km/, ' km') : '0'}</text>`;
  for (const s of [...e.l].reverse()) t += `<polyline fill="none" stroke="${SORTES[s][1]}" stroke-width="2" stroke-linejoin="round" points="${r[s].profil.map(p => e.X(p[0]).toFixed(1) + ',' + e.Y(p[1]).toFixed(1)).join(' ')}"/>`;
  return t + `<line class="mire" y1="${G.t}" y2="${G.h - G.b}" stroke="var(--muted)" visibility="hidden"/></svg>`;
}
function brancherProfil(r) {
  const svg = document.querySelector('.profil svg'), bulle = document.querySelector('.bulle'), e = echelles(r);
  if (!svg || !e) return;
  const mire = svg.querySelector('.mire');
  svg.onpointermove = ev => {
    const q = svg.getBoundingClientRect(), d = Math.max(0, Math.min(e.dm, (((ev.clientX - q.left) / q.width) * G.w - G.g) / (G.w - G.g - G.d) * e.dm));
    const y = ((ev.clientY - q.top) / q.height) * G.h, en = e.l.map(s => ({ s, p: r[s].profil.find(p => p[0] >= d) })).filter(v => v.p);
    if (!en.length) return;
    mire.setAttribute('x1', e.X(d)); mire.setAttribute('x2', e.X(d)); mire.setAttribute('visibility', 'visible');
    bulle.hidden = false; bulle.innerHTML = `${metres(d)}` + en.map(v => `<span style="--c:${SORTES[v.s][1]}"><i></i>${SORTES[v.s][0]} : ${Math.round(v.p[1])} m</span>`).join('');
    const px = (e.X(d) / G.w) * q.width; bulle.style.left = (px > q.width / 2 ? px - bulle.offsetWidth - 10 : px + 10) + 'px';
    const c = en.reduce((a, b) => (Math.abs(e.Y(a.p[1]) - y) <= Math.abs(e.Y(b.p[1]) - y) ? a : b)); // l'itinéraire le plus proche du pointeur
    let reste = d; const l = r[c.s].pts;
    for (let i = 1; i < l.length; i++) { const s = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); if (reste <= s || i === l.length - 1) { const u = s ? Math.min(1, reste / s) : 0; vue.montrerPoint(l[i - 1][0] + (l[i][0] - l[i - 1][0]) * u, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * u, '#1f2623'); break; } reste -= s; }
  };
  svg.onpointerleave = () => { mire.setAttribute('visibility', 'hidden'); bulle.hidden = true; vue.montrerPoint(null); };
}
$('legs').onclick = ev => {
  const l = ev.target.closest('[data-leg]'), i = ev.target.closest('[data-iti]');
  if (l) { choisirLeg(+l.dataset.leg); $('legs').querySelector(`[data-leg="${actif}"]`).focus({ preventScroll: true }); }
  if (i) { const s = i.dataset.iti; if (seuls.has(s)) seuls.delete(s); else seuls.add(s); afficher(); dessiner(); $('legs').querySelector(`[data-iti="${s}"]`)?.focus({ preventScroll: true }); }
};

// --- onglets Itinéraires / Coureurs ---
function choisirOnglet(o) {
  onglet = o;
  for (const n of ['itis', 'coureurs']) { $('o-' + n).setAttribute('aria-selected', n === o); $('o-' + n).tabIndex = n === o ? 0 : -1; $('p-' + n).hidden = n !== o; }
  $('vue').classList.toggle('relecture', o === 'coureurs');
  replay.onglet(o === 'coureurs'); dessiner();
}
$('o-itis').onclick = () => choisirOnglet('itis');
$('o-coureurs').onclick = () => choisirOnglet('coureurs');
document.querySelector('.onglets').onkeydown = e => { if (/^Arrow(Left|Right)$/.test(e.key)) { const o = onglet === 'itis' ? 'coureurs' : 'itis'; choisirOnglet(o); $('o-' + o).focus(); } };

// --- affichage ---
function habiller(h) { vue.habiller(h); document.querySelectorAll('[data-habit]').forEach(b => b.setAttribute('aria-pressed', b.dataset.habit === h)); }
$('habits').onclick = e => { const h = e.target.dataset.habit; if (h) habiller(h); };
const bascule = (id, f) => { $(id).onclick = () => { const v = $(id).getAttribute('aria-pressed') !== 'true'; $(id).setAttribute('aria-pressed', v); f(v); }; };
bascule('b-arbres', v => vue.montrerArbres(v)); bascule('b-rochers', v => vue.montrerRochers(v));
$('b-ensemble').onclick = () => { replay.filmer('libre'); vue.vueEnsemble(); };
$('b-dessus').onclick = () => (replay.filmer('libre'), postes.length > 1 ? vue.dessus(postes[actif - 1], postes[actif]) : vue.dessus());

// --- réglages ---
const CURSEURS = [
  ['allure', 'Allure sur piste plate', 180, 540, 5, v => `${temps(v)} /km`], ['foret', 'Forêt claire (blanc)', 40, 95, 1], ['semi', 'Semi-ouvert (jaune pâle)', 40, 95, 1],
  ['vert1', 'Vert clair', 20, 80, 1], ['vert2', 'Vert moyen', 8, 60, 1], ['montee', 'Coût des montées', 50, 200, 5],
];
const lire = (c, v) => (c[5] ? c[5](v) : `${v} %`);
function curseurs() {
  $('curseurs').innerHTML = CURSEURS.map(c => `<label>${c[1]}<output>${lire(c, reglages[c[0]])}</output><input type="range" data-r="${c[0]}" min="${c[2]}" max="${c[3]}" step="${c[4]}" value="${reglages[c[0]]}"></label>`).join('') + '<p class="note">Les pourcentages de végétation donnent la vitesse par rapport à la piste.</p>';
}
$('curseurs').oninput = e => { const c = CURSEURS.find(c => c[0] === e.target.dataset.r); e.target.parentNode.querySelector('output').textContent = lire(c, +e.target.value); };
$('curseurs').onchange = e => { reglages = { ...reglages, [e.target.dataset.r]: +e.target.value }; ouvrier.postMessage({ type: 'reglages', reglages }); changer(); };
$('b-defaut').onclick = () => { reglages = { ...REGLAGES }; curseurs(); ouvrier.postMessage({ type: 'reglages', reglages }); changer(); };
curseurs();

// --- version autonome : carte et données IGN incluses dans la page ---
if (window.__AUTONOME) {
  const A = window.__AUTONOME, octets = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
  const degonfler = async b => new Uint8Array(await new Response(new Blob([octets(b)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  ouvrir(A.nom, octets(A.ocd).buffer, async () => {
    const [m, h] = await Promise.all([degonfler(A.mnt.d), degonfler(A.mnh.d)]), n = A.mnt.w * A.mnt.h, a = new Float32Array(n);
    // Altitudes en décimètres, codées en différences (octets faibles puis forts)
    for (let k = 0, v = 0; k < n; k++) { v = (v + (m[k] | (m[k + n] << 8))) & 65535; a[k] = v / 10; }
    return { mnt: new Grille(a, A.mnt.w, A.mnt.h, A.mnt.res), mnh: new Grille(Float32Array.from(h, v => v / 5), A.mnh.w, A.mnh.h, A.mnh.res), photo: await createImageBitmap(new Blob([octets(A.photo)], { type: 'image/jpeg' })) };
  });
}
