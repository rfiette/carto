// Lecteur TIFF / GeoTIFF minimal (MNT en flottants ou entiers, images RVB 8 bits).
// Compressions : aucune, LZW, Deflate, PackBits ; prédicteurs 2 et 3 ; bandes ou tuiles.

const TAGS = {
  256: 'largeur', 257: 'hauteur', 258: 'bits', 259: 'compression', 262: 'photometrie',
  273: 'bandesOffsets', 277: 'canaux', 278: 'lignesParBande', 279: 'bandesTailles', 284: 'planar',
  317: 'predicteur', 322: 'tuileL', 323: 'tuileH', 324: 'tuilesOffsets', 325: 'tuilesTailles',
  338: 'extra', 339: 'formatEchantillon', 33550: 'echellePixel', 33922: 'pointCalage', 34264: 'transformation',
  34735: 'geoCles', 42113: 'nodata',
};
const TAILLES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };

function lireIFD(dv, le, big) {
  const premier = big ? Number(dv.getBigUint64(8, le)) : dv.getUint32(4, le);
  const n = big ? Number(dv.getBigUint64(premier, le)) : dv.getUint16(premier, le);
  const tags = {};
  const taille = big ? 20 : 12;
  for (let k = 0; k < n; k++) {
    const o = premier + (big ? 8 : 2) + k * taille;
    const code = dv.getUint16(o, le), type = dv.getUint16(o + 2, le);
    const nb = big ? Number(dv.getBigUint64(o + 4, le)) : dv.getUint32(o + 4, le);
    const t = TAILLES[type] || 1, total = t * nb;
    const place = big ? 8 : 4;
    const pos = total <= place ? o + (big ? 12 : 8) : (big ? Number(dv.getBigUint64(o + 12, le)) : dv.getUint32(o + 8, le));
    const vals = [];
    if (type === 2) {
      let s = ''; for (let i = 0; i < nb; i++) { const c = dv.getUint8(pos + i); if (c) s += String.fromCharCode(c); }
      tags[TAGS[code] || code] = s; continue;
    }
    for (let i = 0; i < nb; i++) {
      const p = pos + i * t;
      vals.push(type === 3 ? dv.getUint16(p, le) : type === 4 ? dv.getUint32(p, le) : type === 8 ? dv.getInt16(p, le)
        : type === 9 ? dv.getInt32(p, le) : type === 11 ? dv.getFloat32(p, le) : type === 12 ? dv.getFloat64(p, le)
        : type === 16 ? Number(dv.getBigUint64(p, le)) : type === 6 ? dv.getInt8(p) : type === 5 ? dv.getUint32(p, le) / dv.getUint32(p + 4, le) : dv.getUint8(p));
    }
    tags[TAGS[code] || code] = vals;
  }
  return tags;
}

function lzw(entree, tailleSortie) {
  const sortie = new Uint8Array(tailleSortie);
  let pos = 0, bitPos = 0, larg = 9;
  const dict = []; let suivant = 258, prec = null;
  const lire = () => {
    let v = 0;
    for (let i = 0; i < larg; i++) {
      const o = bitPos >> 3; if (o >= entree.length) return 257;
      v = (v << 1) | ((entree[o] >> (7 - (bitPos & 7))) & 1); bitPos++;
    }
    return v;
  };
  const mot = c => c < 256 ? [c] : dict[c];
  for (;;) {
    const c = lire();
    if (c === 257) break;
    if (c === 256) { dict.length = 0; suivant = 258; larg = 9; prec = null; continue; }
    let m;
    if (prec === null) m = mot(c);
    else if (c < suivant && (c < 256 || dict[c])) { m = mot(c); dict[suivant++] = [...prec, m[0]]; }
    else { m = [...prec, prec[0]]; dict[suivant++] = m; }
    for (const b of m) { if (pos < tailleSortie) sortie[pos++] = b; }
    prec = m;
    if (suivant + 1 >= (1 << larg) && larg < 12) larg++;
  }
  return sortie;
}

