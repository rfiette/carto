// Démarrage, panneau de gauche (classement, critères, favoris) et navigation.
import { etat, charger, sauver, $, $$, esc, nb, euros, duree, heures, somme, json, sansAccent, DEPS, message, REF, pluriel } from './etat.js';
import { CRITERES, MESURES, noter, passe, estParc } from './criteres.js';
import { creerCarte, colorier, activer, viser, cadrer, carte } from './carte.js';
import { ouvrirFiche } from './fiche.js';
import { analyser, chercherAuBord } from './terrains.js';

const fiche = $('#fiche');
let affiches = 60;
const pret = () => carte?.getSource('com');

// ── Classement
function trier() {
  const m = MESURES[etat.tri] || MESURES.score, q = sansAccent(etat.filtres.nom.trim());
  let l = etat.codes;
  if (q) l = l.filter(k => { const c = etat.communes[k]; return sansAccent(c.nom).includes(q) || c.cp.startsWith(q) || sansAccent(DEPS[c.dep] || '').startsWith(q); });
  else l = l.filter(k => passe(etat.communes[k]));
  return l.sort((a, b) => m.sens * (m.val(etat.communes[b]) - m.val(etat.communes[a])) || etat.communes[b].score - etat.communes[a].score);
}
function lister() {
  const l = trier(), q = etat.filtres.nom.trim(), m = MESURES[etat.tri];
  $('#compte').textContent = q ? `${pluriel(l.length, 'commune trouvée', 'communes trouvées')}, filtres ignorés` : `${pluriel(l.length, 'commune')} sur ${nb(etat.codes.length)}`;
  $('#liste').innerHTML = l.slice(0, affiches).map(k => {
    const c = etat.communes[k];
    const plus = ['score', 'prix', 'trajet'].includes(etat.tri) ? (c.eau.noms[0] ? esc(c.eau.noms[0]) : `${nb(c.alt)} m d'altitude`) : `${m.nom} : ${nb(m.val(c), m.d)} ${m.unite}`;
    return `<li><button data-commune="${k}" ${k === etat.choisi ? 'aria-current="true"' : ''}><span class="score">${c.score}</span><span class="qui"><b>${esc(c.nom)}</b> <small>${c.dep}</small>${etat.favoris[k] ? '<span class="et" aria-label="favori">★</span>' : ''}<br><span class="sec">${plus}</span></span><span class="val">${duree(c.min)}<br><span class="sec">${nb(c.prix.m2)} €/m²</span></span></button></li>`;
  }).join('') || '<li class="vide">Aucune commune avec ces filtres. Élargissez le trajet ou le prix, ou décochez un indispensable.</li>';
  $('#plus').hidden = l.length <= affiches;
}
const rafraichir = () => { lister(); if (pret()) colorier(); };

function filtres() {
  const f = etat.filtres;
  const aff = () => { $('#o-temps').textContent = `de ${duree(f.tmin)} à ${duree(f.tmax)}`; $('#o-prix').textContent = f.prix >= 8000 ? 'sans limite' : `${nb(f.prix)} €/m²`; };
  const cases = { riv: 'riv', boul: 'boul', med: 'med', marche: 'marche', parc: 'parc', frais: 'frais' };
  const poser = () => { $('#f-tmin').value = f.tmin; $('#f-tmax').value = f.tmax; $('#f-prix').value = f.prix; for (const k in cases) $('#f-' + k).checked = f[k]; aff(); };
  poser();
  let t;
  $('#filtres').oninput = e => {
    f.nom = $('#f-nom').value;
    let a = +$('#f-tmin').value, b = +$('#f-tmax').value;
    if (a > b - 5) { if (e.target.id === 'f-tmin') a = b - 5; else b = a + 5; }
    f.tmin = Math.max(0, a); f.tmax = Math.min(180, b); f.prix = +$('#f-prix').value;
    for (const k in cases) f[k] = $('#f-' + k).checked;
    poser(); affiches = 60;
    clearTimeout(t); t = setTimeout(() => { rafraichir(); sauver(); }, 60);
  };
  const opt = Object.entries(MESURES).map(([k, m]) => `<option value="${k}">${m.nom}</option>`).join('');
  $('#tri').innerHTML = $('#colorer').innerHTML = opt;
  $('#tri').onchange = e => { etat.tri = e.target.value; affiches = 60; lister(); $('.panneau').scrollTo({ top: 0 }); };
  $('#colorer').onchange = e => { etat.couleur = e.target.value; colorier(); activer('choro', true); };
  $('#plus').onclick = () => { affiches += 100; lister(); };
}

