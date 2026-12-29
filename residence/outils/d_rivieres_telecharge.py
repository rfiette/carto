"""Cours d'eau permanents de la BD TOPO (IGN, service WFS), par carrés de 0,25°."""
import pickle
from shapely.geometry import box, shape
from shapely import prepare
from shapely.wkb import dumps
from commun import *

zone = shape(json.loads((SORTIE / "isochrones.geojson").read_text())["features"][0]["geometry"]).buffer(0.1)
prepare(zone)
x0, y0, x1, y1 = zone.bounds
P = 0.25
cases = [(x, y) for i in range(int((x1 - x0) / P) + 1) for j in range(int((y1 - y0) / P) + 1)
         for x, y in [(x0 + i * P, y0 + j * P)] if zone.intersects(box(x, y, x + P, y + P))]
CHAMPS = "geometrie,cleabs,nature,classe_de_largeur,cpx_toponyme_de_cours_d_eau,position_par_rapport_au_sol,fictif"
(CACHE / "riv").mkdir(exist_ok=True)


def case(c):
    f = CACHE / "riv" / f"{c[0]:.3f}_{c[1]:.3f}.pkl"
    if f.exists():
        return
    x, y = c
    out, start = [], 0
    while True:
        r = get(f"{GEOPF}/wfs/ows", params={
            "service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": "BDTOPO_V3:troncon_hydrographique",
            "outputFormat": "application/json", "count": 5000, "startIndex": start, "propertyName": CHAMPS, "sortBy": "cleabs",
            "cql_filter": f"persistance='Permanent' AND BBOX(geometrie,{y},{x},{y+P},{x+P})"}).json()["features"]
        for t in r:
            p = t["properties"]
            g = t["geometry"]
            g["coordinates"] = [q[:2] for q in g["coordinates"]]
            out.append((p["cleabs"], p["nature"], p["classe_de_largeur"], p["cpx_toponyme_de_cours_d_eau"],
                        p["position_par_rapport_au_sol"], p["fictif"], dumps(shape(g))))
        if len(r) < 5000:
            break
        start += 5000
    f.write_bytes(pickle.dumps(out))


print(len(cases), "carrés")
en_parallele(case, cases, 8)
tous = {t[0]: t for f in (CACHE / "riv").glob("*.pkl") for t in pickle.loads(f.read_bytes())}
(CACHE / "rivieres.pkl").write_bytes(pickle.dumps(list(tous.values())))
print(len(tous), "tronçons")
