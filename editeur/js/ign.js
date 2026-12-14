// Services IGN (Géoplateforme) : LiDAR HD (MNT, MNH), BD TOPO, recherche de lieux.

import { decouperLigne, decouperAnneau, aireSignee } from './geo.js?v=1';

const WMS = 'https://data.geopf.fr/wms-r/wms';
const WFS = 'https://data.geopf.fr/wfs/ows';

export const GRILLES_IGN = {
  mnt: { nom: 'MNT LiDAR HD', couche: 'IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93' },
  mnh: { nom: 'MNH LiDAR HD (hauteur de végétation)', couche: 'IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93' },
  rgealti: { nom: 'RGE ALTI 1 m (hors LiDAR HD)', couche: 'ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES' },
};

const attendre = ms => new Promise(r => setTimeout(r, ms));

/**
 * fetch avec délai maximal et nouvelles tentatives (429, erreurs serveur, réseau, délai dépassé).
 * signal : arrêt demandé par l'utilisateur (jamais retenté).
 */
export async function requete(url, { signal, delai = 60_000, essais = 4 } = {}) {
  let derniere;
  for (let essai = 0; essai < essais; essai++) {
    if (essai) await attendre(1500 * essai);
    if (signal?.aborted) throw new DOMException('Arrêté', 'AbortError');
    const ctrl = new AbortController();
    const arreter = () => ctrl.abort();
    signal?.addEventListener('abort', arreter, { once: true });
    const minuterie = setTimeout(arreter, delai);
    try {
      const rep = await fetch(url, { signal: ctrl.signal });
      if (rep.ok) return { rep, liberer: () => { clearTimeout(minuterie); signal?.removeEventListener('abort', arreter); } };
      derniere = new Error(`Service IGN indisponible (${rep.status}).`);
      clearTimeout(minuterie); signal?.removeEventListener('abort', arreter);
      if (rep.status !== 429 && rep.status < 500) break;
    } catch (e) {
      clearTimeout(minuterie); signal?.removeEventListener('abort', arreter);
      if (signal?.aborted) throw e;
      derniere = ctrl.signal.aborted ? new Error('Le service IGN ne répond pas (délai dépassé).') : e;
    }
  }
  throw derniere;
}

/** Lit le corps d'une réponse obtenue par requete(), sous le même délai. */
async function lire(r, type) {
  try { return type === 'json' ? await r.rep.json() : await r.rep.arrayBuffer(); }
  finally { r.liberer(); }
}

/** Télécharge une grille d'altitudes (flottants 32 bits) par tuiles. Lambert-93 uniquement. */
export async function telechargerGrille(cle, zone, res, progres = () => {}, signal) {
  const { couche } = GRILLES_IGN[cle];
  const x0 = Math.floor(zone[0] / res) * res, y0 = Math.ceil(zone[3] / res) * res;
  const w = Math.ceil((zone[2] - x0) / res), h = Math.ceil((y0 - zone[1]) / res);
  if (w * h > 64e6) throw new Error(`Zone trop grande (${w} × ${h} cellules) : réduisez la zone ou augmentez la résolution.`);
  const data = new Float32Array(w * h).fill(NaN);
  const T = 2000;
  const tuiles = [];
  for (let ti = 0; ti < h; ti += T) for (let tj = 0; tj < w; tj += T) tuiles.push([ti, tj, Math.min(T, h - ti), Math.min(T, w - tj)]);
  let n = 0, valides = 0;
  for (const [ti, tj, th, tw] of tuiles) {
    const bx0 = x0 + tj * res, by1 = y0 - ti * res;
    const bbox = [bx0, by1 - th * res, bx0 + tw * res, by1];
    progres(n / tuiles.length, `${GRILLES_IGN[cle].nom} : tuile ${n + 1}/${tuiles.length}`);
    const url = `${WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${couche}&STYLES=&CRS=EPSG:2154&BBOX=${bbox.join(',')}&WIDTH=${tw}&HEIGHT=${th}&FORMAT=image/x-bil;bits=32`;
    const buf = await lire(await requete(url, { signal, delai: 120_000 }), 'buffer');
    if (buf.byteLength !== tw * th * 4) throw new Error('Réponse inattendue du service IGN (zone hors couverture ?).');
    const v = new Float32Array(buf);
    for (let i = 0; i < th; i++) for (let j = 0; j < tw; j++) {
      let z = v[i * tw + j];
      if (z <= -9000 || z !== z) z = NaN; else valides++;
      if (cle === 'mnh' && z < 0) z = 0;
      data[(ti + i) * w + tj + j] = z;
    }
    n++;
    if (n < tuiles.length) await attendre(300);
  }
  if (!valides) throw new Error('Aucune donnée sur cette zone (LiDAR HD pas encore disponible ici ?).');
  return { x0, y0, res, w, h, data, couverture: valides / (w * h) };
}

