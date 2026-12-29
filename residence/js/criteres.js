// Les critères : une note de 0 à 100 par commune et par critère, puis une moyenne pondérée.
import { etat, somme } from './etat.js';

const borne = x => Math.max(0, Math.min(100, x));
const lin = (x, zero, cent) => borne((x - zero) / (cent - zero) * 100);
const log = (n, plein) => borne(Math.log1p(n || 0) / Math.log1p(plein) * 100);

export const CRITERES = [
  { id: 'trajet', nom: 'Trajet idéal', poids: 3, aide: 'Note maximale dans votre plage idéale, puis elle baisse.',
    note: c => { const [a, b] = etat.ideal; return c.min < a ? borne(100 - (a - c.min) / 45 * 100) : c.min > b ? borne(100 - (c.min - b) / 30 * 100) : 100; } },
  { id: 'riviere', nom: 'Petite rivière', poids: 5, aide: "Ruisseaux et petites rivières permanents (moins de 15 m) autour du village et dans la commune, maisons vendues au bord de l'eau, assèchement en été.",
    note: c => { const e = c.eau; const dens = lin(e.dens, 0, 1.5);
      const part = e.part == null ? dens : lin(e.part, 0, 6);
      return (0.4 * lin(e.kmv, 0, 6) + 0.25 * part + 0.2 * dens + 0.15 * lin(e.dv, 900, 100)) * (1 - 0.5 * (e.asec || 0) / 100); } },
  { id: 'prix', nom: 'Prix des maisons', poids: 3, aide: '100 à 1 500 €/m² ou moins, 0 à 5 000 €/m².', note: c => lin(c.prix.m2, 5000, 1500) },
  { id: 'soleil', nom: 'Ensoleillement', poids: 3, aide: "Heures de soleil par an et soleil direct possible au village en plein hiver, montagnes comprises.",
    note: c => 0.6 * lin(somme(c.cli.sol), 2200, 2950) + 0.4 * lin(c.sol[0], 4, 8.5) },
  { id: 'ete', nom: 'Étés respirables', poids: 2, aide: 'Nombre de jours à 30 °C ou plus.', note: c => lin(c.cli.j30, 75, 10) },
  { id: 'hiver', nom: 'Hivers doux', poids: 1, aide: 'Nombre de jours de gel.', note: c => lin(c.cli.gel, 130, 10) },
  { id: 'pluie', nom: 'Peu de jours de pluie', poids: 1, aide: 'Jours avec au moins 1 mm.', note: c => lin(c.cli.jp, 115, 55) },
  { id: 'nature', nom: 'Nature préservée', poids: 3, aide: 'Part de la commune en zone protégée ou inventoriée, appartenance à un parc.',
    note: c => borne(0.7 * (c.nat.part || 0) + (c.nat.pnr || c.nat.pn || c.nat.pna ? 35 : 0)) },
  { id: 'anim', nom: 'Animations', poids: 3, aide: 'Marchés, fêtes, festivals, restaurants, cinéma et lieux culturels.',
    note: c => { const v = c.vie; return borne(0.22 * log(v.n_marches, 3) + 0.2 * log(v.n_fetes, 15) + 0.2 * log(v.n_fest, 5) + 0.22 * log(v.resto, 25) + 0.16 * log((v.cult || 0) + 2 * (v.cine || 0), 8)); } },
  { id: 'services', nom: 'Commerces et santé', poids: 3, aide: 'Boulangerie, épicerie, médecin, pharmacie, distance aux urgences.',
    note: c => { const v = c.vie; return (v.boul ? 25 : 0) + (v.super ? 22 : v.epi ? 15 : 0) + (v.med ? 23 : 0) + (v.pharma ? 15 : 0) + 0.15 * lin(v.urg, 45, 10); } },
  { id: 'risques', nom: 'Peu de risques', poids: 2, aide: "Inondations reconnues catastrophe naturelle depuis 1995, feu de forêt, industrie. À vérifier terrain par terrain.",
    note: c => borne(100 - Math.min(60, c.ris.ino * 8) - (c.ris.r.includes('feu') ? 12 : 0) - (c.ris.r.includes('nuc') || c.ris.r.includes('ind') ? 13 : 0) - Math.min(15, c.ris.sec * 2)) },
];

export function noter() {
  for (const cr of CRITERES) etat.poids[cr.id] ??= cr.poids;
  const total = somme(CRITERES.map(cr => etat.poids[cr.id])) || 1;
  for (const k of etat.codes) {
    const c = etat.communes[k];
    c.notes = {};
    let s = 0;
    for (const cr of CRITERES) { const n = c.notes[cr.id] = Math.round(cr.note(c)); s += n * etat.poids[cr.id]; }
    c.score = Math.round(s / total);
  }
}

export const estParc = c => !!(c.nat.pnr || c.nat.pn || c.nat.pna);
export function passe(c) {
  const f = etat.filtres;
  return c.min >= f.tmin && c.min <= f.tmax && c.prix.m2 <= (f.prix >= 8000 ? Infinity : f.prix)
    && (!f.riv || c.eau.kmv >= 1.5) && (!f.boul || c.vie.boul) && (!f.med || c.vie.med)
    && (!f.marche || c.vie.n_marches) && (!f.parc || estParc(c)) && (!f.frais || c.cli.j30 < 45);
}

// Mesures affichables sur la carte et utilisables pour trier. sens : -1 si « moins » est mieux.
export const MESURES = {
  score: { nom: 'Note globale', val: c => c.score, unite: '/100', sens: 1 },
  prix: { nom: 'Prix des maisons', val: c => c.prix.m2, unite: '€/m²', sens: -1 },
  trajet: { nom: 'Temps de trajet', val: c => c.min, unite: 'min', sens: -1 },
  riviere: { nom: 'Petites rivières au village', val: c => c.eau.kmv, unite: 'km', sens: 1, d: 1 },
  soleil: { nom: 'Ensoleillement', val: c => somme(c.cli.sol), unite: 'h/an', sens: 1 },
  hiver: { nom: 'Soleil direct le 21 décembre', val: c => c.sol[0], unite: 'h', sens: 1, d: 1 },
  chaud: { nom: 'Jours à 30 °C et plus', val: c => c.cli.j30, unite: 'j/an', sens: -1 },
  gel: { nom: 'Jours de gel', val: c => c.cli.gel, unite: 'j/an', sens: -1 },
  pluie: { nom: 'Pluie', val: c => somme(c.cli.rr), unite: 'mm/an', sens: -1 },
  nature: { nom: 'Espaces naturels', val: c => c.nat.part || 0, unite: '%', sens: 1 },
  anim: { nom: 'Animations', val: c => c.notes.anim, unite: '/100', sens: 1 },
  rs: { nom: 'Résidences secondaires', val: c => c.vie.rs ?? 0, unite: '%', sens: 1 },
};