function packbits(e, taille) {
  const s = new Uint8Array(taille); let i = 0, o = 0;
  while (i < e.length && o < taille) {
    const n = (e[i] << 24) >> 24; i++;
    if (n >= 0) { for (let k = 0; k <= n; k++) s[o++] = e[i++]; }
    else if (n !== -128) { const b = e[i++]; for (let k = 0; k < 1 - n; k++) s[o++] = b; }
  }
  return s;
}

async function inflate(e) {
  const flux = new Blob([e]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(flux).arrayBuffer());
}

/** Lit un TIFF. Renvoie {w, h, canaux, bits, format, donnees (par canal, TypedArray), geo:{x0, y0, resX, resY}, nodata}. */
export async function lireTIFF(buffer) {
  const dv = new DataView(buffer);
  const ordre = String.fromCharCode(dv.getUint8(0), dv.getUint8(1));
  if (ordre !== 'II' && ordre !== 'MM') throw new Error('Fichier TIFF invalide');
  const le = ordre === 'II';
  const magic = dv.getUint16(2, le);
  const big = magic === 43;
  if (magic !== 42 && !big) throw new Error('Fichier TIFF invalide');
  const t = lireIFD(dv, le, big);
  const w = t.largeur[0], h = t.hauteur[0];
  const canaux = t.canaux?.[0] || 1, bits = t.bits?.[0] || 8, fmt = t.formatEchantillon?.[0] || 1;
  const comp = t.compression?.[0] || 1, pred = t.predicteur?.[0] || 1, planar = t.planar?.[0] || 1;
  const octets = bits / 8;
  const tuile = !!t.tuileL;
  const bw = tuile ? t.tuileL[0] : w, bh = tuile ? t.tuileH[0] : (t.lignesParBande?.[0] || h);
  const offsets = tuile ? t.tuilesOffsets : t.bandesOffsets, tailles = tuile ? t.tuilesTailles : t.bandesTailles;
  const parBloc = planar === 2 ? 1 : canaux;
  const Type = fmt === 3 ? (bits === 64 ? Float64Array : Float32Array) : fmt === 2 ? (bits === 32 ? Int32Array : bits === 16 ? Int16Array : Int8Array) : (bits === 32 ? Uint32Array : bits === 16 ? Uint16Array : Uint8Array);
  const donnees = Array.from({ length: canaux }, () => new Type(w * h));
  const nx = Math.ceil(w / bw), ny = Math.ceil(h / bh);
  const lecteur = (v, p) => bits === 8 ? v.getUint8(p) : fmt === 3 ? (bits === 64 ? v.getFloat64(p, le) : v.getFloat32(p, le))
    : fmt === 2 ? (bits === 32 ? v.getInt32(p, le) : bits === 16 ? v.getInt16(p, le) : v.getInt8(p))
    : (bits === 32 ? v.getUint32(p, le) : bits === 16 ? v.getUint16(p, le) : v.getUint8(p));
  for (let b = 0; b < offsets.length; b++) {
    const plan = planar === 2 ? Math.floor(b / (nx * ny)) : 0, bb = b % (nx * ny);
    const bx = tuile ? bb % nx : 0, by = tuile ? Math.floor(bb / nx) : bb;
    const lignes = tuile ? bh : Math.min(bh, h - by * bh);
    const tailleBloc = bw * lignes * parBloc * octets;
    let brut = new Uint8Array(buffer, offsets[b], tailles[b]);
    if (comp === 5) brut = lzw(brut, tailleBloc);
    else if (comp === 8 || comp === 32946) brut = await inflate(brut);
    else if (comp === 32773) brut = packbits(brut, tailleBloc);
    else if (comp !== 1) throw new Error('Compression TIFF non gérée : ' + comp);
    else brut = brut.slice();
    let littleBloc = le;
    if (pred === 3) {
      // prédicteur flottant : différences par octet puis octets regroupés par poids
      const ligne = bw * parBloc * octets, n = bw * parBloc;
      for (let y = 0; y < lignes; y++) {
        const o = y * ligne;
        for (let i = parBloc; i < ligne; i++) brut[o + i] = (brut[o + i] + brut[o + i - parBloc]) & 255;
        const tmp = brut.slice(o, o + ligne);
        for (let k = 0; k < n; k++) for (let by2 = 0; by2 < octets; by2++) brut[o + k * octets + by2] = tmp[(octets - by2 - 1) * n + k];
      }
      littleBloc = true;
    }
    const v = new DataView(brut.buffer, brut.byteOffset, brut.byteLength);
    const lire = littleBloc === le ? lecteur : (vv, p) => bits === 8 ? vv.getUint8(p) : fmt === 3 ? vv.getFloat32(p, true) : vv.getUint16(p, true);
    for (let y = 0; y < lignes; y++) {
      const Y = by * bh + y; if (Y >= h) break;
      for (let x = 0; x < bw; x++) {
        const X = bx * bw + x; if (X >= w) continue;
        for (let c = 0; c < parBloc; c++) {
          const p = ((y * bw + x) * parBloc + c) * octets;
          if (p + octets > brut.length) continue;
          let val = lire(v, p);
          if (pred === 2 && x > 0) val += donnees[planar === 2 ? plan : c][Y * w + X - 1];
          donnees[planar === 2 ? plan : c][Y * w + X] = val;
        }
      }
    }
  }
  let geo = null;
  if (t.echellePixel && t.pointCalage) {
    const [sx, sy] = t.echellePixel, [i, j, , X, Y] = t.pointCalage;
    let x0 = X - i * sx, y0 = Y + j * sy;
    // GTRasterTypeGeoKey = 2 : coordonnées au centre du pixel
    const cles = t.geoCles || [];
    for (let k = 4; k < cles.length; k += 4) if (cles[k] === 1025 && cles[k + 3] === 2) { x0 -= sx / 2; y0 += sy / 2; }
    geo = { x0, y0, resX: sx, resY: sy };
  } else if (t.transformation) {
    const m = t.transformation; geo = { x0: m[3], y0: m[7], resX: m[0], resY: -m[5] };
  }
  let epsg = null;
  const cles = t.geoCles || [];
  for (let k = 4; k < cles.length; k += 4) if (cles[k] === 3072) epsg = cles[k + 3];
  const nodata = t.nodata !== undefined ? parseFloat(t.nodata) : null;
  return { w, h, canaux, bits, format: fmt, donnees, geo, epsg, nodata };
}

/** Grille ESRI ASCII (.asc). */
export function lireASC(texte) {
  const lignes = texte.split(/\r?\n/);
  const ent = {};
  let k = 0;
  for (; k < lignes.length; k++) {
    const m = lignes[k].trim().match(/^([a-zA-Z_]+)\s+(-?[\d.eE+-]+)$/);
    if (!m) break;
    ent[m[1].toLowerCase()] = parseFloat(m[2]);
  }
  const w = ent.ncols, h = ent.nrows, res = ent.cellsize;
  if (!w || !h || !res) throw new Error('Grille ASC invalide');
  const x0 = ent.xllcorner ?? (ent.xllcenter - res / 2);
  const yb = ent.yllcorner ?? (ent.yllcenter - res / 2);
  const nd = ent.nodata_value ?? -9999;
  const data = new Float32Array(w * h);
  let n = 0;
  for (; k < lignes.length && n < w * h; k++) {
    for (const s of lignes[k].trim().split(/\s+/)) { if (!s) continue; const v = parseFloat(s); data[n++] = v === nd ? NaN : v; }
  }
  return { x0, y0: yb + h * res, res, w, h, data };
}
