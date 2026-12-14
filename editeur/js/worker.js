// Worker de traitement : LAS/LAZ, courbes de niveau, ombrage, pentes, falaises, végétation.
// Messages : {id, op, args} → {id, progres, message} puis {id, resultat} ou {id, erreur}.

import { courbesDeNiveau, ombrage, pente, imagePente, falaises, vectoriserMasque, combler, flou, valeurEn } from './raster.js?v=1';

const rasters = {}; // grilles conservées : mnt, mnh, couvert, sousbois, batiments, eau, classes

let idCourant = 0;
const progres = (p, message) => postMessage({ id: idCourant, progres: p, message });

self.onmessage = async ({ data: { id, op, args } }) => {
  idCourant = id;
  try {
    const { resultat, transfert = [] } = await OPS[op](args || {});
    postMessage({ id, resultat }, transfert);
  } catch (e) {
    postMessage({ id, erreur: e.message || String(e) });
  }
};

const copie = r => r && { x0: r.x0, y0: r.y0, res: r.res, w: r.w, h: r.h };

const OPS = {
  charger({ nom, raster }) { rasters[nom] = raster; return { resultat: true }; },
  oublier({ noms }) { for (const n of noms) delete rasters[n]; return { resultat: true }; },

  courbes({ options }) {
    const r = exiger('mnt');
    progres(0.1, 'Courbes de niveau…');
    return { resultat: courbesDeNiveau(r, options) };
  },

  ombrage({ source = 'mnt', exag }) {
    const r = exiger(source);
    const d = combler(Float32Array.from(r.data), r.w, r.h);
    const img = ombrage({ ...r, data: d }, { exag });
    return { resultat: { ...copie(r), rgba: img }, transfert: [img.buffer] };
  },

  pentes({ min, max }) {
    const r = exiger('mnt');
    const d = combler(Float32Array.from(r.data), r.w, r.h);
    const p = pente({ ...r, data: flou(d, r.w, r.h, 0.6) });
    const img = imagePente(p, r.w, r.h, min, max);
    return { resultat: { ...copie(r), rgba: img }, transfert: [img.buffer] };
  },

  falaises({ options }) {
    return { resultat: falaises(exiger('mnt'), options) };
  },

  /** Classes de végétation à partir du MNH (hauteur de la végétation) ou des statistiques LAZ. */
  classerVegetation({ methode, seuils }) {
    let ref, classes;
    if (methode === 'laz') {
      const c = exiger('couvert'), s = exiger('sousbois');
      ref = c; classes = new Uint8Array(c.w * c.h);
      for (let k = 0; k < classes.length; k++) {
        const cv = c.data[k], sb = s.data[k];
        if (cv !== cv) continue;
        if (cv < seuils.couvertOuvert && !(sb >= seuils.sousbois[0])) classes[k] = 1;
        else if (sb >= seuils.sousbois[2]) classes[k] = 4;
        else if (sb >= seuils.sousbois[1]) classes[k] = 3;
        else if (sb >= seuils.sousbois[0]) classes[k] = 2;
      }
    } else {
      const m = exiger('mnh'); ref = m; classes = new Uint8Array(m.w * m.h);
      const [a, b, c] = seuils.hauteurs;
      for (let k = 0; k < classes.length; k++) {
        const h = m.data[k];
        if (h !== h) continue;
        classes[k] = h < a ? 1 : h < b ? 2 : h < c ? 3 : 0;
      }
    }
    rasters.classes = { ...copie(ref), data: classes };
    // aperçu coloré
    const couleurs = [null, [255, 186, 54, 170], [61, 255, 23, 200], [139, 255, 116, 170], [197, 255, 185, 160]];
    const pal = methode === 'laz' ? [null, couleurs[1], [197, 255, 185, 180], [139, 255, 116, 190], [61, 255, 23, 200]] : couleurs;
    const rgba = new Uint8ClampedArray(classes.length * 4);
    for (let k = 0; k < classes.length; k++) { const c = pal[classes[k]]; if (c) rgba.set(c, 4 * k); }
    const compte = [0, 0, 0, 0, 0];
    for (const v of classes) compte[v]++;
    return { resultat: { ...copie(ref), rgba, compte }, transfert: [rgba.buffer] };
  },

  /** Vectorise une classe (ou un masque nommé) en surfaces. */
  vectoriser({ source = 'classes', valeurs, lissage = 1.5, aireMin = 100, tol }) {
    const r = exiger(source);
    const masque = new Uint8Array(r.w * r.h);
    const vs = new Set(valeurs);
    for (let k = 0; k < masque.length; k++) masque[k] = valeurs ? (vs.has(r.data[k]) ? 1 : 0) : (r.data[k] > 0 ? 1 : 0);
    progres(0.3, 'Vectorisation…');
    return { resultat: vectoriserMasque(r, masque, { lissage: lissage / r.res, aireMin, tol: tol ?? Math.max(0.3, r.res * 0.6) }) };
  },

  altitude({ x, y }) {
    const r = rasters.mnt;
    return { resultat: r ? valeurEn(r, x, y) : NaN };
  },

  /** Lecture de fichiers LAS/LAZ : MNT, hauteur et densité de végétation, bâtiments, eau. */
  async laz({ fichiers, resMnt = 1, resVeg = 2, zone, bandeSousBois = [0.5, 2.5], hautArbre = 3 }) {
    const entetes = [];
    for (const f of fichiers) entetes.push(lireEntete(f.buffer, f.nom));
    let b = entetes.reduce((a, e) => [Math.min(a[0], e.min[0]), Math.min(a[1], e.min[1]), Math.max(a[2], e.max[0]), Math.max(a[3], e.max[1])], [Infinity, Infinity, -Infinity, -Infinity]);
    if (zone) b = [Math.max(b[0], zone[0]), Math.max(b[1], zone[1]), Math.min(b[2], zone[2]), Math.min(b[3], zone[3])];
    if (!(b[2] > b[0] && b[3] > b[1])) throw new Error('Les fichiers LiDAR ne recouvrent pas la zone de travail.');
    if (Math.abs(b[0]) < 400 && Math.abs(b[1]) < 400) throw new Error('Coordonnées en degrés : le fichier doit être projeté (Lambert-93, UTM…).');
    const grille = res => {
      const x0 = Math.floor(b[0] / res) * res, y0 = Math.ceil(b[3] / res) * res;
      const w = Math.ceil((b[2] - x0) / res), h = Math.ceil((y0 - b[1]) / res);
      if (w * h > 60e6) throw new Error('Zone trop grande pour cette résolution.');
      return { x0, y0, res, w, h };
    };
    const gM = grille(resMnt), gV = grille(resVeg);
    const somme = new Float64Array(gM.w * gM.h), nSol = new Uint32Array(gM.w * gM.h);
    const zmin = new Float32Array(gM.w * gM.h).fill(Infinity);
    const bat = new Uint16Array(gM.w * gM.h), eau = new Uint16Array(gM.w * gM.h);
    let total = 0, aSol = false;
    const totalPoints = entetes.reduce((s, e) => s + e.nb, 0);
    // passe 1 : sol
    for (let f = 0; f < fichiers.length; f++) {
      await parcourir(fichiers[f].buffer, entetes[f], (x, y, z, cl) => {
        const j = Math.floor((x - gM.x0) / resMnt), i = Math.floor((gM.y0 - y) / resMnt);
        if (j < 0 || i < 0 || j >= gM.w || i >= gM.h) return;
        const k = i * gM.w + j;
        if (cl === 2) { somme[k] += z; nSol[k]++; aSol = true; }
        else if (cl === 6) bat[k]++;
        else if (cl === 9) eau[k]++;
        if (z < zmin[k] && cl !== 7 && cl !== 18) zmin[k] = z;
        if ((++total & 0xfffff) === 0) progres(0.5 * total / totalPoints, `Lecture du sol : ${(total / 1e6).toFixed(1)} M points`);
      });
    }
    const mnt = new Float32Array(gM.w * gM.h);
    for (let k = 0; k < mnt.length; k++) mnt[k] = aSol ? (nSol[k] ? somme[k] / nSol[k] : NaN) : (zmin[k] < Infinity ? zmin[k] : NaN);
    progres(0.5, 'Comblement du MNT…');
    combler(mnt, gM.w, gM.h);
    const rM = { ...gM, data: mnt };
    // passe 2 : végétation (hauteur au-dessus du sol)
    const n = gV.w * gV.h;
    const nTot = new Uint32Array(n), nBas = new Uint32Array(n), nHaut = new Uint32Array(n);
    const hMax = new Float32Array(n);
    total = 0;
    for (let f = 0; f < fichiers.length; f++) {
      await parcourir(fichiers[f].buffer, entetes[f], (x, y, z, cl) => {
        if (cl === 7 || cl === 18 || cl === 6) return; // bruit, bâtiments
        const j = Math.floor((x - gV.x0) / resVeg), i = Math.floor((gV.y0 - y) / resVeg);
        if (j < 0 || i < 0 || j >= gV.w || i >= gV.h) return;
        const k = i * gV.w + j;
        const hs = z - valeurEn(rM, x, y);
        if (!(hs === hs)) return;
        nTot[k]++;
        if (hs >= hautArbre) nHaut[k]++;
        else if (hs >= bandeSousBois[0] && hs < bandeSousBois[1]) nBas[k]++;
        if (hs > hMax[k]) hMax[k] = hs;
        if ((++total & 0xfffff) === 0) progres(0.5 + 0.45 * total / totalPoints, `Végétation : ${(total / 1e6).toFixed(1)} M points`);
      });
    }
    const couvert = new Float32Array(n), sousbois = new Float32Array(n), mnh = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      if (!nTot[k]) { couvert[k] = sousbois[k] = mnh[k] = NaN; continue; }
      couvert[k] = nHaut[k] / nTot[k];
      const sous = nTot[k] - nHaut[k];
      sousbois[k] = sous > 0 ? nBas[k] / sous : NaN;
      mnh[k] = Math.max(0, hMax[k]);
    }
    // lissage léger des statistiques (densités bruitées)
    const lisse = d => { const c = Float32Array.from(d); const masque = c.map(v => v === v ? 1 : 0); combler(c, gV.w, gV.h); const f = flou(c, gV.w, gV.h, 0.8); for (let k = 0; k < n; k++) if (!masque[k]) f[k] = NaN; return f; };
    const res = {
      mnt: rM,
      mnh: { ...gV, data: mnh },
      couvert: { ...gV, data: lisse(couvert) },
      sousbois: { ...gV, data: lisse(sousbois) },
      batiments: { ...gM, data: Uint8Array.from(bat, v => v >= 2 ? 1 : 0) },
      eau: { ...gM, data: Uint8Array.from(eau, v => v >= 1 ? 1 : 0) },
    };
    Object.assign(rasters, res);
    const resultat = {}, transfert = [];
    for (const [k, r] of Object.entries(res)) { const d = r.data.slice(); resultat[k] = { ...copie(r), data: d }; transfert.push(d.buffer); }
    resultat.points = total;
    resultat.aSol = aSol;
    return { resultat, transfert };
  },
};

