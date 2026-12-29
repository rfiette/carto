// Carte MapLibre : fonds IGN, communes colorées, couches et interactions.
import { etat, $, esc, nb, euros, duree, json, message } from './etat.js';
import { MESURES, passe } from './criteres.js';

const G = 'https://data.geopf.fr';
const RAMPE = ['#fdeedd', '#f8d3a8', '#efb170', '#dd8a45', '#b8621f', '#7c3d0d'];
const wmts = (l, f, st = 'normal') => `${G}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${l}&STYLE=${st}&FORMAT=image/${f}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
const wms = l => `https://www.georisques.gouv.fr/services?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${l}&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/png&TRANSPARENT=true`;
const vide = { type: 'FeatureCollection', features: [] };

// Couches proposées. `ids` : calques MapLibre ; `don` : fichier chargé à la première activation.
export const COUCHES = [
  { grp: 'Fond', id: 'ortho', nom: 'Photo aérienne', ids: ['ortho'] },
  { grp: 'Fond', id: 'plan', nom: 'Plan IGN détaillé', ids: ['plan'] },
  { grp: 'Repères', id: 'choro', nom: 'Couleur des communes', ids: ['com-fond'], on: true },
  { grp: 'Repères', id: 'iso', nom: 'Isochrones 1 h, 1 h 30, 2 h, 2 h 30, 3 h', ids: ['iso', 'iso-ideal', 'iso-txt'], on: true, trait: '#12403f' },
  { grp: 'Eau', id: 'riv', nom: "Cours d'eau permanents", ids: ['riv', 'riv-fines', 'riv-canaux', 'riv-txt'], on: true, trait: '#2370cd' },
  { grp: 'Eau', id: 'ventes', nom: "Maisons vendues au bord d'un ruisseau", ids: ['ventes'], don: 'ventes_eau.json', point: '#6a4ce2' },
  { grp: 'Eau', id: 'onde', nom: 'Ruisseaux à sec en été (relevés OFB)', ids: ['onde'], don: 'onde.json', point: '#dc3c3d' },
  { grp: 'Eau', id: 'inond', nom: 'Zones réglementées inondation', ids: ['inond'] },
  { grp: 'Terrain', id: 'parc', nom: 'Parcelles du cadastre (zoom proche)', ids: ['parc', 'parc-fond'], on: true, trait: '#8a5a12' },
  { grp: 'Terrain', id: 'feu', nom: 'Zones réglementées feu de forêt', ids: ['feu'] },
  { grp: 'Nature', id: 'pn', nom: 'Parcs nationaux (cœur)', ids: ['nat-pn', 'nat-pn-l'], don: 'nature_pn.geojson', trait: '#0b5a1c' },
  { grp: 'Nature', id: 'pnr', nom: 'Parcs naturels régionaux', ids: ['nat-pnr', 'nat-pnr-l'], don: 'nature_pnr.geojson', trait: '#008a17' },
  { grp: 'Nature', id: 'n2', nom: 'Natura 2000', ids: ['nat-n2', 'nat-n2-l'], don: 'nature_n2.geojson', trait: '#00a888' },
  { grp: 'Nature', id: 'rn', nom: 'Réserves et biotopes protégés', ids: ['nat-rn', 'nat-rn-l'], don: 'nature_rn.geojson', trait: '#4d7a00' },
  { grp: 'Nature', id: 'zn1', nom: 'ZNIEFF 1 (inventaire faune et flore)', ids: ['nat-zn1', 'nat-zn1-l'], don: 'nature_zn1.geojson', trait: '#7a8f3a' },
];
const REGION = [[4.0, 42.95], [7.35, 45.0]];
export const cadrer = () => { carte.resize(); carte.fitBounds(REGION, { duration: 0, padding: 10 }); };
const actives = new Set(COUCHES.filter(c => c.on).map(c => c.id));
export let carte;
let agir = {}, rivieres = vide, bornesRiv = null;
const chargees = new Set();
export const rivieresVisibles = () => rivieres;

const points = (d, props) => ({ type: 'FeatureCollection', features: d.lignes.map(l => {
  const o = Object.fromEntries(d.champs.map((c, i) => [c, l[i]]));
  return { type: 'Feature', properties: props ? props(o) : o, geometry: { type: 'Point', coordinates: [o.lon, o.lat] } }; }) });