// ── Critères
function criteres() {
  const z = $('#p-criteres'), mots = ['Ignoré', 'Un peu', 'Utile', 'Important', 'Très important', 'Essentiel'];
  z.innerHTML = `<p class="intro">Réglez ce qui compte pour vous : la note de chaque commune et la carte se mettent à jour aussitôt.</p>
    <fieldset class="champ"><legend>Votre trajet idéal</legend><div class="ideal">de <select id="i-a">${[45, 60, 75, 90, 105, 120].map(m => `<option value="${m}">${duree(m)}</option>`)}</select> à <select id="i-b">${[105, 120, 135, 150, 165, 180].map(m => `<option value="${m}">${duree(m)}</option>`)}</select></div></fieldset>
    ${CRITERES.map(c => `<label class="poids"><span><b>${c.nom}</b> <output>${mots[etat.poids[c.id]]}</output></span><input type="range" min="0" max="5" value="${etat.poids[c.id]}" data-poids="${c.id}"><small>${c.aide}</small></label>`).join('')}
    <button class="secondaire" id="b-raz">Revenir aux réglages de départ</button>`;
  $('#i-a').value = etat.ideal[0]; $('#i-b').value = etat.ideal[1];
  const maj = () => { noter(); rafraichir(); favoris(); sauver(); if (etat.choisi && !fiche.hidden && !fiche.dataset.parcelle) ouvrirFiche(etat.choisi, fiche); };
  let t;
  z.oninput = e => {
    const p = e.target.dataset.poids;
    if (p) { etat.poids[p] = +e.target.value; $('output', e.target.closest('label')).textContent = mots[e.target.value]; }
    else { etat.ideal = [+$('#i-a').value, +$('#i-b').value]; if (etat.ideal[0] >= etat.ideal[1]) { etat.ideal[1] = Math.min(180, etat.ideal[0] + 30); $('#i-b').value = etat.ideal[1]; } }
    clearTimeout(t); t = setTimeout(maj, 80);
  };
  $('#b-raz').onclick = () => { for (const c of CRITERES) etat.poids[c.id] = c.poids; etat.ideal = [90, 150]; criteres(); maj(); };
}

