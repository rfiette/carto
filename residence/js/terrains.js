// Analyse d'un terrain : ruisseau, dénivelé, soleil avec le relief, zonage du PLU. Et recherche des parcelles au bord de l'eau.
import { etat, sauver, $, esc, nb, heures, json, message } from './etat.js';
import { carte, wfs, coursDeau } from './carte.js';
import { repere, distSeg, distAnneauLigne, anneaux, lignes, centre, aire, dansAnneau, soleil, ensoleillement } from './geo.js';
import { horizon } from './graphiques.js';

const ALTI = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json';
async function altitudes(pts) {
  const r = await json(ALTI, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    lon: pts.map(p => p[0].toFixed(6)).join('|'), lat: pts.map(p => p[1].toFixed(6)).join('|'), resource: 'ign_rge_alti_wld', delimiter: '|', zonly: 'true' }) });
  return r.elevations;
}
const autour = ([lon, lat], m) => { const a = m / 110574, o = a / Math.cos(lat * Math.PI / 180); return [lon - o, lat - a, lon + o, lat + a]; };
const depuis = ([lon, lat]) => { const k = Math.cos(lat * Math.PI / 180); return ([x, y]) => [lon + x / (111320 * k), lat + y / 110574]; };

/** Ruisseau le plus proche de la parcelle (anneaux en lon/lat). */
function plusProche(ans, riv, proj) {
  let m = { d: Infinity };
  const pa = ans.map(a => a.map(proj));
  for (const f of riv.features) {
    if (f.properties.t === 'canal') continue;
    for (const l of lignes(f.geometry)) {
      const pl = l.map(proj);
      for (const a of pa) { const d = distAnneauLigne(a, pl); if (d < m.d) m = { d, f, pl }; }
    }
  }
  return m;
}