export async function creerCarte(actions) {
  agir = actions;
  const [style, contours, iso, riv] = await Promise.all([
    json(`${G}/annexes/ressources/vectorTiles/styles/PLAN.IGN/gris.json`).catch(() => ({ version: 8, sources: {}, layers: [], glyphs: `${G}/annexes/ressources/vectorTiles/fonts/{fontstack}/{range}.pbf` })),
    json('data/contours.geojson'), json('data/isochrones.geojson'), json('data/rivieres.geojson')]);
  carte = new maplibregl.Map({ container: 'carte', style, bounds: REGION, maxZoom: 19, attributionControl: { compact: true, customAttribution: 'IGN, DVF, INPN, Météo-France, INSEE, OFB, Géorisques, DATAtourisme' } });
  window.__carte = carte;
  carte.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  carte.addControl(new maplibregl.ScaleControl(), 'bottom-right');
  await new Promise(ok => carte.once('load', ok));
  // Les couleurs des communes passent sous les routes ; photo aérienne, eau et parcelles passent au-dessus, sous les noms.
  const fond = carte.getStyle().layers;
  const sousRoutes = fond.find(l => l.type === 'symbol')?.id, txt = fond[fond.findLastIndex(l => l.type !== 'symbol') + 1]?.id;
  const src = (id, s) => carte.addSource(id, s), cal = (l, avant = txt) => carte.addLayer(l, avant);
  $('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  const cache = { visibility: 'none' };
  const police = ['Source Sans Pro Regular'];

  src('plan', { type: 'raster', tiles: [wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'png')], tileSize: 256, maxzoom: 19 });
  src('ortho', { type: 'raster', tiles: [wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'jpeg')], tileSize: 256, maxzoom: 19 });
  cal({ id: 'plan', type: 'raster', source: 'plan', layout: cache });
  cal({ id: 'ortho', type: 'raster', source: 'ortho', layout: cache });

  src('com', { type: 'geojson', data: contours, promoteId: 'c' });
  const ok = ['boolean', ['feature-state', 'ok'], false];
  const op = o => ['case', ['boolean', ['feature-state', 'survol'], false], Math.min(1, o * 1.15), ok, o, o * .12];
  cal({ id: 'com-fond', type: 'fill', source: 'com', paint: { 'fill-color': ['coalesce', ['feature-state', 'coul'], '#d9dedd'],
    'fill-opacity': ['interpolate', ['linear'], ['zoom'], 11, op(.8), 13, op(.12), 14.5, 0] } }, sousRoutes);
  cal({ id: 'com-clic', type: 'fill', source: 'com', paint: { 'fill-opacity': 0 } });

  for (const c of COUCHES.filter(c => c.grp === 'Nature')) {
    src('nat-' + c.id, { type: 'geojson', data: vide });
    cal({ id: 'nat-' + c.id, type: 'fill', source: 'nat-' + c.id, layout: cache, paint: { 'fill-color': c.trait, 'fill-opacity': .16 } });
    cal({ id: `nat-${c.id}-l`, type: 'line', source: 'nat-' + c.id, layout: cache, paint: { 'line-color': c.trait, 'line-width': 1.3 } });
  }
  for (const [id, l] of [['inond', 'SUP_INOND'], ['feu', 'SUP_FEU']]) {
    src(id, { type: 'raster', tiles: [wms(l)], tileSize: 256, minzoom: 9 });
    cal({ id, type: 'raster', source: id, layout: cache, paint: { 'raster-opacity': .55 } });
  }
  cal({ id: 'com-trait', type: 'line', source: 'com', paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, .3, 11, 1.2], 'line-opacity': .8 } });

  src('parc', { type: 'vector', tiles: [`${G}/tms/1.0.0/PCI/{z}/{x}/{y}.pbf`], minzoom: 15, maxzoom: 19 });
  cal({ id: 'parc-fond', type: 'fill', source: 'parc', 'source-layer': 'parcelle', minzoom: 14.8, paint: { 'fill-opacity': 0 } });
  cal({ id: 'parc', type: 'line', source: 'parc', 'source-layer': 'parcelle', minzoom: 14.8, paint: { 'line-color': '#b27a1c', 'line-width': .9 } });

  src('trouves', { type: 'geojson', data: vide });
  cal({ id: 'trouves', type: 'fill', source: 'trouves', paint: { 'fill-color': ['case', ['get', 'maison'], '#6a4ce2', '#ee7fac'], 'fill-opacity': .38 } });
  cal({ id: 'trouves-l', type: 'line', source: 'trouves', paint: { 'line-color': ['case', ['get', 'maison'], '#4a2fc0', '#c0417a'], 'line-width': 1.6 } });
  src('choisie', { type: 'geojson', data: vide });
  cal({ id: 'choisie', type: 'line', source: 'choisie', paint: { 'line-color': '#12403f', 'line-width': 4 } });

  src('riv', { type: 'geojson', data: riv });
  src('rivf', { type: 'geojson', data: vide });
  cal({ id: 'riv', type: 'line', source: 'riv', maxzoom: 12, paint: { 'line-color': '#2370cd', 'line-opacity': .8,
    'line-width': ['interpolate', ['linear'], ['zoom'], 7, ['case', ['==', ['get', 'g'], 1], 1.1, .25], 12, ['case', ['==', ['get', 'g'], 1], 3.5, 1.7]] } });
  cal({ id: 'riv-canaux', type: 'line', source: 'rivf', minzoom: 12, filter: ['==', ['get', 't'], 'canal'], paint: { 'line-color': '#6b8a99', 'line-width': 1.2, 'line-dasharray': [3, 2] } });
  cal({ id: 'riv-fines', type: 'line', source: 'rivf', minzoom: 12, filter: ['!=', ['get', 't'], 'canal'], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#257de0',
    'line-width': ['interpolate', ['linear'], ['zoom'], 12, ['case', ['==', ['get', 't'], 'grande'], 3, 1.6], 17, ['case', ['==', ['get', 't'], 'grande'], 9, 4.5]] } });
  cal({ id: 'riv-txt', type: 'symbol', source: 'rivf', minzoom: 13, layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-size': 12, 'text-font': police }, paint: { 'text-color': '#1757ac', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } }, undefined);

  src('iso', { type: 'geojson', data: iso });
  const ideal = ['in', ['get', 'min'], ['literal', [90, 150]]];
  cal({ id: 'iso', type: 'line', source: 'iso', filter: ['!', ideal], paint: { 'line-color': '#12403f', 'line-width': 1.2, 'line-dasharray': [3, 2], 'line-opacity': .8 } });
  cal({ id: 'iso-ideal', type: 'line', source: 'iso', filter: ideal, paint: { 'line-color': '#12403f', 'line-width': 2.6 } });
  cal({ id: 'iso-txt', type: 'symbol', source: 'iso', layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-size': 13, 'text-font': police,
    'text-field': ['match', ['get', 'min'], 60, '1 h', 90, '1 h 30', 120, '2 h', 150, '2 h 30', '3 h'] }, paint: { 'text-color': '#12403f', 'text-halo-color': '#fff', 'text-halo-width': 2 } }, undefined);
  cal({ id: 'com-choisi', type: 'line', source: 'com', filter: ['==', ['get', 'c'], ''], paint: { 'line-color': '#12403f', 'line-width': 3.2 } }, undefined);

  src('ventes', { type: 'geojson', data: vide });
  cal({ id: 'ventes', type: 'circle', source: 'ventes', layout: cache, paint: { 'circle-color': '#6a4ce2', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 2.5, 14, 8] } }, undefined);
  src('onde', { type: 'geojson', data: vide });
  cal({ id: 'onde', type: 'circle', source: 'onde', layout: cache, paint: { 'circle-color': ['step', ['get', 'pct_sec'], '#fff', 5, '#f9c3bd', 25, '#ec7f76', 60, '#b01f20'], 'circle-stroke-color': '#7d1516', 'circle-stroke-width': 1.2, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 4, 13, 9] } }, undefined);

  const m = document.createElement('div'); m.className = 'maison'; m.title = 'Gardanne'; m.textContent = 'Gardanne';
  new maplibregl.Marker({ element: m }).setLngLat(etat.meta.maison).addTo(carte);
  interactions();
  menuCouches();
  carte.on('moveend', surDeplacement);
  colorier(); surDeplacement();
}

