// Jeu de symboles ISOM 2017-2 (dimensions de la norme, en mm à l'échelle 1:15 000).
// À 1:10 000 les symboles sont agrandis de 150 % (voir facteurSymboles).
//
// Couleurs : rangées du DESSUS vers le DESSOUS (ordre d'impression, comme OCAD / OOMapper).
// Un objet est dessiné couleur par couleur : une route (brun 50 %) passe ainsi sous les
// courbes (brun 100 %) et au-dessus de la végétation, quel que soit l'ordre de dessin.
//
// Éléments d'un symbole (coordonnées locales en mm, x vers la droite / le long de la ligne,
// y vers le haut / à gauche de la ligne) :
//   ligne   : trait {c, l, tirets:[trait, blanc], decal, bout}
//             motifs {pas, fin, extremites, el:[éléments ponctuels]}  (dents, piquets, points…)
//             sommets {el:[…]}                                      (pylônes aux sommets)
//   surface : aplat {c} · hachures {c, l, pas, angle} · semis {pas, pasLigne, angle, el:[…]}
//             bord {c, l, tirets}
//   point   : disque {c, r, x, y} · cercle {c, r, l} · ellipse {c, rx, ry}
//             segment {c, l, pts} · poly {c, pts} · arc {c, l, r, a0, a1, x, y}
//   texte   : {c, taille}

const cmjn = (c, m, j, n) => {
  const r = Math.round(255 * (1 - c) * (1 - n));
  const g = Math.round(255 * (1 - m) * (1 - n));
  const b = Math.round(255 * (1 - j) * (1 - n));
  return `rgb(${r},${g},${b})`;
};

export const COULEURS = [
  { id: 'violet',       nom: 'Violet (tracés)',             rgb: cmjn(.35, .85, 0, 0) },
  { id: 'noir',         nom: 'Noir 100 %',                  rgb: cmjn(0, 0, 0, 1) },
  { id: 'vert',         nom: 'Vert 100 % (points)',         rgb: cmjn(.76, 0, .91, 0) },
  { id: 'blancRail',    nom: 'Blanc (voie ferrée)',         rgb: '#ffffff' },
  { id: 'bleu',         nom: 'Bleu 100 %',                  rgb: cmjn(1, 0, 0, 0) },
  { id: 'brun',         nom: 'Brun 100 %',                  rgb: cmjn(0, .56, 1, .18) },
  { id: 'noirBas',      nom: 'Noir sous les bruns',         rgb: cmjn(0, 0, 0, 1) },
  { id: 'gris20',       nom: 'Noir 20 %',                   rgb: cmjn(0, 0, 0, .2) },
  { id: 'brun50h',      nom: 'Brun 50 % (routes)',          rgb: cmjn(0, .28, .5, .09) },
  { id: 'noirSousB50h', nom: 'Noir sous brun 50 % (routes)', rgb: cmjn(0, 0, 0, 1) },
  { id: 'brun50b',      nom: 'Brun 50 % (zones dures)',     rgb: cmjn(0, .28, .5, .09) },
  { id: 'noirSousB50b', nom: 'Noir sous brun 50 % (zones)', rgb: cmjn(0, 0, 0, 1) },
  { id: 'bleuS',        nom: 'Bleu 100 % (surfaces)',       rgb: cmjn(1, 0, 0, 0) },
  { id: 'bleu70',       nom: 'Bleu 70 %',                   rgb: cmjn(.7, 0, 0, 0) },
  { id: 'bleu50',       nom: 'Bleu 50 %',                   rgb: cmjn(.5, 0, 0, 0) },
  { id: 'blancVert',    nom: 'Blanc sur vert',              rgb: '#ffffff' },
  { id: 'olive',        nom: 'Jaune 100 % / vert 50 %',     rgb: cmjn(.38, .27, .886, 0) },
  { id: 'gris25',       nom: 'Noir 25 % (gris)',            rgb: cmjn(0, 0, 0, .25) },
  { id: 'vertS',        nom: 'Vert 100 % (surfaces)',       rgb: cmjn(.76, 0, .91, 0) },
  { id: 'vert60',       nom: 'Vert 60 %',                   rgb: cmjn(.456, 0, .546, 0) },
  { id: 'vert30',       nom: 'Vert 30 %',                   rgb: cmjn(.228, 0, .273, 0) },
  { id: 'vertSB',       nom: 'Vert 100 % (sous-bois)',      rgb: cmjn(.76, 0, .91, 0) },
  { id: 'blancJaune',   nom: 'Blanc sur jaune',             rgb: '#ffffff' },
  { id: 'noirTerrain',  nom: 'Noir (terrain découvert)',    rgb: cmjn(0, 0, 0, 1) },
  { id: 'jaune',        nom: 'Jaune 100 %',                 rgb: cmjn(0, .27, .79, 0) },
  { id: 'jaune50',      nom: 'Jaune 50 %',                  rgb: cmjn(0, .135, .395, 0) },
];
export const COULEUR = Object.fromEntries(COULEURS.map((c, i) => [c.id, { ...c, rang: i }]));

