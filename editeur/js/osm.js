// Import OpenStreetMap (Overpass) → symboles ISOM. Fonctionne partout dans le monde.

import { objetsDepuisGeometrie } from './ign.js?v=1';
import { pointDansAnneau } from './geo.js?v=1';

const OVERPASS = 'https://overpass-api.de/api/interpreter';

/** Symbole ISOM d'un élément OSM (null = ignoré). geom : 'ligne' | 'surface' | 'point'. */
export function symboleOSM(t, geom) {
  if (t.tunnel && t.tunnel !== 'no') return null;
  if (t.highway) {
    const h = t.highway;
    if (geom === 'surface' && t.area === 'yes') return '501';
    if (/^(motorway|trunk|primary|secondary)(_link)?$/.test(h)) return '502';
    if (/^(tertiary|unclassified|residential|living_street|service|tertiary_link|road)$/.test(h)) return '503';
    if (h === 'track') return /grade[45]/.test(t.tracktype || '') ? '505' : '504';
    if (/^(path|footway|bridleway|cycleway|steps|pedestrian)$/.test(h)) return t.trail_visibility && /bad|horrible|no/.test(t.trail_visibility) ? '507' : '505';
    return null;
  }
  if (t.railway === 'rail' || t.railway === 'light_rail' || t.railway === 'narrow_gauge') return '509';
  if (t.power === 'line') return '511';
  if (t.power === 'minor_line' || t.aerialway) return '510';
  if (t.power === 'tower' || t.man_made === 'tower' || t.man_made === 'mast') return '524';
  if (t.building && geom === 'surface') return '521';
  if (t.waterway) {
    if (geom === 'surface' || t.waterway === 'riverbank') return '301';
    if (t.waterway === 'river' || t.waterway === 'canal') return '304';
    if (t.waterway === 'stream') return t.intermittent === 'yes' ? '306' : '305';
    if (t.waterway === 'ditch' || t.waterway === 'drain') return '306';
    return null;
  }
  if (t.natural === 'water' || t.landuse === 'reservoir' || t.landuse === 'basin') return geom === 'surface' ? (t.intermittent === 'yes' ? '302' : '301') : null;
  if (t.natural === 'wetland') return geom === 'surface' ? '308' : null;
  if (t.barrier === 'wall' || t.barrier === 'city_wall') return geom === 'point' ? null : '513';
  if (t.barrier === 'retaining_wall') return '515';
  if (t.barrier === 'fence') return geom === 'point' ? null : '516';
  if (t.barrier === 'hedge') return '410.4';
  if (t.natural === 'cliff') return '201';
  if (t.natural === 'earth_bank' || t.man_made === 'embankment') return '104';
  if (t.natural === 'tree' && geom === 'point') return '418';
  if (t.natural === 'stone' || t.natural === 'rock') return geom === 'point' ? '204' : '206';
  if (t.natural === 'bare_rock') return '214';
  if (t.natural === 'scree' || t.natural === 'shingle') return '210';
  if (t.natural === 'sand' || t.natural === 'beach') return '213';
  if (t.natural === 'cave_entrance') return '203.1';
  if (t.natural === 'spring') return '312';
  if (t.man_made === 'water_well' || t.amenity === 'fountain') return '311';
  if (t.amenity === 'parking' && geom === 'surface') return '501';
  if (geom !== 'surface') return null;
  if (t.landuse === 'meadow' || t.landuse === 'grass' || t.natural === 'grassland' || t.leisure === 'park' || t.landuse === 'recreation_ground') return '401';
  if (t.natural === 'heath') return '403';
  if (t.natural === 'scrub') return '408';
  if (t.landuse === 'farmland') return '412';
  if (t.landuse === 'orchard') return '413';
  if (t.landuse === 'vineyard') return '414';
  if (t.landuse === 'residential' || t.landuse === 'industrial' || t.landuse === 'military' || t.landuse === 'cemetery' || t.amenity === 'grave_yard') return '520';
  if (t.leisure === 'pitch') return '401';
  return null;
}

const ESTSURFACE = t => t.area === 'yes' || t.building || t.landuse || t.natural === 'water' || t.natural === 'wetland' || t.natural === 'heath' || t.natural === 'scrub'
  || t.natural === 'grassland' || t.natural === 'bare_rock' || t.natural === 'scree' || t.natural === 'sand' || t.natural === 'wood'
  || t.amenity === 'parking' || t.leisure === 'park' || t.leisure === 'pitch' || t.waterway === 'riverbank';