function interactions() {
  const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
  let survol = null;
  const montrer = (e, h) => { pop.setLngLat(e.lngLat).setHTML(h).addTo(carte); };
  const infos = {
    ventes: p => `<b>${euros(p.prix)}</b>${nb(p.surface)} m², terrain ${nb(p.terrain)} m²<br>${esc(p.date)} · à environ ${p.distance} m ${p.riviere && p.riviere !== 'null' ? 'de ' + esc(p.riviere) : "d'un ruisseau"}`,
    onde: p => `<b>${esc(p.nom)}</b>${p.pct_sec} % des relevés d'été à sec${p.pct_sans_courant ? `, ${p.pct_sans_courant} % sans courant` : ''} (${p.n} relevés depuis 2020)`,
    trouves: p => `<b>Parcelle ${esc(p.ref)}</b>${nb(p.m2)} m² · ruisseau à ${p.dist} m${p.maison ? '<br>bâtiment de 50 m² ou plus' : '<br>pas de bâtiment notable'}`,
  };
  carte.on('mousemove', e => {
    const f = carte.queryRenderedFeatures(e.point, { layers: ['ventes', 'onde', 'trouves', 'com-clic'].filter(l => carte.getLayer(l)) });
    const x = f[0], id = x?.layer.id;
    const c = f.find(y => y.layer.id === 'com-clic')?.id;
    if (survol && survol !== c) carte.setFeatureState({ source: 'com', id: survol }, { survol: false });
    if (c && c !== survol) carte.setFeatureState({ source: 'com', id: c }, { survol: true });
    survol = c;
    carte.getCanvas().style.cursor = x ? 'pointer' : '';
    if (!x || matchMedia('(hover:none)').matches) return pop.remove();
    if (infos[id]) return montrer(e, infos[id](x.properties));
    if (carte.getZoom() > 13) return pop.remove();
    const o = etat.communes[c], me = MESURES[etat.couleur];
    if (!o) return pop.remove();
    montrer(e, `<b>${esc(o.nom)}</b>${duree(o.min)} · ${nb(o.prix.m2)} €/m² · note ${o.score}` + (['score', 'prix', 'trajet'].includes(etat.couleur) ? '' : `<br>${me.nom} : ${nb(me.val(o), me.d)} ${me.unite}`));
  });
  carte.on('mouseout', () => pop.remove());
  carte.on('click', e => {
    const p = carte.getZoom() >= 14.8 && actives.has('parc') && carte.queryRenderedFeatures(e.point, { layers: ['parc-fond'] })[0];
    if (p) return agir.parcelle(p.properties, e.lngLat);
    const v = carte.queryRenderedFeatures(e.point, { layers: ['ventes', 'onde'] })[0];
    if (v) { montrer(e, infos[v.layer.id](v.properties)); if (v.layer.id === 'ventes') carte.easeTo({ center: v.geometry.coordinates, zoom: Math.max(16.5, carte.getZoom()) }); return; }
    const c = carte.queryRenderedFeatures(e.point, { layers: ['com-clic'] })[0];
    if (c) agir.commune(c.id);
  });
}

