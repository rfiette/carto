// Relecture des coureurs : import des traces, ligne de temps, temps par interposte.
import { Trace, lireGpx, simuler } from './traces.js';
import { Coureurs3D } from './coureurs3d.js';

const COULEURS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], AUTRE = '#8b918d'; // au-delà de 8, le nom suffit à distinguer
const $ = id => document.getElementById(id);

// ctx : { vue, postes(), legs(), actif(), choisirLeg(i), nomPoste(i), projeter(lon, lat), dedans(p), erreur(t), temps(s), metres(d), html(t) }
export class Replay {
  constructor(ctx) {
    Object.assign(this, ctx);
    this.scene = new Coureurs3D(ctx.vue); this.coureurs = []; this.t = 0; this.duree = 0; this.lecture = false; this.choisi = 0; this.actifOnglet = false;
    ctx.vue.surImage = dt => this.image(dt);
    $('gpx').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await this.importer(f); };
    $('b-demo').onclick = () => this.demo();
    $('t-jouer').onclick = () => { if (this.t >= this.duree) this.t = 0; this.jouer(!this.lecture); };
    $('t-barre').oninput = e => { this.t = +e.target.value; this.sale = true; };
    $('t-calage').onchange = () => { this.t = 0; this.caler(); };
    $('t-queue').onchange = () => { this.sale = true; };
    $('t-camera').onclick = e => { const c = e.target.dataset.camera; if (c) this.filmer(c); };
    $('coureurs').onclick = e => this.clic(e);
  }
  vider() { this.jouer(false); this.coureurs = []; this.filmer('libre'); this.changer(); }

  async importer(fichiers) {
    const pb = []; let hors = 0;
    for (const f of fichiers) {
      try {
        for (const r of lireGpx(await f.text(), f.name, this.projeter)) { if (r.pts.some(this.dedans)) this.ajouter(r); else hors++; }
      } catch (x) { pb.push(x.message); }
    }
    if (hors) pb.push(hors > 1 ? `${hors} traces sont en dehors de la carte ouverte.` : 'Une trace est en dehors de la carte ouverte.');
    this.erreur(pb.join(' '));
    this.changer();
  }
  demo() {
    const l = this.legs().slice(1);
    if (!l.length || l.some(v => !v.r)) return this.erreur(l.length ? 'Le calcul des itinéraires n’est pas terminé.' : 'Placez d’abord un circuit : les coureurs simulés le suivent.');
    this.coureurs = this.coureurs.filter(c => !c.simule);
    simuler(l).forEach(r => this.ajouter(r)); this.erreur(''); this.changer(); this.jouer(true);
  }
  ajouter({ nom, pts, simule = false }) {
    const prises = this.coureurs.map(c => c.couleur);
    this.coureurs.push({ nom, simule, trace: new Trace(pts), visible: true, couleur: COULEURS.find(c => !prises.includes(c)) || AUTRE });
  }

  // À appeler quand le circuit ou la liste des coureurs change
  changer() {
    const p = this.postes();
    for (const c of this.coureurs) c.passages = c.trace.passages(p);
    this.choisi = Math.max(0, Math.min(this.choisi, this.coureurs.length - 1));
    this.scene.definir(this.coureurs); this.caler();
  }
  caler() {
    const l = this.coureurs, a = this.actif(), sel = $('t-calage'), min = Math.min(...l.map(c => c.trace.debut));
    sel.querySelector('[value=poste]').disabled = this.postes().length < 2;
    if (sel.selectedOptions[0].disabled) sel.value = 'depart';
    const mode = sel.value;
    for (const c of l) c.decal = mode === 'reel' ? (min - c.trace.debut) / 1000 : mode === 'depart' ? c.passages[0] ?? 0 : c.passages[a - 1];
    this.origine = mode === 'reel' && l.length ? min : null;
    const fins = l.filter(c => c.decal !== null).map(c => (mode === 'poste' && c.passages[a] !== null ? c.passages[a] : c.trace.n - 1) - c.decal);
    this.duree = Math.max(0, ...fins) + (mode === 'poste' && fins.length ? 5 : 0);
    this.t = Math.min(this.t, this.duree); $('t-barre').max = Math.ceil(this.duree);
    this.sale = true; this.afficher();
  }
  surLeg() { if ($('t-calage').value === 'poste') { this.t = 0; this.caler(); } else this.afficher(); }
  onglet(v) { this.actifOnglet = v; if (!v) { this.jouer(false); this.filmer('libre'); } this.scene.groupe.visible = v; this.sale = true; $('temps').hidden = !v || !this.coureurs.length; }

  jouer(v) { this.lecture = v && this.duree > 0; $('t-jouer').textContent = this.lecture ? 'Pause' : 'Lecture'; this.sale = true; }
  filmer(c) { this.scene.camera = c; this.sale = true; document.querySelectorAll('[data-camera]').forEach(b => b.setAttribute('aria-pressed', b.dataset.camera === c)); }

  image(dt) {
    if (!this.actifOnglet || !this.coureurs.length) return;
    if (this.lecture) { this.t += dt * +$('t-vitesse').value; if (this.t >= this.duree) { this.t = this.duree; this.jouer(false); } this.sale = true; }
    // Les personnages gardent une taille lisible : ils changent aussi quand la caméra bouge
    const cam = this.vue.camera.position, bouge = !this.camAvant || cam.distanceToSquared(this.camAvant) > 1e-4;
    if (!this.sale && !bouge) return;
    this.sale = false;
    this.scene.placer(this.coureurs.map(c => ({ t: this.t + (c.decal ?? 0), visible: c.visible && c.decal !== null })), +$('t-queue').value, this.choisi, dt);
    this.camAvant = cam.clone();
    $('t-barre').value = this.t; const h = this.origine === null ? this.temps(this.t) : new Date(this.origine + this.t * 1000).toLocaleTimeString('fr-FR');
    if ($('t-heure').textContent !== h) { $('t-heure').textContent = h; $('t-barre').setAttribute('aria-valuetext', h); }
  }

  afficher() {
    const l = this.coureurs, p = this.postes(), a = this.actif(), { html, temps, metres } = this;
    $('temps').hidden = !this.actifOnglet || !l.length;
    if (!l.length) { $('coureurs').innerHTML = '<p class="vide">Ajoutez les traces GPX des coureurs (export d’une montre ou d’une application) : ils se rejouent ensemble sur le terrain. Les fichiers restent sur cet appareil.</p>'; return; }
    const lignes = l.map((c, i) => {
      const g = c.passages, leg = a > 0 && g[a] != null && g[a - 1] != null ? g[a] - g[a - 1] : null;
      return { c, i, leg, total: a > 0 && g[a] != null && g[0] != null ? g[a] - g[0] : null, dist: leg !== null ? c.trace.distance(g[a - 1], g[a]) : null };
    }).sort((u, v) => (u.leg ?? 1e9) - (v.leg ?? 1e9) || u.i - v.i);
    const best = Math.min(...lignes.map(v => v.leg ?? Infinity)), bestT = Math.min(...lignes.map(v => v.total ?? Infinity)), ecart = (v, b) => (v > b ? `<small>+${temps(v - b)}</small>` : '');
    let t = '';
    if (p.length > 1) t += `<div class="nav-leg"><button class="btn" data-pas="-1" aria-label="Interposte précédent"${a <= 1 ? ' disabled' : ''}>←</button><strong>${this.nomPoste(a - 1)} → ${this.nomPoste(a)}</strong><button class="btn" data-pas="1" aria-label="Interposte suivant"${a >= p.length - 1 ? ' disabled' : ''}>→</button></div>`;
    t += `<table><thead><tr><th scope="col">Coureur</th><th scope="col">Interposte</th><th scope="col">Depuis le départ</th><th><span class="cache">Actions</span></th></tr></thead><tbody>`;
    for (const { c, i, leg, total, dist } of lignes) t += `<tr class="${i === this.choisi ? 'choisi' : ''}${c.visible ? '' : ' masque'}"><td><button class="qui" data-qui="${i}" aria-pressed="${i === this.choisi}"><i style="--c:${c.couleur}"></i><span>${html(c.nom)}</span></button></td><td>${leg === null ? '—' : `${temps(leg)} ${ecart(leg, best)}<small>${metres(dist)}</small>`}</td><td>${total === null ? '—' : `${temps(total)} ${ecart(total, bestT)}`}</td><td class="act"><button data-voir="${i}" aria-pressed="${c.visible}">${c.visible ? 'Masquer' : 'Afficher'}</button><button data-oter="${i}" aria-label="Retirer ${html(c.nom)}">Retirer</button></td></tr>`;
    t += '</tbody></table>';
    if (l.some(c => c.simule)) t += '<p class="note simu">Les coureurs « Simulé » sont fabriqués à partir des itinéraires calculés : ce ne sont pas de vraies traces.</p>';
    if (p.length > 1 && l.some(c => c.passages.includes(null))) t += '<p class="note simu">Un tiret signale un poste où la trace ne passe pas à moins de 35 m.</p>';
    $('coureurs').innerHTML = t;
  }
  clic(e) {
    const b = e.target.closest('button'); if (!b) return;
    const { pas, qui, voir, oter } = b.dataset;
    if (pas) this.choisirLeg(this.actif() + +pas);
    if (qui) { this.choisi = +qui; this.sale = true; this.afficher(); }
    if (voir) { const c = this.coureurs[+voir]; c.visible = !c.visible; this.sale = true; this.afficher(); }
    if (oter) { this.coureurs.splice(+oter, 1); if (+oter < this.choisi) this.choisi--; if (!this.coureurs.length) { this.jouer(false); this.filmer('libre'); } this.changer(); }
    const s = pas ? `[data-pas="${pas}"]` : qui ? `[data-qui="${qui}"]` : voir ? `[data-voir="${voir}"]` : null;
    if (s) $('coureurs').querySelector(s)?.focus({ preventScroll: true });
  }
}