export async function analyser(props, lngLat, panneau) {
  const idu = props.idu, ref = `${props.section} ${String(props.numero).replace(/^0+/, '')}`;
  const c = etat.communes[props.code_insee];
  const actuel = () => panneau.dataset.parcelle === idu;
  panneau.dataset.parcelle = idu;
  const lien = [lngLat.lng, lngLat.lat].map(v => v.toFixed(5));
  panneau.innerHTML = `<header class="f-tete"><button class="fermer" aria-label="Fermer">×</button><p class="sur">${esc(props.nom_com)} · parcelle ${esc(ref)}</p>
    <h2>${nb(props.contenance)} m² de terrain</h2></header>
    <section id="a-eau"><h3>L'eau</h3><p class="att">Mesure de la distance au ruisseau…</p></section>
    <section id="a-sol"><h3>Le soleil, montagnes comprises</h3><p class="att">Calcul de l'horizon sur 20 km…</p></section>
    <section id="a-plu"><h3>Constructible ?</h3><p class="att">Lecture du plan local d'urbanisme…</p></section>
    <section><h3>Vérifier</h3><ul class="liens">
      <li><a target="_blank" rel="noopener" href="https://www.georisques.gouv.fr/mes-risques/connaitre-les-risques-pres-de-chez-moi">Rapport de risques officiel (Géorisques)</a></li>
      <li><a target="_blank" rel="noopener" href="https://www.geoportail-urbanisme.gouv.fr/map/#tile=1&lon=${lien[0]}&lat=${lien[1]}&zoom=17">Règles d'urbanisme (Géoportail)</a></li>
      <li><a target="_blank" rel="noopener" href="https://app.dvf.etalab.gouv.fr/">Ventes passées de la parcelle (DVF)</a></li>
      <li><a target="_blank" rel="noopener" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lien[1]},${lien[0]}">Vue depuis la rue</a></li></ul>
      ${c ? `<button class="lien" data-commune="${esc(props.code_insee)}">Voir la fiche de ${esc(c.nom)}</button>` : ''}</section>
    <section><h3>Garder ce terrain</h3><textarea id="a-note" rows="2" placeholder="Ce qui nous plaît, l'annonce, le contact…">${esc(etat.parcelles[idu]?.txt || '')}</textarea>
      <button class="primaire" id="a-garder">${etat.parcelles[idu] ? 'Mettre à jour' : 'Ajouter aux favoris'}</button></section>`;
  const mettre = (id, h) => { if (actuel()) $(id, panneau).innerHTML = h; };
  $('#a-garder', panneau).onclick = () => {
    etat.parcelles[idu] = { ...etat.parcelles[idu], ref, nom: props.nom_com, code: props.code_insee, m2: props.contenance, lon: lngLat.lng, lat: lngLat.lat, txt: $('#a-note', panneau).value };
    sauver(); message(`Parcelle ${ref} gardée dans vos favoris.`); $('#a-garder', panneau).textContent = 'Mettre à jour';
    dispatchEvent(new Event('favoris'));
  };

  let geom, pt = [lngLat.lng, lngLat.lat];
  try {
    const f = (await wfs('CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle', [], { cql_filter: `idu='${idu.replace(/\W/g, '')}'` })).features[0];
    geom = f.geometry; pt = centre(anneaux(geom).sort((a, b) => b.length - a.length)[0]);
    if (actuel()) carte.getSource('choisie').setData(f);
  } catch { /* on continue avec le point cliqué */ }
  const proj = repere(...pt), retour = depuis(pt);

  // Eau
  coursDeau(autour(pt, 700)).then(async riv => {
    const ans = geom ? anneaux(geom) : [[pt, pt]];
    const m = plusProche(ans, riv, proj);
    if (!m.f || m.d > 700) return mettre('#a-eau', "<h3>L'eau</h3><p>Aucun cours d'eau permanent à moins de 700 m.</p>");
    let p = [Infinity, [0, 0]];
    for (let i = 1; i < m.pl.length; i++) { const d = distSeg([0, 0], m.pl[i - 1], m.pl[i]); if (d[0] < p[0]) p = d; }
    const [za, zb] = await altitudes([pt, retour(p[1])]);
    const h = za - zb, bord = m.d <= 10;
    mettre('#a-eau', `<h3>L'eau</h3><p class="fort ${bord ? 'oui' : ''}">${bord ? 'Le terrain borde' : `À ${nb(m.d)} m`} ${bord ? '' : 'de '}${esc(m.f.properties.n || (m.f.properties.t === 'grande' ? 'une grande rivière' : 'un petit cours d\'eau'))}.</p>
      <p>${bord && m.d > 1 ? `Le milieu du lit est à ${nb(m.d)} m de la limite. ` : ''}${m.f.properties.t === 'grande' ? 'Rivière de plus de 15 m de large.' : 'Moins de 15 m de large, permanent selon l\'IGN.'} Le milieu du terrain est ${h >= 0 ? `${nb(h, 1)} m au-dessus` : `${nb(-h, 1)} m au-dessous`} de l'eau.</p>
      ${h < 3 && m.d < 80 ? "<p class=\"alerte\"><b>À vérifier : inondation.</b> Moins de 3 m au-dessus d'un cours d'eau proche. Regardez la couche « Zones réglementées inondation » et demandez l'état des risques.</p>" : ''}`);
  }).catch(() => mettre('#a-eau', "<h3>L'eau</h3><p>L'IGN ne répond pas. Réessayez dans un instant.</p>"));

  // Soleil
  const az = [], dist = [];
  for (let a = 50; a <= 310; a += 5) az.push(a);
  for (let d = 60; d < 20000; d *= 1.17) dist.push(d);
  const rayon = az.flatMap(a => dist.map(d => retour([Math.sin(a * Math.PI / 180) * d, Math.cos(a * Math.PI / 180) * d])));
  altitudes([pt, ...rayon]).then(z => {
    const z0 = z[0] + 1.6;
    const hor = az.map((a, i) => [a, Math.max(0, ...dist.map((d, j) => { const v = z[1 + i * dist.length + j]; return v < -500 ? 0 : Math.atan((v - z0 - d * d / 14.6e6) / d) * 180 / Math.PI; }))]);
    const S = [['21 juin', 23.44], ['21 mars', 0], ['21 déc.', -23.44]].map(([nom, decl]) => {
      const pts = []; for (let h = -8; h <= 8; h += .25) pts.push(soleil(pt[1], decl, h));
      return { nom, pts, ...ensoleillement(pt[1], decl, hor) }; });
    const hv = S[2].heures;
    mettre('#a-sol', `<h3>Le soleil, montagnes comprises</h3><dl class="trio">${S.map(s => `<div><dt>${s.nom}</dt><dd>${heures(s.heures)}</dd></div>`).join('')}</dl>${horizon(hor, S)}
      <p class="note">${hv < 4 ? '<b>Terrain sombre en hiver.</b> ' : ''}Soleil direct possible par ciel dégagé. Les arbres et les maisons voisines ne sont pas comptés. Altitude : ${nb(z[0])} m.</p>`);
  }).catch(() => mettre('#a-sol', "<h3>Le soleil, montagnes comprises</h3><p>Le service d'altitude de l'IGN ne répond pas. Réessayez dans un instant.</p>"));

  // Urbanisme
  json('https://apicarto.ign.fr/api/gpu/zone-urba?' + new URLSearchParams({ geom: JSON.stringify({ type: 'Point', coordinates: pt }) })).then(r => {
    const p = r.features[0]?.properties;
    const sens = { U: 'Zone urbaine : en principe constructible.', AU: 'Zone à urbaniser : constructible sous conditions.', A: 'Zone agricole : construction neuve en général interdite, extension limitée.', N: 'Zone naturelle : construction neuve en général interdite, extension limitée.' };
    mettre('#a-plu', `<h3>Constructible ?</h3>` + (p ? `<p class="fort">Zone ${esc(p.libelle)}</p><p>${sens[(p.typezone || '').replace(/^AU.*/, 'AU').replace(/^(N|A)[a-z].*/, '$1')] || ''} ${esc(p.libelong || '')}</p>`
      : "<p>Pas de plan numérisé ici (carte communale ou règlement national). Demandez à la mairie.</p>"));
  }).catch(() => mettre('#a-plu', '<h3>Constructible ?</h3><p>Le service des plans d\'urbanisme ne répond pas. Réessayez dans un instant.</p>'));
}

