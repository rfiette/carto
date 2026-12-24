// Dessin simplifié d'une carte ISOM 2017-2 sur un canvas (texture du terrain en mode « Carte »).
import { CHEMINS } from './isom.js';

const BRUN = '#d9711f', NOIR = '#2b2c33', BLEU = '#00a9e0', JAUNE = '#ffba35', JAUNE2 = '#ffdca3', VERT1 = '#c1e8ca', VERT2 = '#8bd598', VERT3 = '#3fba5a', VIOLET = '#a626b0';

// Largeurs en mètres, pour une carte de forêt dessinée au standard 1:15 000
const LIGNES = [ // [code, couleur, largeur, tirets]
  [101, BRUN, 2.1], [102, BRUN, 3.75], [103, BRUN, 1.5, [30, 3]], [104, BRUN, 2.7], [105, BRUN, 2.1], [106, BRUN, 2.7, [6, 4]], [107, BRUN, 3.75], [108, BRUN, 2.6, [0.1, 5]],
  [304, BLEU, 4.5], [305, BLEU, 2.7], [306, BLEU, 2.1, [19, 4]], [309, BLEU, 3.5, [0.1, 6]],
  [415, NOIR, 1.5], [416, '#007e53', 1.8, [4, 4]],
  [201, NOIR, 5.2], [202, NOIR, 3.2], [203, NOIR, 2], [215, NOIR, 2.5],
  [509, NOIR, 5, [18, 5]], [510, NOIR, 1.6], [511, NOIR, 3], [513, NOIR, 2.1], [514, NOIR, 2.1, [20, 4]], [515, NOIR, 4], [516, NOIR, 1.8], [518, NOIR, 3], [529, NOIR, 1.5], [708, VIOLET, 6],
];
const ROUTES = { 502: [NOIR, 9], 503: [NOIR, 5.2], 504: [NOIR, 5.2, [45, 4]], 505: [NOIR, 3.7, [30, 4]], 506: [NOIR, 2.7, [15, 4]], 507: [NOIR, 2.7, [15, 3, 15, 8]], 508: [NOIR, 2, [45, 4]], 532: [NOIR, 4, [2, 3]] };

function tracer(c, parties, ferme) {
  c.beginPath();
  for (const p of parties) {
    p.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
    if (ferme) c.closePath();
  }
}
function motif(couleur, taille, dessin, px) {
  const n = Math.max(4, Math.round(taille * px)), k = document.createElement('canvas');
  k.width = k.height = n;
  const c = k.getContext('2d');
  c.scale(n / taille, n / taille); c.fillStyle = c.strokeStyle = couleur; dessin(c, taille);
  return m => { const p = m.createPattern(k, 'repeat'); p.setTransform(new DOMMatrix().scale(taille / n)); return p; };
}