// ── Favoris
function favoris() {
  const z = $('#p-favoris'), l = Object.keys(etat.favoris).filter(k => etat.communes[k]).sort((a, b) => (etat.favoris[b].et || 0) - (etat.favoris[a].et || 0) || etat.communes[b].score - etat.communes[a].score);
  const p = Object.entries(etat.parcelles);
  $('#nb-fav').textContent = l.length + p.length || '';
  z.innerHTML = (l.length || p.length ? '' : '<p class="intro">Ouvrez une commune puis « Ajouter aux favoris » : vous pourrez y noter vos impressions et le prix au m² vu dans les annonces, puis comparer.</p>')
    + (l.length ? `<h3>Communes</h3>${l.length > 1 ? '<button class="primaire" id="b-comparer">Comparer côte à côte</button>' : ''}<ol class="liste">${l.map(k => { const c = etat.communes[k], f = etat.favoris[k];
      return `<li><button data-commune="${k}"><span class="score">${c.score}</span><span class="qui"><b>${esc(c.nom)}</b> <small>${c.dep}</small> <span class="et">${'★'.repeat(f.et || 0)}</span><br><span class="sec">${esc((f.txt || 'Pas encore de remarque').slice(0, 70))}</span></span><span class="val">${duree(c.min)}<br><span class="sec">${f.m2 ? `vu à ${nb(f.m2)} €` : `${nb(c.prix.m2)} €/m²`}</span></span></button></li>`; }).join('')}</ol>` : '')
    + (p.length ? `<h3>Terrains</h3><ol class="liste">${p.map(([id, x]) => `<li class="ter"><button data-terrain="${esc(id)}"><span class="qui"><b>${esc(x.nom)}</b>, parcelle ${esc(x.ref)}<br><span class="sec">${nb(x.m2)} m²${x.txt ? ' · ' + esc(x.txt.slice(0, 60)) : ''}</span></span></button><button class="oter" data-oter="${esc(id)}" aria-label="Retirer la parcelle ${esc(x.ref)}">×</button></li>`).join('')}</ol>` : '')
    + `<h3>Partager entre nous</h3><p class="note">Vos favoris restent sur cet appareil. Pour les retrouver sur un autre, exportez le fichier puis importez-le là-bas : rien n'est effacé, les deux listes sont réunies.</p>
      <div class="deux"><button class="secondaire" id="b-exp">Exporter</button><label class="secondaire">Importer<input type="file" id="b-imp" accept="application/json,.json"></label></div>`;
  if ($('#b-comparer')) $('#b-comparer').onclick = () => comparer(l);
  $('#b-exp').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ favoris: etat.favoris, parcelles: etat.parcelles, poids: etat.poids, ideal: etat.ideal }, null, 1)], { type: 'application/json' }));
    a.download = `residence-favoris-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#b-imp').onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      let n = 0;
      for (const [k, f] of Object.entries(d.favoris || {})) {
        if (!etat.communes[k] || typeof f !== 'object' || !f) continue;
        const ici = etat.favoris[k], txt = String(f.txt || '').slice(0, 5000);
        etat.favoris[k] = { et: Math.max(ici?.et || 0, Math.min(5, +f.et || 0)), m2: ici?.m2 || +f.m2 || null, le: String(ici?.le || f.le || ''), txt: !ici?.txt ? txt : ici.txt.includes(txt) ? ici.txt : txt.includes(ici.txt) ? txt : ici.txt + '\n' + txt };
        n++;
      }
      for (const [k, x] of Object.entries(d.parcelles || {})) if (/^\w{14}$/.test(k) && !etat.parcelles[k] && x) { etat.parcelles[k] = { ref: String(x.ref), nom: String(x.nom), code: String(x.code), m2: +x.m2 || 0, lon: +x.lon, lat: +x.lat, txt: String(x.txt || '') }; n++; }
      sauver(); favoris(); lister(); message(`${pluriel(n, 'favori importé', 'favoris importés')}.`);
    } catch { message("Ce fichier n'est pas un export de favoris."); }
  };
}
addEventListener('favoris', () => { favoris(); lister(); });

function comparer(l) {
  const d = $('#comparer'), C = l.map(k => etat.communes[k]);
  // [libellé, texte, valeur pour repérer la meilleure, sens]
  const R = [['Note selon nos critères', c => c.score, c => c.score, 1], ['Notre coup de cœur', (c, k) => '★'.repeat(etat.favoris[k].et || 0) || '–'],
    ['Trajet', c => duree(c.min)], ['Maison au m² (ventes)', c => `${nb(c.prix.m2)} €${c.prix.src.startsWith('v') ? ' (estim.)' : ''}`, c => c.prix.m2, -1], ['Maison au m² (annonces vues)', (c, k) => euros(etat.favoris[k].m2)],
    ['Maison médiane', c => euros(c.prix.med), c => c.prix.med, -1], ['Petites rivières au village', c => `${nb(c.eau.kmv, 1)} km`, c => c.eau.kmv, 1], ["Ventes au bord de l'eau", c => c.eau.ventes, c => c.eau.ventes, 1], ['Ruisseaux à sec en été', c => c.eau.asec == null ? '–' : c.eau.asec + ' %', c => c.eau.asec ?? 999, -1],
    ['Soleil par an', c => `${nb(somme(c.cli.sol))} h`, c => somme(c.cli.sol), 1], ['Soleil le 21 décembre', c => heures(c.sol[0]), c => c.sol[0], 1], ['Jours à 30 °C et plus', c => c.cli.j30, c => c.cli.j30, -1], ['Jours de gel', c => c.cli.gel, c => c.cli.gel, -1], ['Jours de pluie', c => c.cli.jp, c => c.cli.jp, -1],
    ['Altitude', c => `${nb(c.alt)} m`], ['Parc naturel', c => estParc(c) ? esc(c.nat.pnr || c.nat.pn || c.nat.pna) : 'non'], ['Espaces naturels', c => `${c.nat.part || 0} %`, c => c.nat.part || 0, 1],
    ['Marchés, fêtes, festivals', c => (c.vie.n_marches || 0) + (c.vie.n_fetes || 0) + (c.vie.n_fest || 0), c => (c.vie.n_marches || 0) + (c.vie.n_fetes || 0) + (c.vie.n_fest || 0), 1], ['Restaurants', c => c.vie.resto || 0, c => c.vie.resto || 0, 1], ['Médecins', c => c.vie.med || 0, c => c.vie.med || 0, 1], ['Urgences', c => `${c.vie.urg} km`, c => c.vie.urg, -1],
    ["Taxe d'habitation", c => `${nb(c.vie.th, 1)} %${c.vie.sur ? ` (majorée de ${c.vie.sur} %)` : ''}`, c => c.vie.th, -1], ['Inondations depuis 1995', c => c.ris.ino, c => c.ris.ino, -1], ['Remarques', (c, k) => esc(etat.favoris[k].txt || '–')]];
  d.innerHTML = `<header><h2>Nos favoris côte à côte</h2><button class="fermer" aria-label="Fermer">×</button></header><div class="defile"><table><thead><tr><td></td>${C.map(c => `<th scope="col">${esc(c.nom)}</th>`).join('')}</tr></thead><tbody>${R.map(([t, f, v, s]) => {
    const x = v && C.map(v), m = x && (s > 0 ? Math.max(...x) : Math.min(...x)), tous = x && x.every(y => y === m);
    return `<tr><th scope="row">${t}</th>${C.map((c, i) => `<td${x && !tous && x[i] === m ? ' class="mieux"' : ''}>${f(c, l[i])}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div><p class="note">En gras et sur fond vert : la meilleure valeur de la ligne.</p>`;
  $('.fermer', d).onclick = () => d.close();
  d.showModal();
}

// ── Navigation
function vue(v) {
  document.body.dataset.vue = v;
  for (const b of $$('.bas button')) b.toggleAttribute('aria-current', b.dataset.va === v);
  if (v === 'carte') { setTimeout(() => { if (!pret()) return; if (vue.vue || etat.choisi) carte.resize(); else cadrer(); vue.vue = true; }, 30); return; }
  for (const o of ['liste', 'criteres', 'favoris']) { $('#t-' + o).setAttribute('aria-selected', o === v); $('#p-' + o).hidden = o !== v; }
}
function ouvrir(k, zoom = true) {
  if (!etat.communes[k]) return;
  etat.choisi = k;
  ouvrirFiche(k, fiche); fiche.hidden = false; fiche.scrollTop = 0;
  if (pret()) { viser(k, zoom); carte.getSource('choisie').setData({ type: 'FeatureCollection', features: [] }); }
  history.replaceState(null, '', '#' + k);
  $$('#liste button[aria-current]').forEach(b => b.removeAttribute('aria-current'));
  $(`#liste button[data-commune="${k}"]`)?.setAttribute('aria-current', 'true');
}
function fermer() {
  fiche.hidden = true; delete fiche.dataset.parcelle; etat.choisi = null;
  if (pret()) { viser(null); carte.getSource('choisie').setData({ type: 'FeatureCollection', features: [] }); }
  history.replaceState(null, '', location.pathname + location.search);
  $$('#liste button[aria-current]').forEach(b => b.removeAttribute('aria-current'));
}
const terrain = (p, ll) => { fiche.hidden = false; fiche.scrollTop = 0; delete fiche.dataset.commune; analyser(p, ll, fiche); };

document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.va) return vue(b.dataset.va);
  if (b.role === 'tab') return vue(b.id.slice(2));
  if (b.dataset.commune) return ouvrir(b.dataset.commune);
  if (b.classList.contains('fermer') && b.closest('#fiche')) return fermer();
  if (b.dataset.oter) { const x = etat.parcelles[b.dataset.oter]; if (confirm(`Retirer la parcelle ${x.ref} (${x.nom}) des favoris ?`)) { delete etat.parcelles[b.dataset.oter]; sauver(); favoris(); } return; }
  if (b.dataset.terrain) {
    const x = etat.parcelles[b.dataset.terrain], id = b.dataset.terrain;
    if (matchMedia('(max-width:800px)').matches) vue('carte');
    carte.jumpTo({ center: [x.lon, x.lat], zoom: 17 }); activer('ortho', true);
    return terrain({ idu: id, section: id.slice(8, 10), numero: id.slice(10), nom_com: x.nom, code_insee: x.code, contenance: x.m2 }, { lng: x.lon, lat: x.lat });
  }
  if (b.id === 'b-inond') { activer('inond', true); if (innerWidth <= 800) { vue('carte'); fiche.hidden = true; } message('Zones réglementées inondation affichées. Zoomez sur le secteur qui vous intéresse.'); }
  if (b.id === 'b-eau') {
    const c = etat.communes[etat.choisi];
    if (innerWidth <= 800) { vue('carte'); fiche.hidden = true; }
    activer('ortho', true); activer('ventes', true);
    carte.jumpTo({ center: [c.lon, c.lat], zoom: 14.6 });
    carte.once('idle', chercherAuBord);
  }
  if (b.id === 'b-chercher') chercherAuBord();
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#comparer').open && !fiche.hidden) fermer(); });
$('.onglets').addEventListener('keydown', e => {
  const o = ['liste', 'criteres', 'favoris'], i = o.indexOf(document.activeElement.id?.slice(2)), d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (i >= 0 && d) { const n = o[(i + d + 3) % 3]; vue(n); $('#t-' + n).focus(); }
});

// ── Démarrage
charger();
try {
  const d = await json('data/communes.json');
  etat.communes = d.communes; etat.codes = Object.keys(d.communes); etat.meta = d;
  $('#sous-titre').textContent = 'Notre résidence secondaire, à moins de 3 h de Gardanne';
  noter(); filtres(); criteres(); favoris(); lister();
  const h = location.hash.slice(1);
  if (etat.communes[h]) ouvrir(h);
  await creerCarte({ commune: k => ouvrir(k, false), parcelle: terrain });
  if (etat.choisi) viser(etat.choisi);
  document.body.dataset.pret = '1';
} catch (e) {
  console.error(e);
  $('#sous-titre').textContent = etat.codes.length ? 'La carte ne se charge pas : vérifiez la connexion puis rechargez la page.' : 'Données introuvables : ouvrez la page depuis un serveur web, pas en double-cliquant sur le fichier.';
}
