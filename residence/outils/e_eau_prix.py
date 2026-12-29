"""Prix des maisons (DVF) et présence de petites rivières permanentes (BD TOPO), par commune.

« Petite rivière » = tronçon permanent, naturel (pas un canal), à l'air libre, de moins de 15 m de large.
« Au bord de l'eau » = le centre de la parcelle vendue est à une distance du ruisseau compatible avec la
taille du terrain : 12 m + 1,3 x le rayon d'un terrain rond de même surface, 90 m au plus. C'est une estimation.
"""
import math, pickle
import shapely
import duckdb, numpy as np, pandas as pd
from pyproj import Transformer
from shapely import STRtree, get_coordinates, set_coordinates, from_wkb, line_merge, multilinestrings, simplify, length, points, prepare
from shapely.geometry import shape, mapping
from commun import *

L93 = Transformer.from_crs(4326, 2154, always_xy=True)
WGS = Transformer.from_crs(2154, 4326, always_xy=True)
communes = lire("communes.json")


def en_l93(g):
    c = get_coordinates(g)
    return set_coordinates(g, np.column_stack(L93.transform(c[:, 0], c[:, 1])))


# ── Rivières
R = pickle.loads((CACHE / "rivieres.pkl").read_bytes())
geoms = en_l93(from_wkb(np.array([t[6] for t in R])))
nat = np.array([t[1] in ("Ecoulement naturel", "Ecoulement canalisé", "Inconnue", "Ecoulement karstique") for t in R])
air = np.array([t[4] in ("0", "1", "Inconnue") for t in R])
larg = np.array([{"Entre 0 et 5 m": 1, "Entre 5 et 15 m": 2, "Entre 15 et 50 m": 3, "Plus de 50 m": 4}.get(t[2], 0) for t in R])
noms = np.array([t[3] or "" for t in R], dtype=object)
petite = nat & air & (larg <= 2) & ((larg > 0) | (noms != ""))
ip = np.flatnonzero(petite)
g_petites = geoms[ip]
arbre = STRtree(g_petites)
print(f"{len(ip)} tronçons de petites rivières, {length(g_petites).sum()/1000:.0f} km")

contours = {f["properties"]["c"]: shape(f["geometry"]) for f in lire("contours.geojson")["features"]}
eau = {}
mil = points([g.interpolate(0.5, normalized=True).coords[0] for g in g_petites])
arbre_mil = STRtree(mil)
for code, geo in contours.items():
    g = shapely.transform(geo, L93.transform, interleaved=False).buffer(0)
    prepare(g)
    idx = arbre_mil.query(g, predicate="intersects")
    par_nom = {}
    for i in idx:
        if noms[ip[i]]:
            par_nom[noms[ip[i]]] = par_nom.get(noms[ip[i]], 0) + length(g_petites[i])
    x, y = L93.transform(communes[code]["lon"], communes[code]["lat"])
    proche = arbre.query(points(x, y).buffer(1500), predicate="intersects")
    village = float(sum(g_petites[i].intersection(points(x, y).buffer(1500)).length for i in proche)) / 1000
    d = float(arbre.query_nearest(points(x, y), return_distance=True)[1][0])
    eau[code] = {"km": round(float(length(g_petites[idx]).sum()) / 1000, 1), "kmv": round(village, 1), "dv": round(d),
                 "noms": [n for n, l in sorted(par_nom.items(), key=lambda t: -t[1])[:5] if l > 400]}

# Tracés simplifiés des cours d'eau nommés, pour l'affichage d'ensemble
grp = {}
for i in np.flatnonzero(nat & air & (noms != "")):
    grp.setdefault((noms[i], int(larg[i] > 2)), []).append(geoms[i])
feats = []
for (n, gros), gs in grp.items():
    m = simplify(line_merge(multilinestrings(gs)), 90)
    for l in getattr(m, "geoms", [m]):
        if l.length < 1500:
            continue
        c = np.column_stack(WGS.transform(*get_coordinates(l).T))
        feats.append({"type": "Feature", "properties": {"n": n, "g": gros},
                      "geometry": {"type": "LineString", "coordinates": [[round(a, 4), round(b, 4)] for a, b in c.tolist()]}})
ecrire("rivieres.geojson", {"type": "FeatureCollection", "features": feats}, SORTIE)

# ── Ventes
c = duckdb.connect()
fichiers = [str(BRUT / f"dvf_{a}_{d}.csv.gz") for a in ANNEES_DVF for d in DEPTS]
v = c.execute("""
with b as (select * from read_csv(?, all_varchar=true, union_by_name=true) where nature_mutation='Vente'),
par as (select id_mutation, sum(s) terrain from (
          select distinct id_mutation, id_parcelle, code_nature_culture, code_nature_culture_speciale, try_cast(surface_terrain as double) s from b) group by 1),
loc as (select id_mutation, count(*) filter (type_local='Maison') nm, count(*) filter (type_local='Appartement') na,
          count(*) filter (type_local like 'Local%') nl, sum(sb) filter (type_local in ('Maison','Appartement')) surf, max(np) pieces,
          max(id_parcelle) filter (type_local in ('Maison','Appartement')) parc
        from (select distinct id_mutation, id_parcelle, type_local, lot1_numero, try_cast(surface_reelle_bati as double) sb, try_cast(nombre_pieces_principales as int) np from b) group by 1),
tete as (select id_mutation, any_value(date_mutation) d, max(try_cast(valeur_fonciere as double)) prix, count(distinct valeur_fonciere) nv, any_value(code_commune) com,
          bool_and(coalesce(code_nature_culture,'')='AB') tout_ab, max(id_parcelle) p1, count(distinct code_commune) nc from b group by 1)
select t.*, par.terrain, loc.nm, loc.na, loc.nl, loc.surf, loc.pieces, coalesce(loc.parc, t.p1) parcelle
from tete t join par using(id_mutation) join loc using(id_mutation) where prix>1000 and nc=1 and nv=1""", [fichiers]).df()
pos = c.execute("""select id_parcelle parcelle, any_value(try_cast(longitude as double)) lon, any_value(try_cast(latitude as double)) lat
                   from read_csv(?, all_varchar=true, union_by_name=true) group by 1""", [fichiers]).df()
