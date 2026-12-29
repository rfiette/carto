"""Réunit tout dans data/communes.json et simplifie les contours (mapshaper)."""
import math, subprocess
from datetime import date
from commun import *

com, tra, prix, eau, cli, nat, vie, ris, sol = (lire(f + ".json") for f in
    ("communes", "trajets", "prix", "eau", "climat", "nature", "vie", "risques", "soleil"))
urg = lire("urgences.json")


def km(a, b, c, d):
    return math.hypot((a - c) * 111.32 * math.cos(math.radians(b)), (b - d) * 110.57)


def nom_riv(n):
    n = n.split("/")[0].strip()
    return n[0].upper() + n[1:]


out = {}
for c, b in com.items():
    if c not in tra or tra[c][0] > 180 * 60:
        continue
    e, v = dict(eau[c]), dict(vie[c])
    e["noms"] = [nom_riv(n) for n in e["noms"] if "canal" not in n.lower()][:4]
    e["dens"] = round(e["km"] / b["km2"], 2) if b["km2"] else 0
    v["urg"] = round(min(km(b["lon"], b["lat"], u[2], u[3]) for u in urg))
    r = dict(ris[c])
    if "asec" in r:
        e["asec"] = r.pop("asec")
    out[c] = {**b, "min": round(tra[c][0] / 60), "km": tra[c][1], "alt": cli[c].pop("alt"),
              "prix": prix[c], "eau": e, "cli": cli[c], "sol": sol[c], "nat": nat[c], "vie": v, "ris": r}
ecrire("communes.json", {"maj": date.today().isoformat(), "maison": MAISON, "dvf": [ANNEES_DVF[0], ANNEES_DVF[-1]], "communes": out}, SORTIE)
print(len(out), "communes à moins de 3 h")
f = lire("contours.geojson")
f["features"] = [x for x in f["features"] if x["properties"]["c"] in out]
ecrire("contours_ok.geojson", f)
subprocess.run(["npx", "--yes", "mapshaper@0.6.102", str(CACHE / "contours_ok.geojson"), "-simplify", "7%", "keep-shapes",
                "-o", str(SORTIE / "contours.geojson"), "precision=0.0001", "force"], check=True)
v = json.loads((SORTIE / "ventes_eau.json").read_text())
v["lignes"] = [l for l in v["lignes"] if l[9] in out]
ecrire("ventes_eau.json", v, SORTIE)
