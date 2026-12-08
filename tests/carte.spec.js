// Tests du site sur ordinateur. Une seule page est chargée pour tous les tests (chargement long),
// et l'état est remis à zéro avant chaque test.
const { test, expect } = require('@playwright/test');
const { ouvrirSite, polygonesVisibles } = require('./helpers');

// Les tests partagent une page ; après un échec, Playwright recharge la page et continue.

let page, erreurs;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1400, height: 850 } });
  erreurs = await ouvrirSite(page);
});
test.afterAll(async () => { await page.close(); });

test.beforeEach(async () => {
  await page.evaluate(() => {
    map.closePopup();
    fermerFiche();
    fermerModalSiOuvert();
    document.getElementById('mt-poly').value = '';
    ['drop-niv-mt', 'drop-annee-mt'].forEach(id => setDrop(id, []));
    fermerAdmin();
    if (heatmapActif) toggleHeatmap();
    if (!showAct) toggleStatut('act', document.getElementById('p-act'));
    if (showObs) toggleStatut('obs', document.getElementById('p-obs'));
    reset();
  });
});
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript dans la page').toEqual([]); });

// Identifiant interne d'une carte à partir de son id FFCO
const uid = (idFfco, obsolete = false) => page.evaluate(([id, o]) =>
  cartes.find(f => f.properties.id_ffco === id && !!f.properties.obsolete === o).properties._uid, [idFfco, obsolete]);

test('chargement : compteurs et polygones', async () => {
  const r = await page.evaluate(() => ({
    actives: cartes.filter(f => !f.properties.obsolete).length,
    obsoletes: cartes.filter(f => f.properties.obsolete).length,
    activesAvecPolygone: cartes.filter(f => !f.properties.obsolete && f.geometry).length,
    enTete: [document.getElementById('s-act').textContent, document.getElementById('s-obs').textContent].map(t => t.replace(/\s/g, '')),
    polygones: document.querySelectorAll('path.leaflet-interactive').length,
  }));
  expect(r.actives).toBeGreaterThan(10000);
  expect(r.obsoletes).toBeGreaterThan(1000);
  expect(r.enTete).toEqual([String(r.actives), String(r.obsoletes)]);
  // Les polygones des obsolètes ne sont créés qu'à la demande
  expect(r.polygones).toBe(r.activesAvecPolygone);
  expect(await polygonesVisibles(page)).toBe(r.activesAvecPolygone);
});

test('recherche : un seul filtrage pendant la frappe, liste des cartes cliquable', async () => {
  await page.evaluate(() => {
    window.__nbFiltrages = 0;
    const original = filtrer;
    window.filtrer = function () { window.__nbFiltrages++; return original.apply(this, arguments); };
  });
  await page.click('#search');
  await page.keyboard.type('bois', { delay: 30 });
  await expect(page.locator('#liste .lrow-nom').first()).toContainText(/bois/i);
  expect(await page.evaluate(() => window.__nbFiltrages)).toBe(1);
  expect(await page.locator('#liste .lrow').count()).toBe(Math.min(200, await page.evaluate(() => filtrees.length)));

  const ligne = page.locator('#liste .lrow').first();
  const nom = (await ligne.locator('.lrow-nom').textContent()).trim();
  await ligne.click();
  await expect(page.locator('#fiche .pnom')).toHaveText(nom);
  await expect(ligne).toHaveClass(/on/);
  await page.evaluate(() => { window.filtrer = filtrer; });
});

test('liste : « Afficher plus » ajoute des cartes, le tri par nom fonctionne', async () => {
  await expect(page.locator('#liste .lrow')).toHaveCount(200);
  await page.locator('.liste-plus').click();
  await expect(page.locator('#liste .lrow')).toHaveCount(400);
  await page.selectOption('#tri', 'nom');
  const noms = await page.locator('#liste .lrow-nom').evaluateAll(els => els.slice(0, 20).map(e => e.textContent.trim()));
  expect(noms).toEqual([...noms].sort((a, b) => a.localeCompare(b, 'fr')));
  await page.selectOption('#tri', 'annee');
});

test('fiche : s\'ouvre par-dessus la carte, se ferme avec la croix et Échap', async () => {
  await page.evaluate(id => selectZoom(id), await uid('13604'));
  await expect(page.locator('#fiche')).toHaveClass(/open/);
  await page.locator('#fiche .fiche-close').click();
  await expect(page.locator('#fiche')).not.toHaveClass(/open/);
  expect(await page.evaluate(() => activeL)).toBeNull();
  await page.evaluate(id => selectZoom(id), await uid('13604'));
  await page.keyboard.press('Escape');
  await expect(page.locator('#fiche')).not.toHaveClass(/open/);
});