v = v[v.com.isin(communes)].merge(pos, on="parcelle", how="left")
v["an"] = v.d.astype(str).str[:4].astype(int)
print(len(v), "ventes dans la zone")

mais = v[(v.nm == 1) & (v.na == 0) & (v.nl == 0) & (v.surf >= 25) & (v.surf <= 400)].copy()
mais["m2"] = mais.prix / mais.surf
mais = mais[mais.m2.between(300, 15000)]
app = v[(v.nm == 0) & (v.na == 1) & (v.nl == 0) & (v.surf >= 12) & (v.surf <= 300)].copy()
app["m2"] = app.prix / app.surf
app = app[app.m2.between(300, 15000)]
ter = v[(v.nm == 0) & (v.na == 0) & (v.nl == 0) & v.tout_ab & v.terrain.between(200, 5000)].copy()
ter["m2"] = ter.prix / ter.terrain
ter = ter[ter.m2.between(5, 1500)]
print(len(mais), "maisons,", len(app), "appartements,", len(ter), "terrains à bâtir")

ok = mais.lon.notna()
x, y = L93.transform(mais.lon[ok].values, mais.lat[ok].values)
pts = points(x, y)
mais["dist"] = np.inf
i, d = arbre.query_nearest(pts, return_distance=True, all_matches=False)
mais.loc[mais.index[ok][i[0]], "dist"] = d
mais.loc[mais.index[ok][i[0]], "riv"] = noms[ip[i[1]]]
seuil = np.minimum(90, 12 + 1.3 * np.sqrt(mais.terrain.fillna(0) / math.pi))
mais["eau"] = (mais.dist <= seuil) & (mais.terrain > 150)
print(int(mais.eau.sum()), "maisons vendues au bord d'une petite rivière")

# Valeur de repli : médiane des ventes à moins de 12 km (mairies), si la commune a trop peu de ventes
codes = list(communes)
XY = np.array([L93.transform(communes[k]["lon"], communes[k]["lat"]) for k in codes])
par_com = {k: g for k, g in mais.groupby("com")}
prix = {}
for n, k in enumerate(codes):
    g = par_com.get(k, mais.iloc[:0])
    rec = g[g.an >= ANNEES_DVF[-3]]
    p = {"n": len(g), "ne": int(g.eau.sum())}
    if len(rec) >= 8:
        p.update(m2=rec.m2.median(), med=rec.prix.median(), src="3 ans")
    elif len(g) >= 5:
        p.update(m2=g.m2.median(), med=g.prix.median(), src="5 ans")
    else:
        dist = np.hypot(*(XY - XY[n]).T)
        for rayon in (8000, 12000, 20000):
            vois = [par_com[codes[j]] for j in np.flatnonzero(dist < rayon) if codes[j] in par_com]
            tot = pd.concat(vois) if vois else mais.iloc[:0]
            if len(tot) >= 15:
                break
        p.update(m2=tot.m2.median(), med=tot.prix.median(), src=f"voisinage {rayon//1000} km")
    if len(g) >= 5:
        q = g.m2.quantile([.25, .75])
        p["q"] = [round(q.iloc[0]), round(q.iloc[1])]
    if g.terrain.notna().any():
        p["ter"] = round(g.terrain.median())
    p["m2"], p["med"] = round(p["m2"]), round(p["med"])
    p["an"] = [[int(a), round(h.m2.median()), len(h)] for a, h in g.groupby("an")]
    prix[k] = p
for df, cle in ((app, "app"), (ter, "tab")):
    for k, g in df.groupby("com"):
        if len(g) >= 4:
            prix[k][cle] = [round(g.m2.median()), len(g)]
ecrire("prix.json", prix)
for k in eau:
    eau[k]["ventes"] = prix[k]["ne"]
    eau[k]["part"] = round(100 * prix[k]["ne"] / prix[k]["n"], 1) if prix[k]["n"] >= 10 else None
ecrire("eau.json", eau)

b = mais[mais.eau & ok].sort_values("d", ascending=False)
ecrire("ventes_eau.json", {"champs": ["lon", "lat", "prix", "surface", "terrain", "pieces", "date", "distance", "riviere", "commune", "parcelle"],
       "lignes": [[round(r.lon, 5), round(r.lat, 5), round(r.prix), round(r.surf), round(r.terrain), int(r.pieces or 0), str(r.d)[:7], round(r.dist),
                   r.riv, r.com, r.parcelle] for r in b.itertuples()]}, SORTIE)
