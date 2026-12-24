// Lecture d'un fichier OCAD (format « 2018 », celui des versions 2018 et suivantes).
// Écrit d'après la description publique du format ; ne lit que ce qui sert ici :
// objets (points, lignes, surfaces) et géoréférencement.

const T_POINT = 1, T_LIGNE = 2, T_SURFACE = 3;

export function lireOcad(buffer) {
  const d = new DataView(buffer);
  if (d.byteLength < 60 || d.getUint16(0, true) !== 0x0cad) throw new Error("Ce fichier n'est pas un fichier OCAD.");
  const version = d.getInt16(4, true);
  if (version < 2018) throw new Error(`Fichier OCAD version ${version} : réenregistrez-le au format OCAD 2018 ou plus récent.`);

  const param = lireParametres(d);
  const geo = geoReference(param);
  const objets = [];
  for (let bloc = d.getInt32(12, true), garde = 0; bloc && garde < 1e5; bloc = d.getInt32(bloc, true), garde++) {
    for (let k = 0; k < 256; k++) {
      const e = bloc + 4 + k * 40;
      const pos = d.getInt32(e + 16, true), sym = d.getInt32(e + 24, true), statut = d.getUint8(e + 30);
      if (!pos || sym <= 0 || statut !== 1) continue; // supprimé, masqué ou sans symbole
      const o = lireObjet(d, pos, geo);
      if (o) objets.push(o);
    }
  }
  return { version, geo, objets };
}

function lireObjet(d, pos, geo) {
  const sym = d.getInt32(pos, true), type = d.getUint8(pos + 4), angle = d.getInt16(pos + 6, true) / 10;
  if (type !== T_POINT && type !== T_LIGNE && type !== T_SURFACE) return null; // textes ignorés
  const n = d.getInt32(pos + 44, true);
  if (n < 1 || pos + 56 + n * 8 > d.byteLength) return null;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const X = d.getInt32(pos + 56 + i * 8, true), Y = d.getInt32(pos + 60 + i * 8, true);
    const [x, y] = geo.versTerrain(X >> 8, Y >> 8);
    pts.push({ x, y, ctrl: (X & 3) !== 0, trou: (Y & 2) !== 0 });
  }
  const parties = [];
  let cur = null;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (!cur || p.trou) parties.push(cur = [[p.x, p.y]]);
    else if (p.ctrl && i + 2 < n) { bezier(cur, pts[i], pts[i + 1], pts[i + 2]); i += 2; }
    else cur.push([p.x, p.y]);
  }
  return { sym, code: Math.floor(sym / 1000), variante: sym % 1000, type, angle: angle + geo.angle, parties };
}

function bezier(ligne, b, c, e) {
  const [x0, y0] = ligne[ligne.length - 1];
  const long = Math.hypot(b.x - x0, b.y - y0) + Math.hypot(c.x - b.x, c.y - b.y) + Math.hypot(e.x - c.x, e.y - c.y);
  const n = Math.max(2, Math.min(24, Math.ceil(long / 3)));
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t, k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
    ligne.push([k0 * x0 + k1 * b.x + k2 * c.x + k3 * e.x, k0 * y0 + k1 * b.y + k2 * c.y + k3 * e.y]);
  }
}

// Chaînes de paramètres : type → [{ '' : premier champ, a: …, b: … }]
function lireParametres(d) {
  const res = {}, dec = new TextDecoder('utf-8');
  for (let bloc = d.getInt32(32, true), garde = 0; bloc && garde < 1e4; bloc = d.getInt32(bloc, true), garde++) {
    for (let k = 0; k < 256; k++) {
      const e = bloc + 4 + k * 16;
      const pos = d.getInt32(e, true), len = d.getInt32(e + 4, true), type = d.getInt32(e + 8, true);
      if (!pos || type <= 0 || len <= 0 || pos + len > d.byteLength) continue;
      let txt = dec.decode(new Uint8Array(d.buffer, d.byteOffset + pos, len));
      const fin = txt.indexOf('\0');
      if (fin >= 0) txt = txt.slice(0, fin);
      const champs = txt.split('\t'), o = { '': champs[0] };
      for (const c of champs.slice(1)) if (c && !(c[0] in o)) o[c[0]] = c.slice(1);
      (res[type] = res[type] || []).push(o);
    }
  }
  return res;
}

function geoReference(param) {
  const p = (param[1039] || [{}])[0], num = (k, def) => (Number.isFinite(parseFloat(p[k])) ? parseFloat(p[k]) : def);
  const echelle = num('m', 10000), est = num('x', 0), nord = num('y', 0), angle = num('a', 0);
  let epsg = Math.round(num('e', 0));
  if (!epsg && Math.round(num('i', 0)) === 7009) epsg = 2154;
  const f = echelle / 100000; // 1 unité = 0,01 mm sur le papier
  const c = Math.cos((angle * Math.PI) / 180), s = Math.sin((angle * Math.PI) / 180);
  return {
    echelle, angle, epsg, reel: num('r', 0) === 1 && epsg > 0 && est !== 0,
    versTerrain: (x, y) => [est + (x * c - y * s) * f, nord + (x * s + y * c) * f],
  };
}