test('thème : bascule jour / nuit, mémorisée, polygones recolorés', async () => {
  const avant = await page.evaluate(() => Object.values(layerMap).find(l => !l.feature.properties.obsolete).options.color);
  await page.click('#btn-nuit');
  const r = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    memo: localStorage.getItem('cartoco-theme'),
    fond: getComputedStyle(document.body).backgroundColor,
    couleur: Object.values(layerMap).find(l => !l.feature.properties.obsolete).options.color,
  }));
  expect(r).toMatchObject({ theme: 'nuit', memo: 'nuit', fond: 'rgb(14, 19, 17)' });
  expect(r.couleur).not.toBe(avant);
  await expect(page.locator('#btn-nuit')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#btn-jour');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('jour');
});

test('filtre par département : seuls les polygones du 13 sont visibles', async () => {
  await page.click('#drop-dept-sb .msdrop-btn');
  await page.locator('#drop-dept-sb-panel input[type=text]').fill('Bouches');
  await page.locator('#drop-dept-sb-list label', { hasText: '13 — Bouches-du-Rhône' }).click();
  await expect(page.locator('#drop-dept-sb-label')).toHaveText('13 — Bouches-du-Rhône');
  const r = await page.evaluate(() => {
    return { depts: [...new Set(filtrees.map(f => f.properties._dept))], avecPolygone: filtrees.filter(f => f.geometry).length };
  });
  expect(r.depts).toEqual(['13']);
  expect(await polygonesVisibles(page)).toBe(r.avecPolygone);
});

test('synchro des filtres carte → tableau → carte', async () => {
  const r = await page.evaluate(() => {
    const R = {};
    setDrop('drop-dept-sb', ['13 — Bouches-du-Rhône', '83 — Var']);
    setDrop('drop-spe-sb', ['CO à pied']);
    setDrop('drop-ech-sb', ['1/10000']);
    filtrer();
    R.carte = filtrees.length;
    naviguer('tableau');
    R.tableau = _tableauData.length;
    R.filtresTableau = [[...DS['drop-dept-mt']], [...DS['drop-spe-mt']], [...DS['drop-ech-mt']], document.getElementById('mt-statut').value];
    // Changement dans le tableau puis retour à la carte
    document.getElementById('mt-statut').value = 'obsolete';
    setDrop('drop-dept-mt', ['06 — Alpes-Maritimes']);
    setDrop('drop-ech-mt', []);
    renderTableau();
    R.tableau2 = _tableauData.length;
    fermerModal();
    R.carte2 = filtrees.length;
    R.carteFiltres = [[...deptsChoisis('drop-dept-sb')], [...DS['drop-ech-sb']], showAct, showObs];
    return R;
  });
  expect(r.carte).toBeGreaterThan(0);
  expect(r.tableau).toBe(r.carte);
  expect(r.filtresTableau).toEqual([['13 — Bouches-du-Rhône', '83 — Var'], ['CO à pied'], ['1/10000'], 'active']);
  expect(r.carte2).toBe(r.tableau2);
  expect(r.carteFiltres).toEqual([['06'], [], false, true]);
});

test('menu : les onglets ouvrent tableau et stats à la place de la carte, « Carte » y revient', async () => {
  await page.click('.rail [data-tab=tableau]');
  await expect(page.locator('#modal')).toHaveClass(/open/);
  await expect(page.locator('.rail [data-tab=tableau]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.rail')).toBeVisible();
  await page.click('.rail [data-tab=carte]');
  await expect(page.locator('#modal')).not.toHaveClass(/open/);
  await expect(page.locator('.rail [data-tab=carte]')).toHaveAttribute('aria-current', 'page');
});

test('stats : 0 quand aucune carte ne correspond', async () => {
  await page.evaluate(() => { document.getElementById('search').value = 'zzzzzzzz'; filtrer(); naviguer('stats'); });
  await expect(page.locator('#modal-title')).toHaveText('Statistiques');
  await expect(page.locator('#stats-content .stat-big').first()).toHaveText('0');
});

test('fiche : courses triées par date (formats mélangés) et dates affichées JJ/MM/AAAA', async () => {
  await page.evaluate(id => selectZoom(id), await uid('13604'));
  await expect(page.locator('#fiche .pcourse-date')).toHaveText(
    ['16/03/2025', '05/02/2023', '19/11/2016', '24/03/2013', '09/03/2008']);
  await expect(page.locator('#fiche .pcourse-nom').nth(1)).toContainText('Course E, avec virgule');
});