// ── BD TOPO → symboles ISOM ──────────────────────────────────────────────

export const THEMES_BDTOPO = [
  { id: 'routes', nom: 'Routes et chemins', types: ['troncon_de_route'] },
  { id: 'batiments', nom: 'Bâtiments', types: ['batiment', 'reservoir'] },
  { id: 'eau', nom: 'Cours d\'eau et plans d\'eau', types: ['troncon_hydrographique', 'surface_hydrographique'] },
  { id: 'vegetation', nom: 'Végétation (vergers, vignes, landes, haies)', types: ['zone_de_vegetation', 'haie'] },
  { id: 'constructions', nom: 'Murs, talus, ruines', types: ['construction_lineaire', 'ligne_orographique'] },
  { id: 'reseaux', nom: 'Lignes électriques, voies ferrées', types: ['ligne_electrique', 'troncon_de_voie_ferree'] },
  { id: 'details', nom: 'Rochers, tours, croix, terrains de sport', types: ['detail_orographique', 'construction_ponctuelle', 'terrain_de_sport', 'cimetiere'] },
];

/** Symbole ISOM pour un objet BD TOPO (null = ignoré). */
export function symboleBDTOPO(type, p) {
  const n = p.nature || '';
  const sousSol = +(p.position_par_rapport_au_sol || 0) < 0;
  switch (type) {
    case 'troncon_de_route': {
      if (p.fictif || sousSol) return null;
      const imp = +p.importance || 5;
      if (/autoroutier|Quasi-autoroute|2 chaussées/.test(n)) return '502';
      if (/Route à 1 chaussée|Rond-point|Bretelle/.test(n)) return imp <= 3 ? '502' : '503';
      if (n === 'Route empierrée') return '504';
      if (n === 'Chemin') return '504';
      if (n === 'Sentier' || n === 'Escalier' || n === 'Piste cyclable') return '505';
      return null;
    }
    case 'batiment': return p.construction_legere ? '522' : '521';
    case 'reservoir': return '521';
    case 'troncon_hydrographique':
      if (sousSol || n === 'Aqueduc' || p.fictif) return null;
      if (p.fosse) return '306';
      if (p.persistance === 'Intermittent') return '306';
      if (/Entre 15 et 50|Plus de 50/.test(p.classe_de_largeur || '')) return null; // représenté en surface
      return /Entre 0 et 15/.test(p.classe_de_largeur || '') ? '304' : '305';
    case 'surface_hydrographique': return p.persistance === 'Intermittent' ? '302' : '301';
    case 'zone_de_vegetation':
      if (n === 'Verger') return '413';
      if (n === 'Vigne') return '414';
      if (n === 'Lande ligneuse') return '403';
      if (n === 'Forêt ouverte') return '404';
      return null; // bois et forêts : blanc
    case 'haie': return '410.4';
    case 'construction_lineaire':
      if (/Mur de soutènement/.test(n)) return '515';
      if (/Mur/.test(n)) return '513';
      if (/Ruines/.test(n)) return '523';
      if (/Clôture/.test(n)) return '516';
      return null;
    case 'ligne_orographique':
      if (n === 'Talus') return '104';
      if (n === 'Levée') return '105';
      if (n === 'Carrière') return '201';
      return null;
    case 'ligne_electrique': return /400|225/.test(p.voltage || '') ? '511' : '510';
    case 'troncon_de_voie_ferree': return sousSol ? null : '509';
    case 'detail_orographique':
      if (n === 'Rochers') return '205';
      if (n === 'Grotte') return '203.1';
      if (n === 'Gouffre') return '203.1';
      if (n === 'Dépression') return '111';
      return null;
    case 'construction_ponctuelle':
      if (/Antenne|Autre construction élevée|Clocher|Cheminée|Phare|Minaret/.test(n)) return '524';
      if (/Croix|Calvaire/.test(n)) return '531';
      return '530';
    case 'terrain_de_sport': return /tennis|Piste/i.test(n) ? '501' : '401';
    case 'cimetiere': return '520';
  }
  return null;
}