function exiger(nom) {
  const r = rasters[nom];
  if (!r) throw new Error({ mnt: 'Chargez d\'abord un MNT (LiDAR HD IGN ou fichier).', mnh: 'Chargez d\'abord la hauteur de végétation (MNH).', couvert: 'Traitez d\'abord des fichiers LAZ.', sousbois: 'Traitez d\'abord des fichiers LAZ.', classes: 'Classez d\'abord la végétation.' }[nom] || 'Donnée manquante : ' + nom);
  return r;
}

// ── LAS / LAZ ────────────────────────────────────────────────────────────

function lireEntete(buffer, nom) {
  const dv = new DataView(buffer);
  const sig = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (sig !== 'LASF') throw new Error(`${nom} n'est pas un fichier LAS/LAZ.`);
  const vMin = dv.getUint8(25);
  const offPts = dv.getUint32(96, true);
  const fmtBrut = dv.getUint8(104), fmt = fmtBrut & 0x3f;
  const lgPt = dv.getUint16(105, true);
  let nb = dv.getUint32(107, true);
  if (vMin >= 4 && !nb) nb = Number(dv.getBigUint64(247, true));
  const f64 = o => dv.getFloat64(o, true);
  return {
    nom, offPts, fmt, lgPt, nb, compresse: (fmtBrut & 0x80) !== 0 || /\.laz$/i.test(nom),
    echelle: [f64(131), f64(139), f64(147)], decalage: [f64(155), f64(163), f64(171)],
    max: [f64(179), f64(195), f64(211)], min: [f64(187), f64(203), f64(219)],
  };
}

