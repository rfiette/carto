// Fiche d'une commune.
import { etat, sauver, REF, $, esc, nb, euros, duree, heures, somme, json, MOIS, DEPS, pluriel, message } from './etat.js';
import { CRITERES, estParc } from './criteres.js';
import { barres, temperatures, evolution } from './graphiques.js';

const ecart = (v, r, unite, d = 0) => { const e = v - r; return Math.abs(e) < (d ? .05 : .5) ? 'comme à Gardanne' : `${e > 0 ? '+' : '−'}${nb(Math.abs(e), d)} ${unite} par rapport à Gardanne`; };
const chiffre = (t, v, s = '') => `<div><dt>${t}</dt><dd>${v}</dd>${s ? `<small>${s}</small>` : ''}</div>`;
const liste = a => `<ul class="pastilles">${a.map(x => `<li>${x}</li>`).join('')}</ul>`;
const url = u => { const x = /^https?:\/\//i.test(u) ? u : u ? 'https://' + u : ''; try { return new URL(x).href; } catch { return ''; } };

export function ouvrirFiche(k, f) {
  const c = etat.communes[k], g = etat.communes[REF], v = c.vie, e = c.eau, p = c.prix, fav = etat.favoris[k] || {};
  delete f.dataset.parcelle; f.dataset.commune = k;
  const estime = p.src.startsWith('voisinage');
  const nat = [];
  if (c.nat.pn) nat.push(`Parc national : ${esc(c.nat.pn)} (cœur)`);
  if (c.nat.pna) nat.push(`Parc national : ${esc(c.nat.pna)} (aire d'adhésion)`);
  if (c.nat.pnr) nat.push(`Parc naturel régional ${esc(c.nat.pnr)}`);
  const n2 = Math.max(c.nat.p_n2h || 0, c.nat.p_n2o || 0);
  if (n2) nat.push(`Natura 2000 : ${n2} % de la commune`);
  if (c.nat.p_zn1) nat.push(`ZNIEFF 1 : ${c.nat.p_zn1} %`);
  if (c.nat.p_rnn || c.nat.p_rnr) nat.push('Réserve naturelle');
  if (c.nat.p_apb) nat.push('Arrêté de protection de biotope');
  const serv = [['boul', 'boulangerie', 'boulangeries'], ['epi', 'épicerie ou supérette', 'épiceries ou supérettes'], ['super', 'supermarché', 'supermarchés'], ['resto', 'restaurant', 'restaurants'], ['med', 'médecin généraliste', 'médecins généralistes'],
    ['pharma', 'pharmacie', 'pharmacies'], ['poste', 'point poste', 'points poste'], ['essence', 'station-service', 'stations-service'], ['cine', 'cinéma', 'cinémas'], ['biblio', 'bibliothèque', 'bibliothèques'], ['gare', 'gare', 'gares']];
  const la = serv.filter(s => v[s[0]]).map(s => pluriel(v[s[0]], s[1], s[2])), non = serv.filter(s => !v[s[0]] && ['boul', 'epi', 'med', 'pharma'].includes(s[0]) && !(s[0] === 'epi' && v.super)).map(s => s[1]);
  const nomUrl = encodeURIComponent(c.nom), sol = somme(c.cli.sol), rr = somme(c.cli.rr);

  f.innerHTML = `
  <header class="f-tete"><button class="fermer" aria-label="Fermer">×</button>
    <p class="sur">${esc(DEPS[c.dep] || c.dep)} · ${esc(c.cp)}${v.pbv ? ' · Plus beaux villages de France' : ''}</p>
    <h2>${esc(c.nom)}</h2>
    <p>${duree(c.min)} de Gardanne (${nb(c.km)} km) · ${nb(c.alt)} m d'altitude · ${pluriel(c.pop, 'habitant')}</p>
    <div class="note-g"><strong>${c.score}</strong><span>sur 100, selon vos critères</span>
      <button class="primaire" id="b-fav" aria-pressed="${!!etat.favoris[k]}">${etat.favoris[k] ? '★ Dans nos favoris' : '☆ Ajouter aux favoris'}</button></div>
  </header>
  <section class="perso" id="perso" ${etat.favoris[k] ? '' : 'hidden'}>
    <h3>Nos notes</h3>
    <div class="etoiles" role="radiogroup" aria-label="Notre coup de cœur">${[1, 2, 3, 4, 5].map(i => `<button role="radio" data-et="${i}" aria-checked="${fav.et === i}" aria-label="${i} sur 5">${i <= (fav.et || 0) ? '★' : '☆'}</button>`).join('')}</div>
    <label>Prix au m² constaté dans les annonces <span class="unite"><input type="number" id="n-m2" min="0" step="50" inputmode="numeric" value="${fav.m2 || ''}" placeholder="${p.m2}"> €/m²</span></label>
    <label>Remarques <textarea id="n-txt" rows="3" placeholder="Visites, impressions, agences, rues qui nous plaisent…">${esc(fav.txt || '')}</textarea></label>
  </section>
  <section><h3>Pourquoi cette note</h3><div class="detail">${CRITERES.map(cr => `<div class="${etat.poids[cr.id] ? '' : 'nul'}" title="${esc(cr.aide)}"><span>${cr.nom}</span><i><b style="width:${c.notes[cr.id]}%"></b></i><em>${c.notes[cr.id]}</em></div>`).join('')}</div></section>

  <section><h3>Les prix</h3>
    <dl class="duo">${chiffre('Maison, au m²', `${nb(p.m2)} €`, estime ? `Estimation : trop peu de ventes ici, médiane à ${esc(p.src.replace('voisinage ', ''))} à la ronde` : p.q ? `la moitié entre ${nb(p.q[0])} et ${nb(p.q[1])} €` : `ventes sur ${esc(p.src)}`)}
      ${chiffre('Maison médiane', euros(p.med), p.ter ? `terrain médian ${nb(p.ter)} m²` : '')}
      ${p.tab ? chiffre('Terrain à bâtir', `${nb(p.tab[0])} €/m²`, pluriel(p.tab[1], 'vente')) : ''}${p.app ? chiffre('Appartement', `${nb(p.app[0])} €/m²`, pluriel(p.app[1], 'vente')) : ''}</dl>
    ${evolution(p.an)}
    <p class="note">Prix médians des ventes réelles (DVF, ${etat.meta.dvf.join(' à ')}), ${pluriel(p.n, 'maison vendue', 'maisons vendues')} dans la commune.</p>
    <ul class="liens"><li><a target="_blank" rel="noopener" href="https://www.leboncoin.fr/recherche?category=9&real_estate_type=1&locations=${nomUrl}_${esc(c.cp)}">Maisons à vendre sur Leboncoin</a></li>
      <li><a target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent(`maison à vendre ${c.nom} ${c.cp} rivière`)}">Annonces « ${esc(c.nom)} rivière » sur le web</a></li></ul></section>

  <section><h3>La rivière</h3>
    <dl class="duo">${chiffre('Près du village', `${nb(e.kmv, 1)} km`, 'de petits cours d\'eau permanents à moins de 1,5 km')}${chiffre('Le plus proche', e.dv < 1000 ? `${nb(e.dv)} m` : `${nb(e.dv / 1000, 1)} km`, 'de la mairie')}
      ${chiffre("Maisons au bord de l'eau", e.ventes ? pluriel(e.ventes, 'vente') : 'aucune vente', e.part ? `${nb(e.part, 1)} % des maisons vendues en 5 ans` : 'repérée en 5 ans')}
      ${e.asec != null ? chiffre('À sec en été', `${e.asec} %`, "des relevés de l'OFB aux alentours") : ''}</dl>
    ${e.noms.length ? liste(e.noms.map(esc)) : '<p>Pas de petit cours d\'eau permanent nommé.</p>'}
    ${e.asec >= 30 ? '<p class="alerte"><b>Ruisseaux souvent à sec en été.</b> Allez voir le terrain en août.</p>' : ''}
    <button class="lien" id="b-eau">Voir les terrains au bord de l'eau sur la carte</button></section>

  <section><h3>Soleil et climat</h3>
    <dl class="duo">${chiffre('Ensoleillement', `${nb(sol)} h/an`, ecart(sol, somme(g.cli.sol), 'h'))}${chiffre('Soleil le 21 décembre', heures(c.sol[0]), 'direct possible au village, montagnes comprises')}
      ${chiffre('Jours à 30 °C et plus', nb(c.cli.j30), ecart(c.cli.j30, g.cli.j30, 'jours'))}${chiffre('Jours de gel', nb(c.cli.gel), ecart(c.cli.gel, g.cli.gel, 'jours'))}
      ${chiffre('Pluie', `${nb(rr)} mm/an`, `${c.cli.jp} jours de pluie`)}${chiffre('Neige', c.cli.nei < 5 ? 'rare' : `${nb(c.cli.nei)} mm/an`, c.cli.nei < 5 ? '' : 'en équivalent eau')}</dl>
    <h4>Températures <span class="cle"><i class="k2"></i>après-midi <i class="k1"></i>nuit <i class="kr"></i>Gardanne</span></h4>${temperatures(MOIS, c.cli.tn, c.cli.tx, g.cli)}
    <h4>Soleil, en heures par mois <span class="cle"><i class="kr"></i>Gardanne</span></h4>${barres('Ensoleillement par mois', MOIS.map(m => m[0].toUpperCase()), c.cli.sol, { ref: g.cli.sol, unite: 'h', classe: 's-sol' })}
    <h4>Pluie, en mm par mois <span class="cle"><i class="kr"></i>Gardanne</span></h4>${barres('Pluie par mois', MOIS.map(m => m[0].toUpperCase()), c.cli.rr, { ref: g.cli.rr, unite: 'mm', classe: 's-pl' })}
    <details><summary>Voir les chiffres</summary><table><thead><tr><th>Mois<th>Nuit<th>Après-midi<th>Soleil<th>Pluie</tr></thead><tbody>${MOIS.map((m, i) => `<tr><th>${m}<td>${nb(c.cli.tn[i], 1)} °C<td>${nb(c.cli.tx[i], 1)} °C<td>${c.cli.sol[i]} h<td>${c.cli.rr[i]} mm</tr>`).join('')}</tbody></table></details>
    <p class="note">Moyennes 2015-2024 estimées à l'altitude du village d'après Météo-France.</p></section>

  <section><h3>La nature</h3>${nat.length ? liste(nat) : '<p>Pas d\'espace naturel protégé ou inventorié notable dans la commune.</p>'}</section>

  <section><h3>La vie sur place</h3>
    ${v.marches ? `<h4>Marchés</h4>${liste(v.marches.map(esc))}` : ''}
    ${v.fest ? `<h4>Festivals</h4>${liste(v.fest.map(x => url(x[2]) ? `<a target="_blank" rel="noopener" href="${esc(url(x[2]))}">${esc(x[0])}</a>` : esc(x[0])))}` : ''}
    ${v.fetes ? `<h4>Fêtes et sorties${v.n_fetes > v.fetes.length ? ` (${v.n_fetes} au total)` : ''}</h4>${liste(v.fetes.map(esc))}` : ''}
    <h4>À l'agenda</h4><div id="agenda"><p class="att">Recherche des prochains événements…</p></div></section>

  <section><h3>Au quotidien</h3>${la.length ? liste(la) : '<p>Aucun commerce recensé.</p>'}${non.length ? `<p>Sans ${non.join(', sans ')}.</p>` : ''}
    <dl class="duo">${chiffre('Urgences', `${v.urg} km`, "à vol d'oiseau")}${chiffre('Fibre', v.fibre != null ? `${v.fibre} %` : '–', 'des logements raccordables à 1 Gbit/s')}
    ${chiffre('Résidences secondaires', `${v.rs} %`, 'des logements')}${chiffre('Logements vacants', `${v.vac} %`)}</dl></section>

  <section><h3>Impôts d'une résidence secondaire</h3>
    <dl class="duo">${chiffre("Taxe d'habitation", `${nb(v.th, 1)} %`, ecart(v.th, g.vie.th, 'points', 1))}${chiffre('Taxe foncière', `${nb(v.tf, 1)} %`, ecart(v.tf, g.vie.tf, 'points', 1))}
    ${v.sur ? chiffre('Majoration', `+${v.sur} %`, "sur la part communale de la taxe d'habitation") : ''}</dl>
    <p class="note">Taux 2025 appliqués à la valeur locative du logement. Demandez au vendeur ses derniers avis d'imposition.</p></section>

  <section><h3>Les risques</h3>
    <p>${c.ris.ino ? `<b>${pluriel(c.ris.ino, 'inondation reconnue', 'inondations reconnues')}</b> catastrophe naturelle depuis 1995, la dernière en ${c.ris.der}.` : 'Aucune inondation reconnue catastrophe naturelle depuis 1995.'}${c.ris.sec ? ` ${pluriel(c.ris.sec, 'sécheresse')} (sols argileux, fissures).` : ''}</p>
    ${c.ris.r.length ? liste(c.ris.r.map(r => ({ ino: 'Inondation', feu: 'Feu de forêt', mvt: 'Mouvement de terrain', ind: 'Risque industriel', nuc: 'Risque nucléaire', bar: "Rupture de barrage" }[r]))) : ''}
    <button class="lien" id="b-inond">Afficher les zones réglementées inondation</button></section>

  <section><h3>Aller plus loin</h3><ul class="liens">
    <li><a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin=Gardanne&destination=${c.lat},${c.lon}">Itinéraire depuis Gardanne</a></li>
    <li><a target="_blank" rel="noopener" href="https://fr.wikipedia.org/w/index.php?search=${encodeURIComponent(`${c.nom} commune ${DEPS[c.dep] || ''}`)}">Wikipédia</a></li>
    <li><a target="_blank" rel="noopener" href="https://www.google.com/search?tbm=isch&q=${encodeURIComponent(`${c.nom} ${DEPS[c.dep] || ''} village`)}">Photos du village</a></li></ul></section>`;

  const garder = () => {
    if (etat.favoris[k]) Object.assign(etat.favoris[k], { m2: +$('#n-m2', f).value || null, txt: $('#n-txt', f).value });
    sauver(); dispatchEvent(new Event('favoris'));
  };
  $('#b-fav', f).onclick = () => {
    if (etat.favoris[k]) {
      const a = etat.favoris[k];
      if ((a.txt || a.m2 || a.et) && !confirm(`Retirer ${c.nom} des favoris et effacer vos notes ?`)) return;
      delete etat.favoris[k];
    } else etat.favoris[k] = { et: 0, txt: '', m2: null, le: new Date().toISOString().slice(0, 10) };
    sauver(); dispatchEvent(new Event('favoris'));
    const haut = f.scrollTop; ouvrirFiche(k, f); f.scrollTop = haut;
  };
  $('.etoiles', f).onclick = ev => {
    const n = +ev.target.dataset.et; if (!n) return;
    const a = etat.favoris[k]; a.et = a.et === n ? 0 : n;
    f.querySelectorAll('[data-et]').forEach(b => { b.textContent = +b.dataset.et <= a.et ? '★' : '☆'; b.setAttribute('aria-checked', +b.dataset.et === a.et); });
    garder();
  };
  $('#n-m2', f).onchange = $('#n-txt', f).oninput = garder;
  agenda(k, f);
}

async function agenda(k, f) {
  let h;
  try {
    const r = await json('https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/records?' + new URLSearchParams({
      where: `location_insee="${k}" and lastdate_end>=now()`, order_by: 'firstdate_begin', limit: 8, select: 'title_fr,daterange_fr,canonicalurl' }));
    h = r.results.length ? `<ul class="agenda">${r.results.map(x => `<li><a target="_blank" rel="noopener" href="${esc(url(x.canonicalurl || ''))}">${esc(x.title_fr)}</a><small>${esc(x.daterange_fr)}</small></li>`).join('')}</ul>` : '<p>Rien d\'annoncé sur OpenAgenda en ce moment.</p>';
  } catch { h = '<p>OpenAgenda ne répond pas pour le moment.</p>'; }
  if (f.dataset.commune === k && !f.dataset.parcelle) $('#agenda', f).innerHTML = h;
}