// px : pixels par mètre ; mnt sert à mettre les barbules des falaises du côté bas
export function dessinerCarte(objets, L, H, px, echelle, mnt) {
  const k = document.createElement('canvas');
  k.width = Math.round(L * px); k.height = Math.round(H * px);
  const c = k.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, k.width, k.height);
  c.scale(k.width / L, k.height / H);
  c.lineJoin = 'round';
  const g = echelle <= 5000 ? 0.36 : 1; // symboles plus fins en sprint
  const par = {};
  for (const o of objets) (par[o.code] = par[o.code] || []).push(o);
  const de = (code, type) => (par[code] || []).filter(o => o.type === type);

  const hach = (coul, pas, ep) => motif(coul, pas, (m, t) => m.fillRect(0, 0, ep, t), px)(c);
  const points = (coul, pas, r) => motif(coul, pas, (m, t) => { m.beginPath(); m.arc(t / 2, t / 2, r, 0, 7); m.fill(); }, px)(c);
  const interdit = motif(VIOLET, 18, (m, t) => { m.lineWidth = 3; m.beginPath(); m.moveTo(-t, 0); m.lineTo(t, 2 * t); m.moveTo(0, -t); m.lineTo(2 * t, t); m.moveTo(-t, -t); m.lineTo(2 * t, 2 * t); m.stroke(); }, px)(c);
  const surf = [
    [401, JAUNE], [402, JAUNE], [402, points('#fff', 12, 3)], [403, JAUNE2], [404, JAUNE2], [404, points('#fff', 12, 3.4)], [413, JAUNE], [413, points(VERT3, 12, 3)], [414, JAUNE], [414, hach(VERT3, 18, 3)],
    [412, JAUNE], [412, points(NOIR, 12, 1.2)], [405, '#fff'], [406, VERT1], [408, VERT2], [410, VERT3], [411, '#1f8f45'], [407, hach(VERT3, 12, 1.8)], [409, hach(VERT3, 6, 2)],
    [214, '#c4c5c7'], [213, points(NOIR, 7, 0.8)], [208, points(NOIR, 11, 2)], [210, points(NOIR, 9, 1.1)], [211, points(NOIR, 7, 1.2)], [212, points(NOIR, 5, 1.2)], [113, points(BRUN, 7, 1)], [114, points(BRUN, 5, 1.2)],
    [301, BLEU], [302, '#a9e8fb'], [307, hach(BLEU, 6, 2)], [308, hach(BLEU, 6, 1.4)], [310, hach(BLEU, 9, 1.2)], [501, '#f2c79b'], [520, '#ababa0'],
  ];
  for (const [code, st] of surf) for (const o of de(code, 3)) { tracer(c, o.parties, true); c.fillStyle = st; c.fill('evenodd'); }

  const ligne = (o, coul, l, tirets) => {
    c.strokeStyle = coul; c.lineWidth = l * g; c.lineCap = tirets && tirets[0] < 1 ? 'round' : 'butt';
    c.setLineDash((tirets || []).map(v => v * g)); tracer(c, o.parties); c.stroke(); c.setLineDash([]);
  };
  const barbules = (o, coul, pas, long, bas) => {
    c.strokeStyle = coul; c.lineWidth = 1.5 * g; c.beginPath();
    for (const p of o.parties) {
      let r = pas / 2;
      for (let i = 1; i < p.length; i++) {
        const [ax, ay] = p[i - 1], [bx, by] = p[i], d = Math.hypot(bx - ax, by - ay);
        for (; r < d; r += pas) {
          const x = ax + ((bx - ax) * r) / d, y = ay + ((by - ay) * r) / d;
          let nx = -(by - ay) / d, ny = (bx - ax) / d;
          if (bas && mnt && mnt.val(x + nx * 5, y + ny * 5) > mnt.val(x - nx * 5, y - ny * 5)) { nx = -nx; ny = -ny; }
          c.moveTo(x, y); c.lineTo(x + nx * long * g, y + ny * long * g);
        }
        r -= d;
      }
    }
    c.stroke();
  };
  for (const [code, coul, l, t] of LIGNES.filter(l => l[0] < 400)) if (code < 200 || code >= 300) for (const o of de(code, 2)) ligne(o, coul, l, t);
  for (const o of de(104, 2)) barbules(o, BRUN, 6 * g, 6, true);
  for (const code of Object.keys(CHEMINS)) for (const o of de(code, 2)) ligne(o, ...ROUTES[code]);
  for (const [code, coul, l, t] of LIGNES) if ((code > 200 && code < 300) || code > 400) for (const o of de(code, 2)) ligne(o, coul, l, t);
  for (const o of de(201, 2)) if (o.variante < 2) barbules(o, NOIR, 9 * g, 8, true);
  for (const o of de(516, 2)) barbules(o, NOIR, 22 * g, 5, false);
  for (const o of de(510, 2)) barbules(o, NOIR, 60 * g, 8, false);

  c.fillStyle = NOIR;
  for (const code of [201, 206, 521]) for (const o of de(code, 3)) { tracer(c, o.parties, true); c.fillStyle = NOIR; c.fill('evenodd'); }

  const rond = (code, coul, r) => { for (const o of de(code, 1)) { const [x, y] = o.parties[0][0]; c.fillStyle = coul; c.beginPath(); c.arc(x, y, r * g, 0, 7); c.fill(); } };
  const forme = (code, f, filtre) => {
    for (const o of de(code, 1)) if (!filtre || filtre(o)) {
      const [x, y] = o.parties[0][0];
      c.save(); c.translate(x, y); c.rotate((-o.angle * Math.PI) / 180); c.scale(g, g); c.beginPath(); f(c); c.restore();
    }
  };
  const trait = (coul, l) => { c.strokeStyle = coul; c.lineWidth = l; c.stroke(); };
  const triangle = r => { c.moveTo(0, -r); c.lineTo(r * 0.87, r * 0.5); c.lineTo(-r * 0.87, r * 0.5); c.closePath(); };
  rond(109, BRUN, 3.7);
  forme(110, () => { c.ellipse(0, 0, 3, 6, 0, 0, 7); c.fillStyle = BRUN; c.fill(); });
  forme(101, () => { c.ellipse(0, 0, 4.5, 8, 0, 0, 7); trait(BRUN, 2.1); }, o => o.variante === 2);
  forme(103, () => { c.ellipse(0, 0, 4.5, 7.5, 0, 0, 7); c.setLineDash([9, 3]); trait(BRUN, 1.5); c.setLineDash([]); }, o => o.variante === 2);
  forme(111, () => { c.arc(0, -2, 5, 0, Math.PI); trait(BRUN, 2.4); });
  forme(112, () => { c.moveTo(-5, -5); c.lineTo(0, 5); c.lineTo(5, -5); trait(BRUN, 2.4); });
  forme(115, () => { triangle(7); trait(BRUN, 2); });
  rond(113, BRUN, 1.6);
  rond(204, NOIR, 3); rond(205, NOIR, 4.5); rond(206, NOIR, 5); rond(210, NOIR, 1.5);
  forme(202, () => { c.rect(-1.6, -5, 3.2, 10); c.fillStyle = NOIR; c.fill(); });
  forme(201, () => { c.rect(-3, -5, 6, 10); c.fillStyle = NOIR; c.fill(); });
  forme(203, () => { c.moveTo(-5, 5); c.lineTo(0, -5); c.lineTo(5, 5); trait(NOIR, 2.4); });
  forme(207, () => { triangle(7); c.fillStyle = NOIR; c.fill(); });
  forme(208, () => { triangle(4); c.fillStyle = NOIR; c.fill(); }); forme(209, () => { triangle(5); c.fillStyle = NOIR; c.fill(); });
  for (const code of [311, 312, 313]) forme(code, () => { c.rect(-4, -4, 8, 8); trait(BLEU, 2.4); });
  for (const code of [417, 418, 419]) forme(code, () => { c.arc(0, 0, code === 417 ? 5 : 3.4, 0, 7); trait(VERT3, 2.4); });
  forme(524, () => { c.arc(0, 0, 5, 0, 7); c.moveTo(-9, 0); c.lineTo(9, 0); c.moveTo(0, -9); c.lineTo(0, 9); trait(NOIR, 2.4); });
  forme(526, () => { c.arc(0, 0, 4.5, 0, 7); trait(NOIR, 1.8); }); rond(526, NOIR, 1.5);
  for (const o of de(709, 3)) { tracer(c, o.parties, true); c.fillStyle = interdit; c.fill('evenodd'); }
  for (const o of de(601, 2)) ligne(o, BLEU, 1.6);
  return k;
}