let lazPerf = null;
async function moduleLaz() {
  if (!lazPerf) {
    const { default: creer } = await import('../vendor/laz-perf.js');
    lazPerf = await creer({ locateFile: f => new URL('../vendor/' + f, import.meta.url).href });
  }
  return lazPerf;
}

/** Appelle rappel(x, y, z, classe) pour chaque point. */
async function parcourir(buffer, e, rappel) {
  const [sx, sy, sz] = e.echelle, [ox, oy, oz] = e.decalage;
  const nouveau = e.fmt >= 6;
  const lirePoint = (dv, o) => {
    const x = dv.getInt32(o, true) * sx + ox, y = dv.getInt32(o + 4, true) * sy + oy, z = dv.getInt32(o + 8, true) * sz + oz;
    const cl = nouveau ? dv.getUint8(o + 16) : dv.getUint8(o + 15) & 0x1f;
    rappel(x, y, z, cl);
  };
  if (!e.compresse) {
    const dv = new DataView(buffer);
    for (let k = 0, o = e.offPts; k < e.nb && o + e.lgPt <= buffer.byteLength; k++, o += e.lgPt) lirePoint(dv, o);
    return;
  }
  const L = await moduleLaz();
  const octets = new Uint8Array(buffer);
  const pFichier = L._malloc(octets.length);
  L.HEAPU8.set(octets, pFichier);
  const laz = new L.LASZip();
  try {
    laz.open(pFichier, octets.length);
    const nb = laz.getCount(), lg = laz.getPointLength();
    const pPoint = L._malloc(lg);
    try {
      let tas = null, dv = null;
      for (let k = 0; k < nb; k++) {
        laz.getPoint(pPoint);
        // le tas WebAssembly peut être réalloué : DataView recréée seulement dans ce cas
        if (L.HEAPU8.buffer !== tas) { tas = L.HEAPU8.buffer; dv = new DataView(tas); }
        lirePoint(dv, pPoint);
      }
    } finally { L._free(pPoint); }
  } finally {
    laz.delete();
    L._free(pFichier);
  }
}
