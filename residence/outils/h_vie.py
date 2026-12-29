"""Vie locale : commerces et santé (INSEE BPE), marchés et fêtes (DATAtourisme), festivals et lieux culturels
(ministère de la Culture), logements (INSEE), fibre (Arcep), fiscalité (DGFiP), labels."""
import csv, io, re, zipfile
import duckdb, pandas as pd
from shapely import STRtree, points
from shapely.geometry import shape
from commun import *

DG = "https://static.data.gouv.fr/resources/"
communes = lire("communes.json")
V = {c: {} for c in communes}

# ── Équipements
bpe = telecharge("bpe24.parquet", DG + "base-permanente-des-equipements-3/20260330-145351/bpe24.parquet")
TYPES = {"boul": ["B207"], "epi": ["B201", "B202"], "super": ["B104", "B105"], "resto": ["A504"], "med": ["D265"], "pharma": ["D307"],
         "urg": ["D106"], "cine": ["F303"], "spect": ["F315"], "biblio": ["F307"], "gare": ["E107", "E108", "E109"],
         "poste": ["A206", "A207", "A208"], "essence": ["B316"], "ecole": ["C107", "C108", "C109"]}
t = {x: k for k, v in TYPES.items() for x in v}
for com, ty, n in duckdb.sql(f"select DEPCOM, TYPEQU, count(*) from '{bpe}' where TYPEQU in {tuple(t)} group by 1,2").fetchall():
    if com in V:
        V[com][t[ty]] = V[com].get(t[ty], 0) + n
urg = duckdb.sql(f"select distinct NOMRS, DEPCOM, LONGITUDE, LATITUDE from '{bpe}' where TYPEQU='D106' and DEP in {tuple(DEPTS + ['34'])}").fetchall()
ecrire("urgences.json", [u for u in urg if u[2]])

# ── Marchés, fêtes, festivals
CONT = lire("contours.geojson")["features"]
arbre = STRtree([shape(f["geometry"]) for f in CONT])
fma = telecharge("dt_fma.csv", DG + "datatourisme-la-plateforme-nationale-des-donnees-touristiques/2c6023f2-ffce-4c1a-9728-bdc020e463b5/20261229-034715/datatourisme-fma.csv")
d = pd.read_csv(fma, usecols=["Nom_du_POI", "Categories_de_POI", "Latitude", "Longitude", "Periodes_regroupees", "URI_ID_du_POI"], low_memory=False).dropna(subset=["Latitude", "Longitude"])
d = d[d.Periodes_regroupees.fillna("").str.contains("202[67]")]
i, j = arbre.query(points(d.Longitude.values, d.Latitude.values), predicate="intersects")
vus = set()
for a, b in zip(i, j):
    r = d.iloc[a]
    com = CONT[b]["properties"]["c"]
    nom = " ".join(str(r.Nom_du_POI).split())[:90]
    if (com, nom.lower()) in vus:
        continue
    vus.add((com, nom.lower()))
    cat = r.Categories_de_POI
    vide = re.search(r"vide.?grenier|brocante|bourse", nom, re.I)
    cle = "marches" if ("#Market" in cat or re.match(r"(le |grand |petit )*march[ée]", nom, re.I)) and not vide else "fetes"
    V[com].setdefault(cle, []).append(nom)
fest = telecharge("fest.csv", DG + "liste-des-festivals-en-france/20250827-132958/festivals-global-festivals-pl.csv")
for r in csv.DictReader(io.StringIO(fest.read_text(encoding="utf-8-sig").lstrip("\ufeff")), delimiter=";"):
    com = r["Code Insee commune"].zfill(5)
    if com in V:
        V[com].setdefault("fest", []).append([" ".join(r["Nom du festival"].split()), r["Discipline dominante"].split(",")[0], r["Site internet du festival"].strip()])
bas = telecharge("basilic.csv", DG + "base-des-lieux-et-equipements-culturels-basilic/20260218-084338/base-des-lieux-et-des-equipements-culturels.csv")
b = pd.read_csv(bas, sep=";", dtype=str, encoding="utf-8-sig", low_memory=False)
print(b["Type équipement ou lieu"].value_counts().head(20).to_dict())
b = b[b["Type équipement ou lieu"].isin(["Musée", "Théâtre", "Cinéma", "Scène", "Bibliothèque", "Librairie", "Centre d'art", "Centre culturel", "Parc et jardin", "Lieu archéologique", "Espace protégé"])]
for com, n in b.code_insee.value_counts().items():
    if com in V:
        V[com]["cult"] = int(n)

# ── Logements, fibre, impôts
z = zipfile.ZipFile(telecharge("log.zip", "https://www.insee.fr/fr/statistiques/fichier/8202349/base-cc-logement-2021_csv.zip"))
L = pd.read_csv(z.open("base-cc-logement-2021.CSV"), sep=";", usecols=["CODGEO", "P21_LOG", "P21_RSECOCC", "P21_LOGVAC", "P21_MAISON"], dtype={"CODGEO": str})
for r in L.itertuples():
    if r.CODGEO in V and r.P21_LOG > 0:
        V[r.CODGEO].update(rs=round(100 * r.P21_RSECOCC / r.P21_LOG), vac=round(100 * r.P21_LOGVAC / r.P21_LOG), mai=round(100 * r.P21_MAISON / r.P21_LOG))
F = pd.read_csv(telecharge("arcep.csv", "https://data.arcep.fr/fixe/maconnexioninternet/statistiques/last/commune/commune_debit.csv"), sep=";", dtype={"code_insee": str})
print("types Arcep", F.type.unique())
for r in F[F.type == "all"].itertuples():
    if r.code_insee in V and r.nbr:
        V[r.code_insee]["fibre"] = round(100 * r.elig_thd1g / r.nbr)
tx = get("https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/fiscalite-locale-des-particuliers/exports/csv", params={
    "select": "insee_com,ind_majothrs,thsurtaxrstau,taux_global_th,taux_global_tfb", "refine": "exercice:2025"}).content
for r in pd.read_csv(io.BytesIO(tx), sep=";", dtype={"insee_com": str}, encoding="utf-8-sig").itertuples():
    if r.insee_com in V:
        V[r.insee_com].update(th=round(r.taux_global_th, 1), tf=round(r.taux_global_tfb, 1))
        if r.thsurtaxrstau == r.thsurtaxrstau:
            V[r.insee_com]["sur"] = round(r.thsurtaxrstau)

# ── Labels
pbv = telecharge("pbv.csv", DG + "plus-beaux-villages-de-france-juillet-2023/20230906-070614/plus-beaux-villages-de-france-2023.csv")
for r in csv.DictReader(io.StringIO(pbv.read_text())):
    if r["code_commune"] in V and r["labellisee"] == "Oui":
        V[r["code_commune"]]["pbv"] = 1
for v in V.values():
    for k, m in (("marches", 6), ("fetes", 8), ("fest", 8)):
        if k in v:
            v["n_" + k] = len(v[k])
            v[k] = v[k][:m]
ecrire("vie.json", V)
for k in ("boul", "med", "marches", "fetes", "fest", "cult", "rs", "fibre", "th", "sur", "pbv"):
    print(k, sum(k in v for v in V.values()))
