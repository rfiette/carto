// Ce que chaque symbole ISOM 2017-2 veut dire pour la course (le code est la partie entière du symbole).

export const CL = {
  HORS: 0, PISTE: 1, CHEMIN: 2, SENTIER: 3, LAYON: 4, OUVERT: 5, SEMI: 6, FORET: 7,
  VERT1: 8, VERT2: 9, VERT3: 10, CULTURE: 11, FALAISE: 12, OBSTACLE: 13, INTERDIT: 14, EAU: 15,
};

// Vitesse par rapport à la vitesse sur piste plate (1 = aussi vite ; 0 = infranchissable)
export const VITESSES = {
  [CL.HORS]: 0, [CL.PISTE]: 1, [CL.CHEMIN]: 0.97, [CL.SENTIER]: 0.9, [CL.LAYON]: 0.82,
  [CL.OUVERT]: 0.88, [CL.SEMI]: 0.74, [CL.FORET]: 0.76,
  [CL.VERT1]: 0.52, [CL.VERT2]: 0.28, [CL.VERT3]: 0.1, [CL.CULTURE]: 0.5,
  [CL.FALAISE]: 0.06, [CL.OBSTACLE]: 0.2, [CL.INTERDIT]: 0, [CL.EAU]: 0.35,
};
export const estChemin = c => c >= CL.PISTE && c <= CL.LAYON;

// Surfaces, dans l'ordre où elles se recouvrent
export const SURFACES = [
  [401, CL.OUVERT], [402, CL.OUVERT], [403, CL.SEMI], [404, CL.SEMI], [405, CL.FORET],
  [413, CL.SEMI], [414, CL.CULTURE], [412, CL.CULTURE],
  [406, CL.VERT1], [408, CL.VERT2], [410, CL.VERT3], [411, CL.VERT3],
  [308, CL.EAU], [310, CL.EAU], [302, CL.EAU], [501, CL.PISTE],
];
// Sols qui ralentissent sans changer de classe (surface, ou petit disque autour d'un point : rayon en m)
export const RALENTIT = { 113: [0.8, 6], 114: [0.6, 8], 208: [0.55, 8], 209: [0.4, 6], 210: [0.85, 5], 211: [0.65, 6], 212: [0.45, 6], 213: [0.8, 6], 407: [0.8, 0], 409: [0.5, 0] };
// Lignes gênantes
export const LIGNES = {
  104: CL.OBSTACLE, 107: CL.OBSTACLE, 202: CL.FALAISE, 203: CL.OBSTACLE, 201: CL.INTERDIT, 304: CL.EAU,
  513: CL.OBSTACLE, 516: CL.OBSTACLE, 515: CL.INTERDIT, 518: CL.INTERDIT, 708: CL.INTERDIT,
};
export const SURFACES_INTERDITES = [201, 206, 301, 307, 520, 521, 522, 709];
export const POINTS_INTERDITS = { 201: 3, 205: 3, 206: 4 };
export const POINTS_GENANTS = { 202: [CL.FALAISE, 3], 204: [CL.OBSTACLE, 2], 207: [CL.OBSTACLE, 3.5] };
// Chemins : classe, largeur réelle approximative (m)
export const CHEMINS = {
  502: [CL.PISTE, 6], 503: [CL.PISTE, 4.5], 504: [CL.PISTE, 3.5], 505: [CL.CHEMIN, 2], 506: [CL.CHEMIN, 1.2],
  507: [CL.SENTIER, 1], 508: [CL.LAYON, 1.6], 532: [CL.CHEMIN, 2],
};
// Repères purement graphiques (nord, cadre, circuit…) : ils ne définissent pas l'étendue de la carte
export const estTerrain = code => code >= 101 && code < 600;
