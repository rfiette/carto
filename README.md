# CartoCO France

Carte interactive de la cartothèque FFCO (cartes de course d'orientation), publiée avec GitHub Pages.
Tout le site tient dans `index.html` (Leaflet, sans étape de compilation).

## Contenu du dépôt

| Chemin | Rôle |
|---|---|
| `index.html` | Le site : carte, filtres, tableaux, stats, heatmap, saisie admin des courses (désactivée) |
| `data/NN.geojson`, `data/NN_obsoletes.geojson` | Cartes actives et obsolètes par département |
| `miniatures/` | Aperçus des cartes (département 13 pour l'instant) |
| `tests/` | Tests automatiques (Playwright) |

Les courses viennent d'une feuille Google publiée en CSV (`SHEETS_URL` dans `index.html`) ;
la saisie admin écrit dans cette feuille via l'API Google Sheets. Elle est **désactivée pour le moment**
(bouton Admin et « Saisir une course » masqués) : passer `ADMIN_ACTIF` à `true` dans `index.html` pour la réactiver.

## Tests automatiques

Ils ouvrent le vrai site dans Chromium (ordinateur et mobile) et vérifient notamment :
chargement et compteurs, recherche, filtres, synchro carte ↔ tableau, stats, tri des dates des courses,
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
