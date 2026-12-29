// Données, réglages de l'utilisateur et petites fonctions communes.
export const etat = {
  communes: {}, codes: [], ref: null, meta: {},
  filtres: { nom: '', tmin: 90, tmax: 150, prix: 4000, riv: true, boul: false, med: false, marche: false, parc: false, frais: false },
  poids: {}, tri: 'score', couleur: 'score', choisi: null,
  favoris: {}, parcelles: {}, ideal: [90, 150],
};
export const REF = '13041';           // Gardanne, pour les comparaisons
const CLE = 'residence-v1';

export function charger() {
  try {
    const s = JSON.parse(localStorage.getItem(CLE) || '{}');
    for (const k of ['filtres', 'poids', 'favoris', 'parcelles']) if (s[k]) Object.assign(etat[k], s[k]);
    if (s.ideal) etat.ideal = s.ideal;
    etat.filtres.nom = '';
  } catch { /* stockage illisible : on repart de zéro */ }
}
export function sauver() {
  const { filtres, poids, favoris, parcelles, ideal } = etat;
  try { localStorage.setItem(CLE, JSON.stringify({ filtres, poids, favoris, parcelles, ideal })); }
  catch { message("Le navigateur refuse d'enregistrer : exportez vos favoris dans un fichier."); }
}

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const nb = (n, d = 0) => n == null || Number.isNaN(n) ? '–' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d }).replace(/\u202f/g, '\u00a0');
export const euros = n => n == null ? '–' : nb(n) + ' €';
export const duree = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')}`;
export const heures = h => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`;
export const somme = a => a.reduce((x, y) => x + y, 0);
export const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const sansAccent = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const pluriel = (n, un, des = un + 's') => `${nb(n)} ${n > 1 ? des : un}`;

let minuteur;
export function message(txt, ms = 5000) {
  const m = $('#message');
  m.textContent = txt; m.hidden = !txt;
  clearTimeout(minuteur);
  if (txt && ms) minuteur = setTimeout(() => { m.hidden = true; }, ms);
}
export async function json(url, opt) {
  const r = await fetch(url, { signal: AbortSignal.timeout(25000), ...opt });
  if (!r.ok) throw new Error(`${r.status} ${new URL(url, location).host}`);
  return r.json();
}
export const DEPS = { '04': 'Alpes-de-Haute-Provence', '05': 'Hautes-Alpes', '06': 'Alpes-Maritimes', '07': 'Ardèche', 11: 'Aude', 12: 'Aveyron', 13: 'Bouches-du-Rhône', 26: 'Drôme', 30: 'Gard', 34: 'Hérault', 38: 'Isère', 48: 'Lozère', 83: 'Var', 84: 'Vaucluse' };
