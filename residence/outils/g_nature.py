"""Espaces naturels (INPN / PatriNat, via le WFS de la Géoplateforme) : part de chaque commune et tracés simplifiés."""
import shapely
from pyproj import Transformer
from shapely import STRtree, prepare, union_all, make_valid, set_precision
from shapely.geometry import shape, mapping
from commun import *

COUCHES = {"pn": ("patrinat_pn2:pn", "Parc national (cœur)"), "pnr": ("patrinat_pnr:pnr", "Parc naturel régional"),
           "n2h": ("patrinat_sic:sic", "Natura 2000 (habitats)"), "n2o": ("patrinat_zps:zps", "Natura 2000 (oiseaux)"),
           "rnn": ("patrinat_rnn:rnn", "Réserve naturelle"), "rnr": ("patrinat_rnr:rnr", "Réserve naturelle"),
           "apb": ("patrinat_apb:apb", "Arrêté de biotope"), "zn1": ("patrinat_znieff1:znieff1", "ZNIEFF 1")}
zone = shape(json.loads((SORTIE / "isochrones.geojson").read_text())["features"][0]["geometry"]).buffer(0.05)
x0, y0, x1, y1 = zone.bounds
vers = Transformer.from_crs(4326, 2154, always_xy=True).transform
retour = Transformer.from_crs(2154, 4326, always_xy=True).transform


def couche(k):
    f = CACHE / f"nat_{k}.json"
    if not f.exists():
        out, start = [], 0
        while True:
            fs = get(f"{GEOPF}/wfs/ows", params={"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": COUCHES[k][0],
                     "outputFormat": "application/json", "srsName": "EPSG:4326", "count": 1000, "startIndex": start,
                     "bbox": f"{y0},{x0},{y1},{x1},urn:ogc:def:crs:EPSG::4326"}).json()["features"]
            out += [{"n": t["properties"]["nom_site"], "u": t["properties"].get("url_fiche"), "g": t["geometry"]} for t in fs]
            if len(fs) < 1000:
                break
            start += 1000
        ecrire(f.name, out)
    return k, lire(f.name)


D = dict(en_parallele(couche, COUCHES, 4))
communes = lire("communes.json")
G = {k: [(o["n"], o["u"], make_valid(shapely.transform(shape(o["g"]), vers, interleaved=False))) for o in v] for k, v in D.items()}
print({k: len(v) for k, v in G.items()})



def hors_calcul(k, nom):
    """Aire d'adhésion des parcs nationaux et immense réserve géologique 04 : pas des milieux naturels protégés au sens strict."""
    return (k == "pn" and "dhésion" in nom) or (k == "rnn" and "éologique" in nom)


feats = []
for k, v in G.items():
    for n, u, g in v:
        s = g.simplify(120 if k in ("pnr", "pn") else 90)
        s = s.buffer(0)
        if s.is_empty or s.area < 2e4:
            continue
        m = mapping(set_precision(shapely.transform(s, retour, interleaved=False), 1e-4))
        if m["type"] in ("Polygon", "MultiPolygon"):
            if hors_calcul(k, n):
                continue
            t = "rn" if k in ("rnn", "rnr", "apb") else "n2" if k in ("n2h", "n2o") else k
            feats.append({"type": "Feature", "properties": {"t": t, "n": n, "u": u}, "geometry": m})
txt = json.loads(json.dumps(feats), parse_float=lambda s: round(float(s), 4))
for t in ("pn", "pnr", "n2", "rn", "zn1"):
    ecrire(f"nature_{t}.geojson", {"type": "FeatureCollection", "features": [f for f in txt if f["properties"]["t"] == t]}, SORTIE)

arbres = {k: (STRtree([g for *_, g in v]), v) for k, v in G.items()}
out = {}
for f in lire("contours.geojson")["features"]:
    c = make_valid(shapely.transform(shape(f["geometry"]), vers, interleaved=False)).simplify(20)
    prepare(c)
    o, tous = {}, []
    for k, (a, v) in arbres.items():
        inter = [(v[i][0], v[i][2].intersection(c)) for i in a.query(c, predicate="intersects")]
        inter = [(n, g) for n, g in inter if g.area > 0.005 * c.area]
        if not inter:
            continue
        adh = [n for n, _ in inter if k == "pn" and "dhésion" in n]
        inter = [(n, g) for n, g in inter if not hors_calcul(k, n)]
        if adh and not inter:
            o["pna"] = adh[0].split(" [")[0]
        if not inter:
            continue
        part = union_all([g for _, g in inter]).area / c.area
        if k in ("pn", "pnr"):
            o[k] = max(inter, key=lambda t: t[1].area)[0]
        if k != "pnr":
            tous += [g for _, g in inter]
        o["p_" + k] = round(100 * part)
    o["part"] = round(100 * union_all(tous).area / c.area) if tous else 0
    out[f["properties"]["c"]] = o
ecrire("nature.json", out)
