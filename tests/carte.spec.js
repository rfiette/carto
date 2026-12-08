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
    enTete: [document.getElementById('s-act').textContent, document.getElementById('s-obs').textContent],
    polygones: document.querySelectorAll('path.leaflet-interactive').length,
  }));
  expect(r.actives).toBeGreaterThan(10000);
  expect(r.obsoletes).toBeGreaterThan(1000);
  expect(r.enTete).toEqual([String(r.actives), String(r.obsoletes)]);
  // Les polygones des obsolètes ne sont créés qu'à la demande
  expect(r.polygones).toBe(r.activesAvecPolygone);
  expect(await polygonesVisibles(page)).toBe(r.activesAvecPolygone);
});

test('recherche : un seul filtrage pendant la frappe, liste de résultats cliquable', async () => {
  await page.evaluate(() => {
    window.__nbFiltrages = 0;
    const original = filtrer;
    window.filtrer = function () { window.__nbFiltrages++; return original.apply(this, arguments); };
  });
  await page.click('#search');
  await page.keyboard.type('bois', { delay: 30 });
  await expect(page.locator('#sugg.open .sugg-item').first()).toBeVisible();
  expect(await page.evaluate(() => window.__nbFiltrages)).toBe(1);

  const nom = (await page.locator('#sugg .sugg-name').first().textContent()).trim();
  await page.locator('#sugg .sugg-item').first().click();
  await expect(page.locator('#sugg')).not.toHaveClass(/open/);
  await expect(page.locator('.leaflet-popup .pnom')).toHaveText(nom);
  await page.evaluate(() => { window.filtrer = filtrer; });
});

test('filtre par département : seuls les polygones du 13 sont visibles', async () => {
  const r = await page.evaluate(() => {
    [...document.getElementById('f-dept').options].forEach(o => o.selected = o.value === '13');
    filtrer();
    return { depts: [...new Set(filtrees.map(f => f.properties._dept))], avecPolygone: filtrees.filter(f => f.geometry).length };
  });
  expect(r.depts).toEqual(['13']);
  expect(await polygonesVisibles(page)).toBe(r.avecPolygone);
});

test('synchro des filtres carte → tableau → carte', async () => {
  const r = await page.evaluate(() => {
    const R = {};
    [...document.getElementById('f-dept').options].forEach(o => o.selected = o.value === '13' || o.value === '83');
    toggleSpe([...document.querySelectorAll('#p-spe .pill')].find(x => x.dataset.spe === 'CO à pied'));
    [...document.getElementById('f-ech').options].forEach(o => o.selected = o.value === '1/10000');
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
    R.carteFiltres = [[...getSelectedValues('f-dept')], [...getSelectedValues('f-ech')], showAct, showObs];
    return R;
  });
  expect(r.carte).toBeGreaterThan(0);
  expect(r.tableau).toBe(r.carte);
  expect(r.filtresTableau).toEqual([['13 — Bouches-du-Rhône', '83 — Var'], ['CO à pied'], ['1/10000'], 'active']);
  expect(r.carte2).toBe(r.tableau2);
  expect(r.carteFiltres).toEqual([['06'], [], false, true]);
});

test('stats : 0 quand aucune carte ne correspond', async () => {
  await page.evaluate(() => { document.getElementById('search').value = 'zzzzzzzz'; filtrer(); naviguer('stats'); });
  await expect(page.locator('#modal-title')).toHaveText('Statistiques');
  await expect(page.locator('#stats-content .stat-big').first()).toHaveText('0');
});

test('fiche : courses triées par date (formats mélangés) et dates affichées JJ/MM/AAAA', async () => {
  await page.evaluate(id => selectZoom(id), await uid('13604'));
  await expect(page.locator('.leaflet-popup .pcourse-date')).toHaveText(
    ['16/03/2025', '05/02/2023', '19/11/2016', '24/03/2013', '09/03/2008']);
  await expect(page.locator('.leaflet-popup .pcourse-nom').nth(1)).toContainText('Course E, avec virgule');
});

test('sécurité : nom de course piégé affiché comme du texte, lien javascript: refusé', async () => {
  await page.evaluate(id => selectZoom(id), await uid('12150'));
  const popup = page.locator('.leaflet-popup');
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
  await expect(page.locator('.leaflet-popup .pnom')).toHaveText(second);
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
  await expect(page.locator('.leaflet-popup .pnom')).toBeVisible();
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
  await expect(page.locator('.leaflet-popup .pcourse-date').first()).toBeVisible(); // les courses restent affichées
  await expect(page.locator('.leaflet-popup', { hasText: 'Saisir une course' })).toHaveCount(0);
});

test('clavier : flèche bas dans la recherche puis Entrée ouvre la carte choisie', async () => {
  await page.click('#search');
  await page.keyboard.type('bois', { delay: 30 });
  await expect(page.locator('#sugg.open .sugg-item').first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const nom = (await page.locator('#sugg .sugg-item:focus .sugg-name').textContent()).trim();
  await expect(page.locator('#sugg')).toHaveClass(/open/); // la liste reste ouverte quand on y entre
  await page.keyboard.press('Enter');
  await expect(page.locator('.leaflet-popup .pnom')).toHaveText(nom);
});

test('clavier : tri et ligne du tableau au clavier, Échap ferme la fenêtre', async () => {
  await page.evaluate(() => { naviguer('tableau'); document.getElementById('mt-poly').value = 'avec'; renderTableau(); });
  const ligne = page.locator('#tbody tr').first();
  await ligne.focus();
  const nom = (await ligne.locator('td').first().textContent()).trim();
  await page.keyboard.press('Enter');
  await expect(page.locator('#modal')).not.toHaveClass(/open/);
  await expect(page.locator('.leaflet-popup .pnom')).toHaveText(nom);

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
  await expect(page.locator('.leaflet-popup .pnom')).toHaveText(nom);

  await page.evaluate(() => { map.closePopup(); naviguer('stats'); });
  const top = page.locator('#stats-content tr[role="button"]').first();
  const nomTop = (await top.locator('td').first().textContent()).trim();
  await top.click();
  await expect(page.locator('.leaflet-popup .pnom')).toHaveText(nomTop);
});

test('carte sans contour : fiche ouverte à ses coordonnées avec une mention', async () => {
  await page.evaluate(() => { naviguer('tableau'); document.getElementById('mt-poly').value = 'sans'; renderTableau(); });
  const r = await page.evaluate(() => {
    const f = _tableauData.find(x => parseFloat(x.properties.latitude) && x.properties.nom);
    return { nom: f.properties.nom, uid: f.properties._uid };
  });
  await page.evaluate(uid => { fermerModal(); selectZoom(uid); }, r.uid);
  await expect(page.locator('.leaflet-popup .pnote')).toContainText('Pas de contour');
  await expect(page.locator('.leaflet-popup .pnom')).toHaveText(r.nom);
});