/** Au-delà du zoom 12, on demande à l'IGN tous les cours d'eau permanents du secteur. */
let demande = 0;
export async function surDeplacement() {
  const z = carte.getZoom();
  $('#b-chercher').hidden = z < 14;
  if (z < 12 || !actives.has('riv')) return;
  const b = carte.getBounds();
  if (bornesRiv && b.getWest() >= bornesRiv[0] && b.getSouth() >= bornesRiv[1] && b.getEast() <= bornesRiv[2] && b.getNorth() <= bornesRiv[3]) return;
  const dx = (b.getEast() - b.getWest()) * .3, dy = (b.getNorth() - b.getSouth()) * .3, moi = ++demande;
  const z1 = [b.getWest() - dx, b.getSouth() - dy, b.getEast() + dx, b.getNorth() + dy];
  try {
    const f = await coursDeau(z1);
    if (moi !== demande) return;
    rivieres = f; bornesRiv = z1;
    carte.getSource('rivf').setData(f);
  } catch { if (moi === demande) message("L'IGN ne répond pas : cours d'eau détaillés indisponibles pour l'instant."); }
}
export const wfs = (type, [o, s, e, n], extra = {}) => json(`${G}/wfs/ows?` + new URLSearchParams({ service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: type, outputFormat: 'application/json', srsName: 'EPSG:4326', count: 5000, ...(extra.cql_filter ? {} : { bbox: `${s},${o},${n},${e},urn:ogc:def:crs:EPSG::4326` }), ...extra }));
export async function coursDeau([o, s, e, n]) {
  const f = await wfs('BDTOPO_V3:troncon_hydrographique', [], { cql_filter: `persistance='Permanent' AND BBOX(geometrie,${s},${o},${n},${e})`,
    propertyName: 'geometrie,nature,classe_de_largeur,cpx_toponyme_de_cours_d_eau,position_par_rapport_au_sol' });
  return { type: 'FeatureCollection', features: f.features.filter(x => !(+x.properties.position_par_rapport_au_sol < 0) && !/Conduit|Aqueduc/.test(x.properties.nature)).map(x => {
    const p = x.properties, l = p.classe_de_largeur || '';
    const t = /Canal|Retenue|Réservoir|Lagune|Marais/.test(p.nature) ? 'canal' : /15 et 50|Plus de 50/.test(l) ? 'grande' : 'petite';
    return { type: 'Feature', geometry: x.geometry, properties: { t, n: (p.cpx_toponyme_de_cours_d_eau || '').split('/')[0] } }; }) };
}