// Raccourcis pour les éléments
const T = (c, l, o = {}) => ({ t: 'trait', c, l, ...o });
const D = (c, r, x = 0, y = 0) => ({ t: 'disque', c, r, x, y });
const S = (c, l, pts, o = {}) => ({ t: 'segment', c, l, pts, ...o });
const P = (c, pts) => ({ t: 'poly', c, pts });
const Cr = (c, r, l) => ({ t: 'cercle', c, r, l });
const pts = s => s.trim().split(/\s*;\s*/).filter(Boolean).map(p => p.split(/\s+/).map(Number).map(v => v / 1000));
// Coordonnées OOMapper (y vers le bas, 1/1000 mm) → mm, y vers le haut
const oom = s => pts(s).map(([x, y]) => [x, -y]);
const dots = (c, r, s) => oom(s).map(([x, y]) => D(c, r, x, y));

const VE = (c, l = 0.18) => P(c, oom('154 -302;350 -302;0 489;-350 -302;-154 -302;0 50')); // V (trou, dépression rocheuse)

export const SYMBOLES = [
  // ── Relief ─────────────────────────────────────────────────────────────
  { code: '101', nom: 'Courbe de niveau', type: 'ligne', el: [T('brun', .14)] },
  { code: '101.1', nom: 'Tiret de pente (courbe)', type: 'point', el: [S('brun', .14, [[0, 0], [0, -.47]])] },
  { code: '102', nom: 'Courbe maîtresse', type: 'ligne', el: [T('brun', .25)] },
  { code: '102.1', nom: 'Cote de courbe', type: 'texte', c: 'brun', taille: 1.5 },
  { code: '103', nom: 'Courbe intercalaire', type: 'ligne', el: [T('brun', .10, { tirets: [2.0, .2] })] },
  { code: '104', nom: 'Talus', type: 'ligne', el: [T('brun', .18), { t: 'motifs', pas: .5, fin: .57, extremites: true, el: [S('brun', .14, [[0, 0], [0, -.49]])] }] },
  { code: '105', nom: 'Levée de terre', type: 'ligne', el: [T('brun', .18), { t: 'motifs', pas: 2, fin: 1, el: [D('brun', .225)] }] },
  { code: '106', nom: 'Levée de terre ruinée', type: 'ligne', el: [T('brun', .18, { tirets: [1.0, .5] })] },
  { code: '107', nom: 'Ravine', type: 'ligne', el: [T('brun', .25)] },
  { code: '108', nom: 'Petite ravine', type: 'ligne', el: [{ t: 'motifs', pas: .5, fin: .25, el: [D('brun', .125)] }] },
  { code: '109', nom: 'Butte', type: 'point', el: [D('brun', .25)] },
  { code: '110', nom: 'Butte allongée', type: 'point', el: [{ t: 'ellipse', c: 'brun', rx: .2, ry: .4 }] },
  { code: '111', nom: 'Dépression', type: 'point', el: [{ t: 'arc', c: 'brun', l: .18, r: .31, a0: 180, a1: 360, x: 0, y: .203 }] },
  { code: '112', nom: 'Trou', type: 'point', el: [VE('brun')] },
  { code: '113', nom: 'Terrain accidenté', type: 'surface', el: [{ t: 'semis', pas: 1, pasLigne: 1, angle: 0, el: dots('brun', .1, '-170 -540;-750 -620;-140 -1030;-580 -1150').map(d => ({ ...d, x: d.x + .5, y: d.y - .9 })) }] },
  { code: '114', nom: 'Terrain très accidenté', type: 'surface', el: [{ t: 'semis', pas: 1, pasLigne: 1, angle: 0, el: dots('brun', .1, '-120 -100;-480 -160;-360 210;320 -360;-300 -380;0 260;190 -20;30 -470;330 300') }] },
  { code: '115', nom: 'Élément de relief remarquable', type: 'point', el: [S('brun', .18, oom('-294 170;294 170;0 -340;-294 170'), { ferme: true })] },
  // ── Rochers ───────────────────────────────────────────────────────────
  { code: '201', nom: 'Falaise infranchissable', type: 'ligne', el: [T('noir', .35), { t: 'motifs', pas: .5, fin: .56, extremites: true, el: [S('noir', .12, [[0, 0], [0, -.575]])] }] },
  { code: '202', nom: 'Falaise', type: 'ligne', el: [T('noir', .25)] },
  { code: '202.2', nom: 'Falaise avec dents', type: 'ligne', el: [T('noir', .25), { t: 'motifs', pas: .5, fin: .56, extremites: true, el: [S('noir', .12, [[0, 0], [0, -.5]])] }] },
  { code: '203.1', nom: 'Trou rocheux / grotte', type: 'point', el: [VE('noir')] },
  { code: '204', nom: 'Rocher', type: 'point', el: [D('noir', .2)] },
  { code: '205', nom: 'Gros rocher', type: 'point', el: [D('noir', .3)] },
  { code: '206', nom: 'Rocher géant', type: 'surface', el: [{ t: 'aplat', c: 'noir' }] },
  { code: '207', nom: 'Groupe de rochers', type: 'point', el: [P('noir', oom('-400 231;400 231;0 -462'))] },
  { code: '208', nom: 'Champ de blocs', type: 'surface', el: [{ t: 'semis', pas: 3, pasLigne: 3.33, angle: 0, el: [P('noir', oom('-780 -1410;-310 -1230;-660 -1950')), P('noir', oom('1410 -710;890 -720;1460 -160')), P('noir', oom('730 770;240 900;940 1290'))] }] },
  { code: '209', nom: 'Champ de blocs dense', type: 'surface', el: [{ t: 'semis', pas: 2, pasLigne: 2, angle: 0, el: ['-540 30;-320 490;-60 -270', '710 810;650 300;160 930', '640 -1050;460 -580;1190 -920', '-520 660;-640 160;-1040 860', '-150 -860;-610 -1080;-320 -330', '1030 -130;580 -380;800 390'].map(s => P('noir', oom(s))) }] },
  { code: '210', nom: 'Sol pierreux, course ralentie', type: 'surface', el: [{ t: 'semis', pas: 2, pasLigne: 1, angle: 0, el: dots('noir', .1, '-330 -180;200 -380;-220 330;330 100') }] },
  { code: '211', nom: 'Sol pierreux, marche', type: 'surface', el: [{ t: 'semis', pas: 1, pasLigne: 1, angle: 0, el: dots('noir', .1, '-380 -70;350 450;-140 -310;190 140;-40 340;-380 300;260 -190') }] },
  { code: '212', nom: 'Sol pierreux, lutte', type: 'surface', el: [{ t: 'semis', pas: 1, pasLigne: 1, angle: 0, el: dots('noir', .1, '170 -10;410 -80;160 350;-60 -320;-150 -30;-220 440;260 -340;-40 180;510 400;-350 -280;-340 120;370 160') }] },
  { code: '213', nom: 'Sol sableux', type: 'surface', el: [{ t: 'aplat', c: 'jaune50' }, { t: 'semis', pas: .45, pasLigne: .45, angle: 45, el: [D('noirTerrain', .08)] }] },
  { code: '214', nom: 'Roche nue', type: 'surface', el: [{ t: 'aplat', c: 'gris25' }] },
  { code: '215', nom: 'Tranchée', type: 'ligne', el: [T('noir', .1, { decal: .1 }), T('noir', .1, { decal: -.1 })] },
  // ── Eau et marais ─────────────────────────────────────────────────────
  { code: '301', nom: 'Étendue d\'eau infranchissable', type: 'surface', el: [{ t: 'aplat', c: 'bleuS' }, { t: 'bord', c: 'noir', l: .18 }] },
  { code: '301.1', nom: 'Étendue d\'eau infranchissable (sans bord)', type: 'surface', el: [{ t: 'aplat', c: 'bleuS' }] },
  { code: '301.4', nom: 'Berge infranchissable', type: 'ligne', el: [T('noir', .18)] },
  { code: '302', nom: 'Eau peu profonde', type: 'surface', el: [{ t: 'aplat', c: 'bleu50' }, { t: 'bord', c: 'bleu', l: .1 }] },
  { code: '302.3', nom: 'Eau peu profonde, contour tireté', type: 'surface', el: [{ t: 'aplat', c: 'bleu50' }, { t: 'bord', c: 'bleu', l: .1, tirets: [1.25, .25] }] },
  { code: '303', nom: 'Point d\'eau', type: 'point', el: [VE('bleu')] },
  { code: '304', nom: 'Cours d\'eau franchissable', type: 'ligne', el: [T('bleu', .3)] },
  { code: '305', nom: 'Petit cours d\'eau franchissable', type: 'ligne', el: [T('bleu', .18)] },
  { code: '306', nom: 'Fossé / ruisseau temporaire', type: 'ligne', el: [T('bleu', .18, { tirets: [1.25, .25] })] },
  { code: '307', nom: 'Marais infranchissable', type: 'surface', el: [{ t: 'hachures', c: 'bleuS', l: .25, pas: .5, angle: 0 }, { t: 'bord', c: 'noir', l: .18 }] },
  { code: '308', nom: 'Marais', type: 'surface', el: [{ t: 'hachures', c: 'bleuS', l: .1, pas: .3, angle: 0 }] },
  { code: '309', nom: 'Marais étroit', type: 'ligne', el: [{ t: 'motifs', pas: .45, fin: .225, el: [D('bleu', .125)] }] },
  { code: '310', nom: 'Marais peu marqué', type: 'surface', el: [{ t: 'semis', pas: 1.15, pasLigne: .6, angle: 0, el: [S('bleuS', .1, [[-.45, 0], [.45, 0]])], quinconce: true }] },
  { code: '311', nom: 'Puits, fontaine, réservoir', type: 'point', el: [Cr('bleu', .31, .18)] },
  { code: '312', nom: 'Source', type: 'point', el: [{ t: 'arc', c: 'bleu', l: .18, r: .36, a0: 180, a1: 360, x: 0, y: .234 }] },
  { code: '313', nom: 'Élément hydrographique remarquable', type: 'point', el: oom('0 -450;428 -139;265 364;-265 364;-428 -139').map(p => S('bleu', .16, [p, [0, 0]])) },
  // ── Végétation ────────────────────────────────────────────────────────
  { code: '401', nom: 'Terrain découvert', type: 'surface', el: [{ t: 'aplat', c: 'jaune' }] },
  { code: '402', nom: 'Terrain découvert avec arbres épars', type: 'surface', el: [{ t: 'aplat', c: 'jaune' }, { t: 'semis', pas: .7, pasLigne: .7, angle: 45, el: [D('blancJaune', .2)] }] },
  { code: '403', nom: 'Terrain semi-découvert', type: 'surface', el: [{ t: 'aplat', c: 'jaune50' }] },
  { code: '404', nom: 'Terrain semi-découvert avec arbres épars', type: 'surface', el: [{ t: 'aplat', c: 'jaune50' }, { t: 'semis', pas: .8, pasLigne: .8, angle: 45, el: [D('blancJaune', .25)] }] },
  { code: '405', nom: 'Forêt (blanc)', type: 'surface', el: [{ t: 'aplat', c: 'blancVert' }] },
  { code: '406', nom: 'Végétation : course ralentie', type: 'surface', el: [{ t: 'aplat', c: 'vert30' }] },
  { code: '406.1', nom: 'Course ralentie, normale dans un sens', type: 'surface', el: [{ t: 'aplat', c: 'vert30' }, { t: 'hachures', c: 'blancVert', l: .4, pas: 1.5, angle: 90 }] },
  { code: '407', nom: 'Sous-bois : course ralentie', type: 'surface', el: [{ t: 'hachures', c: 'vertSB', l: .12, pas: .84, angle: 90 }] },
  { code: '408', nom: 'Végétation : marche', type: 'surface', el: [{ t: 'aplat', c: 'vert60' }] },
  { code: '408.1', nom: 'Marche, normale dans un sens', type: 'surface', el: [{ t: 'aplat', c: 'vert60' }, { t: 'hachures', c: 'blancVert', l: .4, pas: 1.5, angle: 90 }] },
  { code: '409', nom: 'Sous-bois : marche', type: 'surface', el: [{ t: 'hachures', c: 'vertSB', l: .14, pas: .42, angle: 90 }] },
  { code: '410', nom: 'Végétation : lutte', type: 'surface', el: [{ t: 'aplat', c: 'vertS' }] },
  { code: '410.4', nom: 'Végétation : lutte, largeur minimale (haie)', type: 'ligne', el: [T('vertS', .35)] },
  { code: '412', nom: 'Terrain cultivé', type: 'surface', el: [{ t: 'aplat', c: 'jaune' }, { t: 'semis', pas: .8, pasLigne: .8, angle: 0, el: [D('noirTerrain', .1)] }] },
  { code: '413', nom: 'Verger', type: 'surface', el: [{ t: 'aplat', c: 'jaune' }, { t: 'semis', pas: .8, pasLigne: .8, angle: 0, el: [D('vertSB', .225)] }] },
  { code: '414', nom: 'Vigne', type: 'surface', el: [{ t: 'aplat', c: 'jaune' }, { t: 'semis', pas: 1.9, pasLigne: 1.7, angle: 90, quinconce: true, el: [S('vertSB', .2, [[0, -.65], [0, .65]])] }] },
  { code: '415', nom: 'Limite de culture', type: 'ligne', el: [T('noir', .14)] },
  { code: '416', nom: 'Limite de végétation nette', type: 'ligne', el: [{ t: 'motifs', pas: .45, fin: .225, el: [D('noir', .11)] }] },
  { code: '417', nom: 'Arbre remarquable', type: 'point', el: [D('blancVert', .55), Cr('vert', .36, .18)] },
  { code: '418', nom: 'Buisson ou arbre remarquable', type: 'point', el: [D('vert', .25)] },
  { code: '419', nom: 'Élément de végétation remarquable', type: 'point', el: [S('blancVert', .36, [[-.4, -.4], [.4, .4]]), S('blancVert', .36, [[.4, -.4], [-.4, .4]]), S('vert', .18, [[-.4, -.4], [.4, .4]]), S('vert', .18, [[.4, -.4], [-.4, .4]])] },
  // ── Constructions ─────────────────────────────────────────────────────
  { code: '501', nom: 'Zone revêtue (avec bord)', type: 'surface', el: [{ t: 'aplat', c: 'brun50b' }, { t: 'bord', c: 'noirSousB50h', l: .14 }] },
  { code: '501.1', nom: 'Zone revêtue', type: 'surface', el: [{ t: 'aplat', c: 'brun50h' }] },
  { code: '502', nom: 'Route large', type: 'ligne', el: [T('brun50h', .3), T('noirSousB50b', .14, { decal: .22 }), T('noirSousB50b', .14, { decal: -.22 })] },
  { code: '503', nom: 'Route', type: 'ligne', el: [T('noir', .35)] },
  { code: '504', nom: 'Chemin carrossable', type: 'ligne', el: [T('noir', .35, { tirets: [3.0, .25] })] },
  { code: '505', nom: 'Sentier', type: 'ligne', el: [T('noir', .25, { tirets: [2.0, .25] })] },
  { code: '506', nom: 'Petit sentier', type: 'ligne', el: [T('noir', .18, { tirets: [1.0, .25] })] },
  { code: '507', nom: 'Petit sentier peu distinct', type: 'ligne', el: [T('noir', .18, { tirets: [1.0, .8] })] },
  { code: '508', nom: 'Layon', type: 'ligne', el: [T('noir', .14, { tirets: [2.0, .25] })] },
  { code: '509', nom: 'Voie ferrée', type: 'ligne', el: [T('blancRail', .35), T('noir', .1, { decal: .225 }), T('noir', .1, { decal: -.225 }), T('noir', .35, { tirets: [1.5, 1.0] })] },
  { code: '510', nom: 'Ligne électrique, téléphérique', type: 'ligne', el: [T('noir', .14), { t: 'sommets', el: [S('noir', .14, [[0, -.37], [0, .37]])] }] },
  { code: '511', nom: 'Ligne haute tension', type: 'ligne', el: [T('noir', .14, { decal: .27 }), T('noir', .14, { decal: -.27 }), { t: 'sommets', el: [S('noir', .2, [[0, -.57], [0, .57]])] }] },
  { code: '512', nom: 'Pont / tunnel', type: 'ligne', el: [T('noir', .18), { t: 'bouts', el: [S('noir', .18, [[0, 0], [-.3, .436]])] }] },
  { code: '513', nom: 'Mur', type: 'ligne', el: [T('noir', .14), { t: 'motifs', pas: 2, fin: 1, el: [D('noir', .2)] }] },
  { code: '514', nom: 'Mur en ruine', type: 'ligne', el: [T('noir', .14, { tirets: [2.0, .35] }), { t: 'motifs', pas: 2.5, fin: 1.25, el: [D('noir', .2)] }] },
  { code: '515', nom: 'Mur infranchissable', type: 'ligne', el: [T('noir', .25), { t: 'motifs', pas: 3, fin: 1.5, el: [D('noir', .3, -.4), D('noir', .3, .4)] }] },
  { code: '516', nom: 'Clôture', type: 'ligne', el: [T('noir', .14), { t: 'motifs', pas: 2, fin: 1, el: [S('noir', .14, [[0, 0], [.25, -.433]])] }] },
  { code: '517', nom: 'Clôture en ruine', type: 'ligne', el: [T('noir', .14, { tirets: [2.0, .35] }), { t: 'motifs', pas: 2.5, fin: 1.25, el: [S('noir', .14, [[0, 0], [.25, -.433]])] }] },
  { code: '518', nom: 'Clôture infranchissable', type: 'ligne', el: [T('noir', .25), { t: 'motifs', pas: 2.5, fin: 1.25, el: [S('noir', .14, [[.3, 0], [.572, -.471]]), S('noir', .14, [[-.3, 0], [-.028, -.471]])] }] },
  { code: '520', nom: 'Zone interdite', type: 'surface', el: [{ t: 'aplat', c: 'olive' }] },
  { code: '520.2', nom: 'Zone interdite (rayures)', type: 'surface', el: [{ t: 'hachures', c: 'noir', l: .25, pas: .75, angle: 90 }] },
  { code: '521', nom: 'Bâtiment', type: 'surface', el: [{ t: 'aplat', c: 'noirBas' }] },
  { code: '522', nom: 'Auvent', type: 'surface', el: [{ t: 'aplat', c: 'gris20' }, { t: 'bord', c: 'noir', l: .1 }] },
  { code: '523', nom: 'Ruine', type: 'ligne', el: [T('noir', .16, { tirets: [.5, .25] })] },
  { code: '524', nom: 'Tour haute', type: 'point', el: [D('noir', .4), S('noir', .16, [[-.7, 0], [.7, 0]]), S('noir', .16, [[0, -.7], [0, .7]])] },
  { code: '525', nom: 'Petite tour', type: 'point', el: [S('noir', .16, oom('0 -308;0 602')), S('noir', .16, oom('-500 -308;500 -308'))] },
  { code: '526', nom: 'Cairn', type: 'point', el: [D('noir', .07), Cr('noir', .32, .16)] },
  { code: '527', nom: 'Mangeoire', type: 'point', el: [S('noir', .16, oom('0 -274;0 546')), S('noir', .16, oom('-410 -37;0 -274;410 -37'))] },
  { code: '528', nom: 'Élément linéaire remarquable', type: 'ligne', el: [T('noir', .14), { t: 'motifs', pas: 2, fin: 1, el: [S('noir', .14, oom('-353 -353;0 0;-353 353'))] }] },
  { code: '529', nom: 'Élément linéaire infranchissable', type: 'ligne', el: [T('noir', .25), { t: 'motifs', pas: 2, fin: 1, el: [S('noir', .14, oom('-408 -408;0 0;-408 408'))] }] },
  { code: '530', nom: 'Élément artificiel remarquable (rond)', type: 'point', el: [Cr('noir', .32, .16)] },
  { code: '531', nom: 'Élément artificiel remarquable (croix)', type: 'point', el: [S('noir', .16, [[-.344, -.344], [.344, .344]]), S('noir', .16, [[.344, -.344], [-.344, .344]])] },
  { code: '532', nom: 'Escalier', type: 'ligne', el: [T('noir', .1, { decal: .25 }), T('noir', .1, { decal: -.25 }), { t: 'motifs', pas: .5, fin: .05, el: [S('noir', .1, [[0, -.22], [0, .22]])] }] },
  // ── Technique et tracés ───────────────────────────────────────────────
  { code: '601.1', nom: 'Ligne du nord magnétique', type: 'ligne', el: [T('noir', .1)] },
  { code: '601.3', nom: 'Ligne du nord (bleue)', type: 'ligne', el: [T('bleu', .1)] },
  { code: '603.0', nom: 'Point coté', type: 'point', el: [D('noir', .15)] },
  { code: '701', nom: 'Départ', type: 'point', el: [S('violet', .35, [[0, 3.4], [2.94, -1.7], [-2.94, -1.7], [0, 3.4]], { ferme: true })] },
  { code: '703', nom: 'Poste', type: 'point', el: [Cr('violet', 2.5, .35)] },
  { code: '705', nom: 'Ligne de parcours', type: 'ligne', el: [T('violet', .35)] },
  { code: '706', nom: 'Arrivée', type: 'point', el: [Cr('violet', 2.0, .35), Cr('violet', 3.0, .35)] },
  { code: '708', nom: 'Limite infranchissable (tracé)', type: 'ligne', el: [T('violet', .7)] },
  { code: '709', nom: 'Zone interdite (tracé)', type: 'surface', el: [{ t: 'hachures', c: 'violet', l: .25, pas: .8, angle: 45 }, { t: 'hachures', c: 'violet', l: .25, pas: .8, angle: -45 }] },
  // ── Textes ────────────────────────────────────────────────────────────
  { code: '900', nom: 'Texte (noir)', type: 'texte', c: 'noir', taille: 2.0 },
  { code: '901', nom: 'Texte (bleu)', type: 'texte', c: 'bleu', taille: 2.0 },
];

