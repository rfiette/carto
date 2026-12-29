# Au bord de l'eau

Comparer les 1 880 communes à moins de 3 h de voiture de Gardanne pour choisir une résidence secondaire,
si possible avec une petite rivière au fond du jardin. Site statique (MapLibre, sans compilation).

Lancer en local : `cd residence && python3 -m http.server 8000`, puis http://localhost:8000.

## Sources

| Sujet | Source | Où |
|---|---|---|
| Trajets et isochrones | IGN Géoplateforme (sans trafic) | préparé |
| Prix des maisons, terrains, appartements | DVF géolocalisé 2021-2025 | préparé |
| Cours d'eau permanents | IGN BD TOPO | préparé, puis en direct au-delà du zoom 12 |
| Ruisseaux à sec en été | OFB, réseau ONDE (Hub'Eau) | préparé |
| Parcelles et bâtiments | IGN, Parcellaire Express et BD TOPO | en direct |
| Constructible ou non | Géoportail de l'urbanisme (API Carto) | en direct |
| Altitude, horizon, soleil direct | IGN RGE ALTI ; tuiles Terrarium pour les villages | en direct / préparé |
| Espaces naturels | INPN PatriNat | préparé |
| Températures, pluie, insolation 2015-2024 | Météo-France, stations et grille SIM | préparé |
| Marchés, fêtes | DATAtourisme | préparé |
| Festivals, lieux culturels | Ministère de la Culture | préparé |
| Prochains événements | OpenAgenda | en direct |
| Commerces, santé ; logements | INSEE BPE 2024 ; recensement 2021 | préparé |
| Fibre ; taxes 2025 | Arcep ; DGFiP | préparé |
| Inondations, feux | Géorisques | préparé, zones réglementées en direct |

`outils/tout.sh` refait les données « préparées » (`pip install -r outils/requirements.txt`, et Node pour mapshaper).
Certaines adresses de `h_vie.py` portent une date : prendre la dernière version sur data.gouv.fr.

## À savoir

- **Petite rivière** : tronçon permanent selon l'IGN, naturel, à l'air libre, moins de 15 m de large.
- **Maison vendue au bord de l'eau** : estimation d'après la distance entre le centre de la parcelle et le ruisseau, et la taille du terrain.
- **Prix** : médiane des 3 dernières années (5 ans s'il y a moins de 8 ventes, communes voisines s'il y en a moins de 5 ; c'est alors écrit).
- **Climat** : interpolé et corrigé de l'altitude ; un fond de vallée peut être nettement plus froid.
- **Notes** : la formule de chaque critère est dans `js/criteres.js`.
- Favoris et remarques restent dans le navigateur (`localStorage`) ; l'export en fichier permet de les transmettre.