test('sécurité : nom de course piégé affiché comme du texte, lien javascript: refusé', async () => {
  await page.evaluate(id => selectZoom(id), await uid('12150'));
  const popup = page.locator('#fiche');
  await expect(popup.locator('.pcourse-nom').first()).toContainText('<img src=x');
  expect(await popup.locator('img[src="x"]').count()).toBe(0);
  expect(await popup.locator('.pcourse-link').count()).toBe(0);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('tableau des courses : courses sans carte signalées, types colorés', async () => {
  await page.evaluate(() => naviguer('courses'));
  await expect(page.locator('#modal-title')).toHaveText('Tableau des courses');
  await expect(page.locator('#tbody-courses tr')).toHaveCount(8);
  await expect(page.locator('#modal-footer')).toHaveText('8 courses · 1 course sans carte associée dans la feuille (non affichée)');
  expect(await page.locator('#tbody-courses .pcourse-type.type-autre').count()).toBe(0);
});

test('CSV des courses : retour à la ligne et guillemets dans un nom', async () => {
  const noms = await page.evaluate(() => (coursesParCarte['5273'] || []).map(c => c.nom));
  expect(noms).toEqual(['Course "entre guillemets"', 'Course sur\ndeux lignes']);
});

test('heatmap : une carte sans course garde le même style après sélection puis désélection', async () => {
  await page.click('#btn-heatmap');
  const r = await page.evaluate(() => {
    const ids = Object.keys(layerMap);
    const sans = ids.find(k => { const p = layerMap[k].feature.properties; return !coursesParCarte[p.numero] && !coursesParCarte[p.id_ffco]; });
    const avant = { ...layerMap[sans].options };
    select(sans); select(ids.find(k => k !== sans)); map.closePopup();
    const apres = layerMap[sans].options;
    return ['color', 'fillOpacity', 'weight', 'opacity', 'dashArray'].map(k => [avant[k], apres[k]]);
  });
  r.forEach(([a, b]) => expect(b).toEqual(a));
});

test('cartes superposées : liste de choix, puis ouverture de la carte choisie', async () => {
  const noms = await page.evaluate(() => {
    const ls = Object.values(layerMap).filter(l => !l.feature.properties.obsolete && l.feature.properties._dept === '13');
    for (const a of ls) {
      const c = a.getCenter();
      if (!pointDansGeom(a.feature.geometry, c.lng, c.lat)) continue;
      const ici = ls.filter(l => l.getBounds().contains(c) && pointDansGeom(l.feature.geometry, c.lng, c.lat));
      if (ici.length >= 2) { map.setView(c, 14, { animate: false }); window.__point = c; return ici.map(l => l.feature.properties.nom); }
    }
  });
  expect(noms.length).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(300);
  const xy = await page.evaluate(() => {
    const p = map.latLngToContainerPoint(window.__point), r = map.getContainer().getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  });
  await page.mouse.click(xy.x, xy.y);
  const choix = page.locator('.pchoix .sugg-item');
  await expect(choix).toHaveCount(noms.length);
  const second = (await choix.nth(1).locator('.sugg-name').textContent()).trim();
  await choix.nth(1).click();
  await expect(page.locator('#fiche .pnom')).toHaveText(second);
});

test('obsolètes : polygones créés à la demande, affichés puis masqués', async () => {
  const actives = await page.evaluate(() => cartes.filter(f => !f.properties.obsolete && f.geometry).length);
  const toutes = await page.evaluate(() => cartes.filter(f => f.geometry).length);
  await page.click('#p-obs');
  expect(await polygonesVisibles(page)).toBe(toutes);
  await page.click('#p-obs');
  expect(await polygonesVisibles(page)).toBe(actives);
});

test('obsolète ouverte depuis un tableau alors qu\'elles sont masquées : seule celle-ci apparaît', async () => {
  const actives = await page.evaluate(() => cartes.filter(f => !f.properties.obsolete && f.geometry).length);
  await page.evaluate(() => selectZoom(cartes.find(f => f.properties.obsolete && f.geometry).properties._uid));
  await expect(page.locator('#fiche .pnom')).toBeVisible();
  expect(await polygonesVisibles(page)).toBe(actives + 1);
});

test('heatmap : activée puis désactivée sans laisser de pointillés', async () => {
  await page.click('#btn-heatmap');
  expect(await page.evaluate(() => Object.values(layerMap).some(l => l.options.dashArray))).toBe(true);
  await page.click('#btn-heatmap');
  expect(await page.evaluate(() => Object.values(layerMap).filter(l => l.options.dashArray).length)).toBe(0);
});

test('admin (code conservé, réactivable) : types existants proposés et date du jour en heure locale', async () => {
  const r = await page.evaluate(() => {
    adminToken = 'jeton-de-test';
    adminCarte = cartes[0].properties;
    document.getElementById('admin-overlay').classList.add('open');
    renderAdminForm();
    const d = new Date();
    return {
      types: [...document.querySelectorAll('#a-type-list option')].map(o => o.value),
      date: document.getElementById('a-date').value,
      attendu: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'),
    };
  });
  await page.evaluate(() => { adminToken = null; });
  expect(r.types.sort()).toEqual(['Challenge 06', 'Challenge PACA - Chpt Ligue MD', 'Challenge PACA - Longue distance',
    'Départementale', 'PAOT', 'Trail orientation']);
  expect(r.date).toBe(r.attendu);
});

test('admin désactivé : pas de bouton Admin, pas de saisie dans les fiches, pas de script Google', async () => {
  await expect(page.locator('#admin-btn')).toBeHidden();
  expect(await page.locator('script[src*="accounts.google.com"]').count()).toBe(0);
  await page.evaluate(id => selectZoom(id), await uid('13604'));
  await expect(page.locator('#fiche .pcourse-date').first()).toBeVisible(); // les courses restent affichées
  await expect(page.locator('#fiche', { hasText: 'Saisir une course' })).toHaveCount(0);
});

test('clavier : flèche bas dans la recherche puis Entrée ouvre la carte choisie', async () => {
  await page.click('#search');
  await page.keyboard.type('bois', { delay: 30 });
  await expect(page.locator('#liste .lrow-nom').first()).toContainText(/bois/i);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const nom = (await page.locator('#liste .lrow:focus .lrow-nom').textContent()).trim();
  await page.keyboard.press('Enter');
  await expect(page.locator('#fiche .pnom')).toHaveText(nom);
  await page.keyboard.press('Escape');
  await expect(page.locator('#fiche')).not.toHaveClass(/open/);
  await page.fill('#search', '');
  await page.evaluate(() => filtrer());
});

test('clavier : tri et ligne du tableau au clavier, Échap ferme la fenêtre', async () => {
  await page.evaluate(() => { naviguer('tableau'); document.getElementById('mt-poly').value = 'avec'; renderTableau(); });
  const ligne = page.locator('#tbody tr').first();
  await ligne.focus();
  const nom = (await ligne.locator('td').first().textContent()).trim();
  await page.keyboard.press('Enter');
  await expect(page.locator('#modal')).not.toHaveClass(/open/);
  await expect(page.locator('#fiche .pnom')).toHaveText(nom);

  await page.evaluate(() => naviguer('tableau'));
  await page.locator('#view-tableau th', { hasText: 'Année' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#view-tableau th', { hasText: 'Année' })).toHaveClass(/sort-asc/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal')).not.toHaveClass(/open/);
});

test('souris : clic sur une ligne du tableau et du top 10 des stats ouvre la carte', async () => {
  await page.evaluate(() => { naviguer('tableau'); document.getElementById('mt-poly').value = 'avec'; renderTableau(); });
  const ligne = page.locator('#tbody tr').first();
  const nom = (await ligne.locator('td').first().textContent()).trim();
  await ligne.click();
  await expect(page.locator('#modal')).not.toHaveClass(/open/);
  await expect(page.locator('#fiche .pnom')).toHaveText(nom);

  await page.evaluate(() => { fermerFiche(); naviguer('stats'); });
  const top = page.locator('#stats-content tr[role="button"]').first();
  const nomTop = (await top.locator('td').first().textContent()).trim();
  await top.click();
  await expect(page.locator('#fiche .pnom')).toHaveText(nomTop);
});

test('carte sans contour : fiche ouverte à ses coordonnées avec une mention', async () => {
  await page.evaluate(() => { naviguer('tableau'); document.getElementById('mt-poly').value = 'sans'; renderTableau(); });
  const r = await page.evaluate(() => {
    const f = _tableauData.find(x => parseFloat(x.properties.latitude) && x.properties.nom);
    return { nom: f.properties.nom, uid: f.properties._uid };
  });
  await page.evaluate(uid => { fermerModal(); selectZoom(uid); }, r.uid);
  await expect(page.locator('#fiche .pnote')).toContainText('Pas de contour');
  await expect(page.locator('#fiche .pnom')).toHaveText(r.nom);
});