export const SYMBOLE = Object.fromEntries(SYMBOLES.map(s => [s.code, s]));

export const CATEGORIES = [
  { id: '1', nom: 'Relief' }, { id: '2', nom: 'Rochers' }, { id: '3', nom: 'Eau et marais' },
  { id: '4', nom: 'Végétation' }, { id: '5', nom: 'Constructions' }, { id: '6', nom: 'Technique' },
  { id: '7', nom: 'Tracés' }, { id: '9', nom: 'Textes' },
];

/** Agrandissement des symboles selon l'échelle (ISOM : 150 % à 1:10 000 et plus grand). */
export function facteurSymboles(echelle) {
  return echelle >= 15000 ? 1 : 1.5;
}

/** Préparation : pour chaque symbole, éléments regroupés par couleur (rendu par couleur). */
export function couleursDuSymbole(sym) {
  if (sym._parCouleur) return sym._parCouleur;
  const m = new Map();
  const ajout = (c, e) => { if (!m.has(c)) m.set(c, []); m.get(c).push(e); };
  if (sym.type === 'texte') ajout(sym.c, { t: 'texte' });
  else for (const e of sym.el) {
    if (e.c) ajout(e.c, e);
    else if (e.el) {
      // éléments composés (motifs, semis, sommets) : un sous-élément par couleur
      const parC = new Map();
      for (const s of e.el) { if (!parC.has(s.c)) parC.set(s.c, []); parC.get(s.c).push(s); }
      for (const [c, liste] of parC) ajout(c, { ...e, el: liste });
    }
  }
  sym._parCouleur = m;
  return m;
}

/** Rayon d'emprise d'un point (mm), pour la sélection et le découpage. */
export function rayonPoint(sym) {
  let r = 0.3;
  for (const e of sym.el || []) {
    if (e.t === 'disque') r = Math.max(r, Math.hypot(e.x || 0, e.y || 0) + e.r);
    else if (e.t === 'cercle') r = Math.max(r, e.r + e.l / 2);
    else if (e.t === 'ellipse') r = Math.max(r, e.rx, e.ry);
    else if (e.t === 'arc') r = Math.max(r, Math.hypot(e.x, e.y) + e.r);
    else if (e.pts) for (const [x, y] of e.pts) r = Math.max(r, Math.hypot(x, y));
  }
  return r;
}

/** Demi-largeur maximale d'une ligne (mm). */
export function demiLargeur(sym) {
  let r = 0.1;
  for (const e of sym.el || []) {
    if (e.t === 'trait') r = Math.max(r, Math.abs(e.decal || 0) + e.l / 2);
    else if (e.el) for (const s of e.el) {
      if (s.pts) for (const [x, y] of s.pts) r = Math.max(r, Math.abs(y));
      if (s.t === 'disque') r = Math.max(r, Math.abs(s.y || 0) + s.r);
    }
  }
  return r;
}
