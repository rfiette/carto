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
| `analyse.html`, `js/analyse.js`, `css/analyse.css` | Page **Analyse GPX** : replay de traces sur une carte de CO (voir plus bas) |
| `js/circuit.js` | Analyse GPX : circuit (tracé, import/export IOF XML), détection des passages, temps intermédiaires, course au score |
| `js/resultats.js` | Analyse GPX : résultats officiels IOF XML (catégories, temps des puces, rattachement des traces, variantes) |
| `js/duel.js` | Analyse GPX : duel entre deux coureurs (graphique d'écart, gains par tronçon, écart en direct) |
| `data/NN.geojson`, `data/NN_obsoletes.geojson` | Cartes actives et obsolètes par département |
| `miniatures/` | Aperçus des cartes (département 13 pour l'instant) |
| `tests/` | Tests automatiques (Playwright) |
| `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | Icône du site (« Repère ») |
| `img/apercu.png` | Image d'aperçu quand le lien est partagé (1200 × 630) |

Les courses viennent d'une feuille Google publiée en CSV (`SHEETS_URL` dans `index.html`) ;
la saisie admin écrit dans cette feuille via l'API Google Sheets. Elle est **désactivée pour le moment**
(bouton Admin et « Saisir une course » masqués) : passer `ADMIN_ACTIF` à `true` dans `js/commun.js` pour la réactiver.

## Analyse GPX (`analyse.html`)

Replay de traces GPX sur une carte de course d'orientation, entièrement dans le navigateur
(aucun fichier n'est envoyé sur un serveur).

- **Carte de CO** : KMZ exporté d'OCAD ou d'OpenOrienteering Mapper (déjà calé, rotation gérée),
  ou image JPG / PNG à caler en cliquant 3 points ou plus sur l'image puis sur le fond de carte
  (aperçu en direct, points déplaçables). Le calage d'une image est mémorisé sur l'appareil.
- **Traces** : plusieurs GPX à la fois (bouton ou glisser-déposer) ; longueur, durée, allure ;
  nom et couleur modifiables.
- **Replay** : départ à l'heure réelle ou groupé, vitesse ×1 à ×100, trace parcourue, queue de 1 ou 3 min
  ou trace entière. Clavier : espace = lecture/pause, flèches = ±10 s (±1 min avec Maj).
- **Circuit** : départ, postes et arrivée placés à la souris (déplaçables, clic droit pour supprimer),
  ou importés d'un fichier IOF XML 3.0 avec coordonnées GPS (OCAD, Purple Pen, Condes…) ; export IOF XML.
- **Passages** : pour chaque poste, dans l'ordre, premier passage à moins du rayon de détection (15 à 60 m,
  25 m par défaut) au point le plus proche du poste ; départ = sortie du cercle de départ. Un poste jamais
  atteint est marqué « PM ». En départ groupé, chacun part au moment où il quitte le départ.
- **Temps intermédiaires** : temps de chaque tronçon avec son rang, temps cumulé, classement
  (meilleur temps du tronçon en vert) ; ou longueur d'itinéraire et écart à la ligne droite.
  Un clic sur un tronçon affiche les itinéraires de chacun entre les deux postes.

- **Duel** (onglet du panneau « Résultats ») : deux coureurs ayant pointé tous les postes, en départ groupé,
  seuls sur la carte. Résumé, gains et pertes par tronçon (barres), graphique de l'écart tout au long du
  circuit (survol : écart à cet endroit ; clic : le replay y va), écart en direct pendant le replay.
  L'écart à un point du circuit compare les temps mis depuis le départ pour y arriver, la position sur
  chaque tronçon étant la part de son propre itinéraire déjà parcourue.

- **Résultats** : liste de résultats IOF XML 3.0 (ResultList) du logiciel de course. Chaque trace est
  rattachée à son coureur par le nom (trace ou fichier), ou à la main. On choisit une catégorie : son circuit
  (même nom dans le fichier des circuits, sinon postes les plus souvent pointés) s'affiche, et seules ses traces
  restent visibles. Les passages viennent alors des puces électroniques ; les statuts (PM, Ab., Disq.…) sont
  repris. Un tronçon absent du circuit d'un coureur (papillon, fourche) est marqué « var. », pas « PM ».

- **Course au score** : fichier IOF XML avec seulement des postes (sans circuit), ou case « Course au score ».
  Pas de traits entre les postes ; chaque poste est le premier passage dans le rayon entre la sortie du départ
  et le dernier passage à l'arrivée, dans n'importe quel ordre. Tableau : postes pointés, temps, distance,
  ordre de passage. Pas de duel.

À venir : sauvegarde et partage des événements (serveur), direct.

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