// ── Couleurs et légende
export function colorier() {
  const m = MESURES[etat.couleur];
  const v = etat.codes.map(k => m.val(etat.communes[k])).sort((a, b) => a - b);
  const b = [...new Set([1, 2, 3, 4, 5].map(i => v[Math.floor(v.length * i / 6)]))];
  const cl = x => { let i = 0; while (i < b.length && x >= b[i]) i++; return RAMPE[Math.round(i * 5 / b.length)]; };
  let n = 0;
  for (const k of etat.codes) {
    const c = etat.communes[k], ok = passe(c);
    n += ok;
    carte?.setFeatureState({ source: 'com', id: k }, { coul: cl(m.val(c)), ok });
  }
  $('#legende').innerHTML = `<b>${m.nom}</b> <span>${m.unite}</span><div class="ech">${[0, ...b].map((x, i) =>
    `<span><i style="background:${RAMPE[Math.round(i * 5 / b.length)]}"></i>${i ? nb(x, m.d) : 'moins'}</span>`).join('')}</div><small>Communes hors filtres estompées</small>`;
  return n;
}

function menuCouches() {
  const z = $('#couches');
  let g = '';
  z.innerHTML = COUCHES.map(c => (c.grp !== g ? `<h3>${g = c.grp}</h3>` : '') +
    `<label><input type="checkbox" value="${c.id}" ${actives.has(c.id) ? 'checked' : ''}><i style="${c.trait ? `border-top:3px solid ${c.trait}` : c.point ? `width:10px;height:10px;border-radius:50%;background:${c.point}` : ''}"></i>${c.nom}</label>`).join('');
  z.onchange = e => activer(e.target.value, e.target.checked);
  $('#b-couches').onclick = () => { z.hidden = !z.hidden; $('#b-couches').setAttribute('aria-expanded', !z.hidden); };
}
export async function activer(id, on) {
  const c = COUCHES.find(x => x.id === id);
  on ? actives.add(id) : actives.delete(id);
  const cb = $(`#couches input[value="${id}"]`); if (cb) cb.checked = on;
  if (on && (id === 'ortho' || id === 'plan')) await activer(id === 'ortho' ? 'plan' : 'ortho', false);
  for (const l of c.ids) carte.setLayoutProperty(l, 'visibility', on ? 'visible' : 'none');
  if (on && c.don && !chargees.has(id)) {
    try {
      const d = await json('data/' + c.don);
      carte.getSource(c.grp === 'Nature' ? 'nat-' + id : id).setData(d.lignes ? points(d) : d);
      chargees.add(id);
    } catch { message('Couche indisponible : ' + c.nom); }
  }
  if (on && ['inond', 'feu'].includes(id) && carte.getZoom() < 9) message('Zoomez pour voir les zones réglementées.');
  if (on && id === 'riv') surDeplacement();
}
export function viser(k, zoom = true) {
  carte.setFilter('com-choisi', ['==', ['get', 'c'], k || '']);
  const c = etat.communes[k];
  if (c && zoom) carte.flyTo({ center: [c.lon, c.lat], zoom: Math.max(11.5, Math.min(13, carte.getZoom())), duration: 900, padding: { right: innerWidth > 1100 ? 420 : 0 } });
}
