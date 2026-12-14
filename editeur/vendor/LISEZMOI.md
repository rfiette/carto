# Bibliothèques tierces

## laz-perf 0.0.7 — décompression LAZ (WebAssembly)

- Origine : paquet npm [`laz-perf`](https://www.npmjs.com/package/laz-perf) 0.0.7,
  fichiers `lib/worker/laz-perf.js` et `lib/worker/laz-perf.wasm`
  (projet [hobuinc/laz-perf](https://github.com/hobuinc/laz-perf)).
- Licence : Apache 2.0, copyright Rapidlasso GmbH — texte complet dans `LICENCE-laz-perf.txt`.
- Modification : une ligne `export default createLazPerf;` ajoutée à la fin de `laz-perf.js`
  pour l'importer comme module ES depuis le worker de l'éditeur.

Pour mettre à jour : remplacer les deux fichiers par ceux d'une nouvelle version, ajouter de nouveau
la ligne `export default createLazPerf;`, puis vérifier le test « nuage LAZ » (`npx playwright test tests/editeur.spec.js`).