/** Assemble les chemins d'une relation multipolygone en anneaux fermés. */
function anneaux(membres) {
  const morceaux = membres.map(m => m.geometry.map(p => [p.lon, p.lat]));
  const fermes = [];
  while (morceaux.length) {
    let a = morceaux.shift();
    let progresse = true;
    while (progresse && (a[0][0] !== a.at(-1)[0] || a[0][1] !== a.at(-1)[1])) {
      progresse = false;
      for (let i = 0; i < morceaux.length; i++) {
        const b = morceaux[i], fin = a.at(-1);
        if (b[0][0] === fin[0] && b[0][1] === fin[1]) a = a.concat(b.slice(1));
        else if (b.at(-1)[0] === fin[0] && b.at(-1)[1] === fin[1]) a = a.concat(b.slice(0, -1).reverse());
        else continue;
        morceaux.splice(i, 1); progresse = true; break;
      }
    }
    if (a.length >= 4) fermes.push(a);
  }
  return fermes;
}

/** Import Overpass. proj : {versProj, versGeo}. */
export async function importerOSM(zone, proj, symbolesTypes, progres = () => {}, signal) {
  const coins = [[zone[0], zone[1]], [zone[2], zone[1]], [zone[2], zone[3]], [zone[0], zone[3]]].map(([x, y]) => proj.versGeo(x, y));
  const s = Math.min(...coins.map(c => c[1])), n = Math.max(...coins.map(c => c[1]));
  const w = Math.min(...coins.map(c => c[0])), e = Math.max(...coins.map(c => c[0]));
  const bb = `${s},${w},${n},${e}`;
  const requete = `[out:json][timeout:90];(
    way[highway](${bb}); way[railway](${bb}); way[power](${bb}); way[aerialway](${bb}); way[building](${bb});
    way[waterway](${bb}); way[natural](${bb}); way[landuse](${bb}); way[barrier](${bb}); way[amenity=parking](${bb});
    way[leisure](${bb}); way[man_made](${bb});
    relation[type=multipolygon][~"^(natural|landuse|building|waterway|leisure)$"~"."](${bb});
    node[natural~"^(tree|stone|rock|cave_entrance|spring)$"](${bb}); node[power=tower](${bb}); node[man_made~"^(tower|mast|water_well)$"](${bb});
  );out geom;`;
  progres(0.1, 'OpenStreetMap : requête Overpass…');
  const rep = await fetch(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: requete }), signal });
  if (!rep.ok) throw new Error(`Overpass indisponible (${rep.status}).`);
  const j = await rep.json();
  progres(0.7, 'OpenStreetMap : conversion…');
  const P = c => proj.versProj(c[0], c[1]);
  const objets = [], compte = {};
  const ajouter = (sym, g) => {
    const objs = objetsDepuisGeometrie(g, sym, symbolesTypes[sym], zone, 'osm');
    objets.push(...objs); compte[sym] = (compte[sym] || 0) + objs.length;
  };
  for (const el of j.elements || []) {
    const t = el.tags || {};
    if (el.type === 'node') {
      const sym = symboleOSM(t, 'point');
      if (sym && symbolesTypes[sym] === 'point') ajouter(sym, { type: 'Point', coordinates: P([el.lon, el.lat]) });
    } else if (el.type === 'way' && el.geometry) {
      const c = el.geometry.map(p => P([p.lon, p.lat]));
      const ferme = c.length > 3 && c[0][0] === c.at(-1)[0] && c[0][1] === c.at(-1)[1];
      const geom = ferme && ESTSURFACE(t) ? 'surface' : 'ligne';
      const sym = symboleOSM(t, geom);
      if (!sym) continue;
      const type = symbolesTypes[sym];
      if (type === 'surface' && ferme) ajouter(sym, { type: 'Polygon', coordinates: [c] });
      else if (type === 'ligne') ajouter(sym, { type: 'LineString', coordinates: c });
    } else if (el.type === 'relation' && el.members) {
      const sym = symboleOSM(t, 'surface');
      if (!sym || symbolesTypes[sym] !== 'surface') continue;
      const ext = anneaux(el.members.filter(m => m.type === 'way' && m.role !== 'inner' && m.geometry));
      const int = anneaux(el.members.filter(m => m.type === 'way' && m.role === 'inner' && m.geometry));
      const exts = ext.map(a => a.map(P)), ints = int.map(r => r.map(P));
      for (const a of exts) ajouter(sym, { type: 'Polygon', coordinates: [a, ...ints.filter(r => pointDansAnneau(r[0], a))] });
    }
  }
  return { objets, compte };
}
