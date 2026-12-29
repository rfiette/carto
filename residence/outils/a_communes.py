"""Isochrones depuis Gardanne (IGN) et communes dont la mairie est à moins de 3 h."""
from shapely.geometry import shape, Point, Polygon, MultiPolygon, mapping
from shapely import prepare
from commun import *


def iso(m):
    url = (f"{GEOPF}/navigation/isochrone?resource=bdtopo-valhalla&profile=car&costType=time"
           f"&point={MAISON[0]},{MAISON[1]}&costValue={m*60}&direction=departure")
    return shape(get(url).json()["geometry"]).buffer(0)


def lisible(g):
    """Contour lisible à l'écran : on referme les fentes, on retire les îlots et les trous de moins de 60 km² environ."""
    g = g.buffer(0.012).buffer(-0.012).simplify(0.004).buffer(0)
    mini = 0.007
    return MultiPolygon([Polygon(p.exterior, [t for t in p.interiors if Polygon(t).area > mini])
                         for p in getattr(g, "geoms", [g]) if p.area > mini])


isos = dict(zip(DUREES_ISO, en_parallele(iso, DUREES_ISO, 2)))
feats = []
for m in sorted(isos, reverse=True):
    g = lisible(isos[m])
    feats.append({"type": "Feature", "properties": {"min": m}, "geometry": mapping(g)})
txt = json.loads(json.dumps(feats), parse_float=lambda s: round(float(s), 4))
ecrire("isochrones.geojson", {"type": "FeatureCollection", "features": txt}, SORTIE)

zone = isos[180].buffer(0.02)
prepare(zone)


def dept(d):
    base = f"https://geo.api.gouv.fr/departements/{d}/communes?format=geojson&fields=code,nom,population,surface,codesPostaux,codeEpci"
    cont = get(base + "&geometry=contour").json()["features"]
    mairie = {f["properties"]["code"]: f["geometry"]["coordinates"] for f in get(base + "&geometry=mairie").json()["features"]}
    return cont, mairie


communes, contours = {}, []
for d, (cont, mairie) in zip(DEPTS, en_parallele(dept, DEPTS, 4)):
    n = 0
    for f in cont:
        p = f["properties"]
        lon, lat = mairie[p["code"]]
        if not zone.contains(Point(lon, lat)):
            continue
        n += 1
        communes[p["code"]] = {"nom": p["nom"], "dep": d, "pop": p.get("population") or 0, "km2": round((p.get("surface") or 0) / 100, 1),
                               "cp": (p.get("codesPostaux") or [""])[0], "lon": round(lon, 5), "lat": round(lat, 5)}
        contours.append({"type": "Feature", "properties": {"c": p["code"]}, "geometry": f["geometry"]})
    print(d, n, "/", len(cont))
print(len(communes), "communes")
ecrire("communes.json", communes)
ecrire("contours.geojson", {"type": "FeatureCollection", "features": contours})