/** Convertit une géométrie GeoJSON (déjà en coordonnées de la carte) en objets, découpés par la zone. */
export function objetsDepuisGeometrie(g, sym, type, zone, auto) {
  const out = [];
  if (!g) return out;
  const xy = c => [c[0], c[1]];
  const lignes = l => { for (const m of decouperLigne(l.map(xy), zone)) out.push({ sym, type: 'ligne', pts: m, auto }); };
  const surface = poly => {
    const ext = decouperAnneau(poly[0].map(xy).slice(0, -1), zone);
    if (ext.length < 3 || Math.abs(aireSignee(ext)) < 1) return;
    const trous = poly.slice(1).map(r => decouperAnneau(r.map(xy).slice(0, -1), zone)).filter(r => r.length >= 3);
    out.push({ sym, type: 'surface', pts: ext, trous, auto });
  };
  const point = c => { const p = xy(c); if (p[0] >= zone[0] && p[0] <= zone[2] && p[1] >= zone[1] && p[1] <= zone[3]) out.push({ sym, type: 'point', pts: [p], auto }); };
  switch (g.type) {
    case 'Point': point(g.coordinates); break;
    case 'MultiPoint': g.coordinates.forEach(point); break;
    case 'LineString': if (type === 'surface') surface([[...g.coordinates, g.coordinates[0]]]); else lignes(g.coordinates); break;
    case 'MultiLineString': g.coordinates.forEach(lignes); break;
    case 'Polygon': if (type === 'ligne') g.coordinates.forEach(lignes); else surface(g.coordinates); break;
    case 'MultiPolygon': g.coordinates.forEach(p => type === 'ligne' ? p.forEach(lignes) : surface(p)); break;
  }
  return out;
}

/** Import BD TOPO (WFS) dans la zone. Renvoie {objets, compte, echecs} (couches non chargées). */
export async function importerBDTOPO(zone, themes, crs, symbolesTypes, progres = () => {}, signal) {
  const types = THEMES_BDTOPO.filter(t => themes.includes(t.id)).flatMap(t => t.types);
  const objets = [], compte = {}, echecs = [];
  let n = 0;
  for (const type of types) {
    progres(n++ / types.length, `BD TOPO : ${type.replace(/_/g, ' ')}…`);
    const recus = [];
    try {
      for (let debut = 0; ; debut += 5000) {
        const url = `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:${type}&SRSNAME=${crs}`
          + `&BBOX=${zone.join(',')},${crs}&OUTPUTFORMAT=application/json&COUNT=5000&STARTINDEX=${debut}`;
        const fc = await lire(await requete(url, { signal, delai: 45_000, essais: 3 }), 'json');
        recus.push(...(fc.features || []));
        if (!fc.features || fc.features.length < 5000) break;
      }
    } catch (e) {
      if (signal?.aborted) throw e;
      echecs.push(type.replace(/_/g, ' '));
      continue;
    }
    for (const f of recus) {
      const sym = symboleBDTOPO(type, f.properties || {});
      if (!sym) continue;
      const objs = objetsDepuisGeometrie(f.geometry, sym, symbolesTypes[sym], zone, 'bdtopo');
      objets.push(...objs);
      compte[sym] = (compte[sym] || 0) + objs.length;
    }
    await attendre(250);
  }
  if (echecs.length === types.length) throw new Error('BD TOPO indisponible pour le moment.');
  return { objets, compte, echecs };
}

/** Recherche de lieux (géocodage IGN). */
export async function chercherLieu(q) {
  const j = await lire(await requete(`https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(q)}&limit=6`, { delai: 15_000, essais: 2 }), 'json');
  return j.features.map(f => ({ label: f.properties.label, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
}