/** Parcelles de 300 à 20 000 m² à moins de 10 m d'une petite rivière permanente, dans la vue. */
export async function chercherAuBord() {
  const b = carte.getBounds(), z = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  const bt = $('#b-chercher');
  bt.disabled = true; bt.textContent = 'Recherche en cours…';
  try {
    const [par, bat, riv] = await Promise.all([
      wfs('CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle', z, { propertyName: 'geom,idu,section,numero,contenance' }),
      wfs('BDTOPO_V3:batiment', z, { propertyName: 'geometrie,usage_1,usage_2,construction_legere' }), coursDeau(z)]);
    const proj = repere((z[0] + z[2]) / 2, (z[1] + z[3]) / 2);
    const boite = l => { const o = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of l) { o[0] = Math.min(o[0], x); o[1] = Math.min(o[1], y); o[2] = Math.max(o[2], x); o[3] = Math.max(o[3], y); } return o; };
    const eau = riv.features.filter(f => f.properties.t === 'petite').flatMap(f => lignes(f.geometry)).map(l => l.map(proj)).map(l => [l, boite(l)]);
    
    // L'usage n'est pas renseigné partout (« Indifférencié » dans la Drôme) : on retient les bâtiments en dur d'au moins 50 m² au sol.
    const maisons = bat.features.filter(({ properties: p, geometry: g }) => !p.construction_legere
      && [p.usage_1, p.usage_2].some(u => u === 'Résidentiel' || u === 'Indifférencié') && aire(anneaux(g)[0].map(proj)) >= 50).map(f => centre(anneaux(f.geometry)[0]));
    const out = [];
    for (const f of par.features) {
      const p = f.properties;
      if (p.contenance < 300 || p.contenance > 20000) continue;
      let d = Infinity;
      for (const a of anneaux(f.geometry)) {
        const pa = a.map(proj), ba = boite(pa);
        for (const [l, bl] of eau) if (bl[0] - 10 < ba[2] && bl[2] + 10 > ba[0] && bl[1] - 10 < ba[3] && bl[3] + 10 > ba[1]) d = Math.min(d, distAnneauLigne(pa, l));
      }
      if (d > 10) continue;
      const maison = maisons.some(m => anneaux(f.geometry).some(a => dansAnneau(m, a)));
      out.push({ type: 'Feature', geometry: f.geometry, properties: { ref: `${p.section} ${p.numero.replace(/^0+/, '')}`, m2: p.contenance, dist: Math.round(d), maison } });
    }
    carte.getSource('trouves').setData({ type: 'FeatureCollection', features: out });
    const m = out.filter(f => f.properties.maison).length;
    message(out.length ? `${out.length} terrains à moins de 10 m d'une petite rivière permanente : ${m} avec un bâtiment de 50 m² ou plus (violet), ${out.length - m} sans (rose). Cliquez sur un terrain pour l'analyser.`
      + (par.features.length >= 5000 ? ' Secteur très dense : zoomez pour être complet.' : '') : "Aucun terrain au bord d'une petite rivière permanente dans cette vue.", 12000);
  } catch { message("L'IGN ne répond pas. Réessayez dans un instant."); }
  bt.disabled = false; bt.textContent = "Chercher les terrains au bord de l'eau ici";
}
