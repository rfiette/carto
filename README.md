# CartoCO France

Carte interactive de la cartothèque FFCO (cartes de course d'orientation), publiée avec GitHub Pages.
Site statique (Leaflet, sans étape de compilation) : `index.html` + `css/` + `js/`.

## Contenu du dépôt

| Chemin | Rôle |
|---|---|
| `index.html` | Structure de la page (menu vertical Carte / Tableau / Courses / Stats, en-tête, barre de filtres, liste, carte, fiche, tableaux) |
| `css/style.css` | Styles (ordinateur et mobile, thèmes jour et nuit) |
| `js/commun.js` | Configuration (`ADMIN_ACTIF`, `CARTO_KEY`…), échappement HTML, départements, ligues, état |
| `js/carte.js` | Carte Leaflet, fonds de carte, thème jour/nuit, chargement des cartes, polygones, cartes superposées, fiche flottante |
| `js/courses.js` | Lecture de la feuille Google des courses (CSV) |
| `js/filtres.js` | Barre de filtres (listes à cocher), recherche, liste des cartes, tiroir mobile |
| `js/tableau.js` | Tableau des cartes, stats, tableau des courses, synchro des filtres, export CSV |
| `js/heatmap.js` | Heatmap des courses |
| `js/admin.js` | Saisie admin des courses (désactivée) |
| `js/main.js` | Démarrage |
| `data/NN.geojson`, `data/NN_obsoletes.geojson` | Cartes actives et obsolètes par département |
| `miniatures/` | Aperçus des cartes (département 13 pour l'instant) |
| `editeur/` | Éditeur de cartes CO dans le navigateur (voir plus bas) |
| `tests/` | Tests automatiques (Playwright) |
| `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | Icône du site (« Repère ») |
| `img/apercu.png` | Image d'aperçu quand le lien est partagé (1200 × 630) |

Les courses viennent d'une feuille Google publiée en CSV (`SHEETS_URL` dans `index.html`) ;
la saisie admin écrit dans cette feuille via l'API Google Sheets. Elle est **désactivée pour le moment**
(bouton Admin et « Saisir une course » masqués) : passer `ADMIN_ACTIF` à `true` dans `js/commun.js` pour la réactiver.

## Mettre à jour le site

Après toute modification de `css/` ou `js/`, **augmenter le numéro `?v=`** sur toutes les lignes
`<link>`/`<script>` locales de `index.html` (même numéro partout) : sinon un visiteur peut garder
l'ancienne version en cache quelques minutes. Un test vérifie que les numéros sont identiques.

## Éditeur de cartes CO (`editeur/`)

Prototype d'éditeur vectoriel de cartes de course d'orientation, entièrement dans le navigateur
(page statique, modules ES, sans compilation ni serveur applicatif) : à mi-chemin entre OpenOrienteering
Mapper et OCAD, avec les traitements LiDAR intégrés. Ouvrir `editeur/index.html` **par HTTP**
(les modules ne se chargent pas en `file://`), par exemple :

```bash
python3 -m http.server 8000   # puis http://localhost:8000/editeur/
```

Ce qu'il sait faire :

- **Symboles ISOM 2017-2** (114 symboles : relief, rochers, eau, végétation, constructions, textes), dessinés
  dans l'ordre des couleurs de la norme, avec agrandissement 1,5 en dessous du 1:15 000.
- **Dessin** : points (orientables), lignes et surfaces au clic ou à main levée, rectangles (bâtiments),
  textes ; sélection, déplacement, édition des sommets, aimantation, lisser / simplifier / inverser / fermer,
  annuler / rétablir (200 étapes), masquage par symbole.
- **Fonds IGN** (Géoplateforme, sans clé) : ortho, plan, ombrages LiDAR HD, cadastre, photos 1950-65, IRC ;
  images géoréférencées (GeoTIFF, ou JPEG/PNG + fichier de calage).
- **LiDAR HD IGN** téléchargé sur la zone de travail (MNT et hauteur de végétation, Lambert-93), ou
  **fichiers LAZ/LAS** (décompression WebAssembly) et **MNT GeoTIFF / ASC** :
  ombrage, pentes fortes, **courbes de niveau** (maîtresses, intercalaires, buttes et dépressions),
  **falaises** (dents du côté aval), **végétation** (classes de hauteur du MNH, ou densité du sous-bois
  sous le couvert depuis les LAZ, façon Karttapullautin), bâtiments et eau depuis les classes LAZ.
- **Imports** : BD TOPO (routes, bâtiments, eau, végétation, murs, talus, lignes électriques…),
  OpenStreetMap (Overpass, partout dans le monde), GeoJSON. Les objets générés sont regroupés
  (sélectionner / supprimer / recalculer sans doublons).
- **Fichiers** : carte au format `.carte.json`, sauvegarde automatique dans le navigateur (IndexedDB),
  export PNG géoréférencé (+ `.pgw`), impression / PDF à l'échelle, export GeoJSON (QGIS…).

Les calculs lourds tournent dans un worker (`editeur/js/worker.js`) pour garder l'interface fluide.
Données IGN sous Licence Ouverte Etalab 2.0, OpenStreetMap sous ODbL (« © les contributeurs d'OpenStreetMap »
à faire figurer sur la carte). `editeur/vendor/` contient laz-perf (Apache 2.0, voir `LISEZMOI.md`).

| Fichier (`editeur/js/`) | Rôle |
|---|---|
| `main.js` | Interface : panneaux, outils, raccourcis, traitements, sauvegarde |
| `symboles.js` | Couleurs et symboles ISOM 2017-2 (dimensions en mm au 1:15 000) |
| `document.js` | Modèle de la carte, annuler / rétablir, format `.carte.json` |
| `rendu.js` | Rendu canvas des symboles (ordre des couleurs, motifs, trames) |
| `outils.js` | Outils sélection, dessin, rectangle, zone, main |
| `geo.js` | Projections (Lambert-93, UTM), géométrie, découpage, lissage |
| `raster.js` | Grilles : isolignes, ombrage, pentes, vectorisation, falaises |
| `worker.js` | Traitements en arrière-plan, lecture LAS/LAZ |
| `fonds.js`, `ign.js`, `osm.js`, `tiff.js` | Fonds WMS, services IGN, Overpass, lecture GeoTIFF / ASC |
| `exports.js`, `stockage.js` | Exports PNG / GeoJSON / impression, stockage local |

Comme pour le site : après une modification dans `editeur/`, **augmenter le `?v=`** partout dans
`editeur/index.html` **et dans les `import` de `editeur/js/`** (même numéro partout, un test le vérifie) :

```bash
sed -i 's/?v=1\b/?v=2/g' editeur/index.html editeur/js/*.js
```

## Tests automatiques

Ils ouvrent le vrai site dans Chromium (ordinateur et mobile) et vérifient notamment :
chargement et compteurs, recherche, liste et tri, clavier, fiche, thème jour/nuit, filtres, synchro carte ↔ tableau, stats, tri des dates des courses,
échappement HTML (sécurité), couleurs des types, cartes superposées, obsolètes, heatmap, formulaire admin.
Pour l'éditeur : dessin et annulation, LiDAR HD, BD TOPO et Overpass **simulés** (aucun appel réseau),
nuage LAZ de test (`tests/fixtures/editeur-petit.laz`), enregistrement, exports et restauration automatique.

Les données de cartes utilisées sont celles du dépôt ; les courses viennent de `tests/fixtures/courses.csv`
(pas de la feuille en ligne), et les fonds de carte ne sont pas chargés.

Lancer les tests en local (Node 18+) :

```bash
npm install
npx playwright install chromium   # une seule fois
npm test                          # ou : npm run test:ui (interface graphique)
```

Ils tournent aussi automatiquement sur GitHub (onglet **Actions**) à chaque push sur `main` et à chaque pull request.
