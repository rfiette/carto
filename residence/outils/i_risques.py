"""Risques (Géorisques) et assèchement des ruisseaux en été (réseau ONDE de l'OFB, via Hub'Eau)."""
import numpy as np
from collections import defaultdict
from pyproj import Transformer
from commun import *

communes = lire("communes.json")
codes = list(communes)
API = "https://georisques.gouv.fr/api/v1/gaspar/"
out = {c: {"ino": 0, "sec": 0, "der": None, "r": []} for c in codes}


def lot(cs):
    q = ",".join(cs)
    cat, page = [], 1
    while True:
        r = get(API + "catnat", params={"code_insee": q, "page_size": 100, "page": page}).json()
        cat += r["data"]
        if page >= r["total_pages"]:
            break
        page += 1
    ris = get(API + "risques", params={"code_insee": q, "page_size": 100}).json()["data"]
    return cat, ris


for cat, ris in en_parallele(lot, [codes[i:i + 10] for i in range(0, len(codes), 10)], 6):
    vus = set()
    for a in cat:
        c, an = a["code_insee"], int(a["date_debut_evt"][-4:])
        cle = (c, a["libelle_risque_jo"], a["date_debut_evt"])
        if c not in out or an < 1995 or cle in vus:
            continue
        vus.add(cle)
        if "nondation" in a["libelle_risque_jo"]:
            out[c]["ino"] += 1
            out[c]["der"] = max(out[c]["der"] or 0, an)
        elif "cheresse" in a["libelle_risque_jo"]:
            out[c]["sec"] += 1
    for r in ris:
        if r["code_insee"] in out:
            n = {x["num_risque"] for x in r["risques_detail"]}
            out[r["code_insee"]]["r"] = [k for k, v in (("ino", "11"), ("feu", "16"), ("mvt", "12"), ("ind", "21"), ("nuc", "22"), ("bar", "23")) if v in n]


def onde(d):
    res, page = [], 1
    while True:
        r = session.get("https://hubeau.eaufrance.fr/api/v1/ecoulement/observations", timeout=60, params={
            "code_departement": d, "date_observation_min": "2020-05-01", "size": 5000, "page": page,
            "fields": "code_station,libelle_station,longitude,latitude,date_observation,code_ecoulement"})
        r.raise_for_status()
        j = r.json()
        res += j["data"]
        if len(res) >= j["count"] or not j["data"]:
            return res
        page += 1


S = defaultdict(lambda: [0, 0, 0, None])
for obs in en_parallele(onde, DEPTS, 4):
    for o in obs:
        if o["date_observation"][5:7] not in ("06", "07", "08", "09") or not o["code_ecoulement"]:
            continue
        s = S[o["code_station"]]
        s[0] += 1
        s[1] += o["code_ecoulement"][0] == "3"
        s[2] += o["code_ecoulement"][0] == "2"
        s[3] = (o["libelle_station"], o["longitude"], o["latitude"])
st = [[s[3][0], round(s[3][1], 4), round(s[3][2], 4), round(100 * s[1] / s[0]), round(100 * s[2] / s[0]), s[0]] for s in S.values() if s[0] >= 6]
ecrire("onde.json", {"champs": ["nom", "lon", "lat", "pct_sec", "pct_sans_courant", "n"], "lignes": st}, SORTIE)
T = Transformer.from_crs(4326, 2154, always_xy=True)
a = np.column_stack(T.transform([s[1] for s in st], [s[2] for s in st]))
for c in codes:
    d = np.hypot(*(a - np.array(T.transform(communes[c]["lon"], communes[c]["lat"]))).T)
    k = [i for i in np.argsort(d)[:3] if d[i] < 15000]
    if k:
        out[c]["asec"] = round(float(np.average([st[i][3] for i in k], weights=[1 / (d[i] + 1000) for i in k])))
ecrire("risques.json", out)
print(len(st), "stations ONDE ;", sum("asec" in o for o in out.values()), "communes ;", sum(o["ino"] > 0 for o in out.values()), "avec inondation")
