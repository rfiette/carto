// Modèle de la carte : objets (immuables), métadonnées, annuler / rétablir.
// Un objet : {id, sym, type:'point'|'ligne'|'surface'|'texte', pts:[[x,y]...], trous?, ferme?, rot?, texte?}
// Coordonnées en mètres dans le système de la carte (Lambert-93 par défaut).

import { SYMBOLE } from './symboles.js?v=1';
import { boite } from './geo.js?v=1';

const MAX_HISTORIQUE = 200;

export class Carte extends EventTarget {
  constructor() {
    super();
    this.reinitialiser();
  }

  reinitialiser(meta = {}) {
    this.meta = {
      nom: 'Nouvelle carte', crs: 'EPSG:2154', echelle: 10000, facteur: null,
      equidistance: 5, declinaison: 0, ...meta,
    };
    this.liste = [];               // ordre de dessin
    this.parId = new Map();
    this.prochainId = 1;
    this.historique = []; this.futur = [];
    this.version = 0;              // incrémenté à chaque modification
    this.signaler('reinit');
  }

  signaler(type, detail = {}) { this.version++; this.dispatchEvent(new CustomEvent(type, { detail })); this.dispatchEvent(new CustomEvent('change', { detail: { type, ...detail } })); }

  get facteur() { return this.meta.facteur || (this.meta.echelle >= 15000 ? 1 : 1.5); }
  /** Mètres terrain pour 1 mm de symbole (agrandissement compris). */
  get mParMm() { return this.meta.echelle / 1000 * this.facteur; }

  get(id) { return this.parId.get(id); }

  /** Normalise un objet : type déduit du symbole, coordonnées arrondies au cm. */
  normaliser(o) {
    const sym = SYMBOLE[o.sym];
    const type = sym ? sym.type : o.type;
    const r = p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
    const n = { id: o.id, sym: o.sym, type, pts: o.pts.map(r) };
    if (type === 'surface' && o.trous?.length) n.trous = o.trous.map(t => t.map(r));
    if (type === 'ligne' && (o.ferme || o.type === 'surface')) n.ferme = true;
    if ((type === 'point' || type === 'texte') && o.rot) n.rot = o.rot;
    if (type === 'texte') n.texte = o.texte ?? '';
    if (o.auto) n.auto = o.auto;
    if (type !== 'point' && type !== 'texte' && n.pts.length < 2) return null;
    if (type === 'surface' && n.pts.length < 3) return null;
    return Object.freeze(n);
  }

  /**
   * Modification groupée (une entrée d'historique).
   * ajouter : objets sans id ; supprimer : ids ; remplacer : objets complets (même id).
   * Renvoie les objets ajoutés.
   */
  modifier(label, { ajouter = [], supprimer = [], remplacer = [] }) {
    const avant = [], apres = [], ajoutes = [];
    // suppressions : on garde la position pour que « annuler » remette l'objet à sa place
    const asup = new Set(supprimer.filter(id => this.parId.has(id)));
    if (asup.size) this.liste.forEach((o, index) => {
      if (asup.has(o.id)) { avant.push({ obj: o, index }); apres.push({ id: o.id, absent: true }); }
    });
    for (const o of remplacer) {
      const ancien = this.parId.get(o.id); if (!ancien || asup.has(o.id)) continue;
      // un objet modifié à la main n'est plus « généré » (il ne sera pas remplacé par un nouveau calcul)
      const n = this.normaliser({ ...o, auto: undefined }); if (!n) continue;
      avant.push(ancien); apres.push(n);
    }
    for (const o of ajouter) {
      const n = this.normaliser({ ...o, id: this.prochainId++ }); if (!n) continue;
      avant.push({ id: n.id, absent: true }); apres.push(n); ajoutes.push(n);
    }
    if (!avant.length) return ajoutes;
    this._appliquer(apres);
    this.historique.push({ label, avant, apres });
    if (this.historique.length > MAX_HISTORIQUE) this.historique.shift();
    this.futur = [];
    this.signaler('objets', { label });
    return ajoutes;
  }

  /**
   * Applique des états en une passe : {id, absent} retire, {obj, index} réinsère à sa place,
   * un objet remplace celui de même id (ou s'ajoute à la fin).
   */
  _appliquer(etats) {
    const retirer = new Set(), changer = new Map(), inserer = [];
    for (const e of etats) {
      if (e.absent) retirer.add(e.id);
      else if (e.obj) inserer.push(e);
      else if (this.parId.has(e.id)) changer.set(e.id, e);
      else inserer.push({ obj: e, index: Number.MAX_SAFE_INTEGER });
    }
    let l = this.liste;
    if (retirer.size || changer.size) {
      l = [];
      for (const o of this.liste) {
        if (retirer.has(o.id)) { this.parId.delete(o.id); continue; }
        const n = changer.get(o.id);
        if (n) { this.parId.set(n.id, n); l.push(n); } else l.push(o);
      }
    }
    if (inserer.length) {
      inserer.sort((a, b) => a.index - b.index);
      const r = []; let j = 0;
      for (const { obj, index } of inserer) {
        while (r.length < index && j < l.length) r.push(l[j++]);
        r.push(obj); this.parId.set(obj.id, obj);
        if (obj.id >= this.prochainId) this.prochainId = obj.id + 1;
      }
      while (j < l.length) r.push(l[j++]);
      l = r;
    }
    this.liste = l;
  }

  annuler() {
    const h = this.historique.pop(); if (!h) return null;
    this._appliquer(h.avant); this.futur.push(h);
    this.signaler('objets', { label: h.label, annulation: true });
    return h.label;
  }
  retablir() {
    const h = this.futur.pop(); if (!h) return null;
    this._appliquer(h.apres); this.historique.push(h);
    this.signaler('objets', { label: h.label });
    return h.label;
  }

  /** Suppression rapide de nombreux objets (ex. remplacer un import) — dans l'historique. */
  supprimerSi(label, test) {
    const ids = this.liste.filter(test).map(o => o.id);
    if (ids.length) this.modifier(label, { supprimer: ids });
    return ids.length;
  }

  emprise() {
    if (!this.liste.length) return null;
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const o of this.liste) {
      const c = boite(o.pts);
      b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])];
    }
    return b;
  }

  versJSON() {
    return { format: 'carto-editeur', version: 1, meta: this.meta, objets: this.liste.map(({ id, ...o }) => o) };
  }

  depuisJSON(j) {
    if (j.format !== 'carto-editeur') throw new Error('Ce fichier n\'est pas une carte de l\'éditeur.');
    this.reinitialiser(j.meta);
    for (const o of j.objets || []) {
      if (!SYMBOLE[o.sym]) continue;
      const n = this.normaliser({ ...o, id: this.prochainId++ });
      if (n) { this.liste.push(n); this.parId.set(n.id, n); }
    }
    this.signaler('objets', { label: 'Ouverture' });
  }

  definirMeta(m) { Object.assign(this.meta, m); this.signaler('meta'); }
}