// Couleurs du sol « comme en vrai » là où la photo ne montre que la cime des arbres
export function dessinerSol(objets, L, H, w, h) {
  const k = document.createElement('canvas');
  k.width = w; k.height = h;
  const c = k.getContext('2d');
  c.fillStyle = '#83794f'; c.fillRect(0, 0, w, h);
  c.scale(w / L, h / H); c.lineJoin = c.lineCap = 'round';
  const surf = { 401: '#b7a76c', 402: '#aca068', 403: '#a19763', 404: '#978e5b', 412: '#b39a6c', 413: '#a09a60', 414: '#a09a60', 406: '#6d7541', 408: '#5a6a37', 410: '#48592e', 411: '#48592e', 208: '#928a72', 210: '#8f8867', 211: '#938c72', 212: '#979080', 214: '#aaa497', 301: '#4d6f78', 302: '#5f7f80', 308: '#6a7a50', 501: '#b9b2a2', 520: '#93925c', 201: '#a39d90', 206: '#a39d90' };
  for (const code of Object.keys(surf)) for (const o of objets) if (o.code === +code && o.type === 3) { tracer(c, o.parties, true); c.fillStyle = surf[code]; c.fill('evenodd'); }
  const lignes = { 201: ['#9d978a', 5], 202: ['#a09a8c', 3], 304: ['#56767c', 2], 305: ['#5f7a78', 1.2], 508: ['#8f8558', 1.6], 507: ['#a3966c', 1], 506: ['#b5a881', 1.3], 505: ['#c3b793', 2.2], 504: ['#d0c6a8', 3.4], 503: ['#c9c2b0', 4.5], 502: ['#b4b0a6', 6] };
  for (const [code, [coul, l]] of Object.entries(lignes)) for (const o of objets) if (o.code === +code && o.type === 2) { c.strokeStyle = coul; c.lineWidth = l; tracer(c, o.parties); c.stroke(); }
  return k;
}
