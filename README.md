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
| `residence/` | Autre site, indépendant : « Au bord de l'eau », choix d'une résidence secondaire (voir `residence/README.md`) |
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

## Tests automatiques

Ils ouvrent le vrai site dans Chromium (ordinateur et mobile) et vérifient notamment :
chargement et compteurs, recherche, liste et tri, clavier, fiche, thème jour/nuit, filtres, synchro carte ↔ tableau, stats, tri des dates des courses,
échappement HTML (sécurité), couleurs des types, cartes superposées, obsolètes, heatmap, formulaire admin.

Les données de cartes utilisées sont celles du dépôt ; les courses viennent de `tests/fixtures/courses.csv`
(pas de la feuille en ligne), et les fonds de carte ne sont pas chargés.

Lancer les tests en local (Node 18+) :

```bash
npm install
npx playwright install chromium   # une seule fois
npm test                          # ou : npm run test:ui (interface graphique)
```

Ils tournent aussi automatiquement sur GitHub (onglet **Actions**) à chaque push sur `main` et à chaque pull request.
