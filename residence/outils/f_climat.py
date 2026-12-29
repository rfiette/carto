"""Climat moyen 2015-2024 : températures des stations Météo-France ramenées à l'altitude du village (0,6 °C / 100 m),
pluie, neige et rayonnement de la grille SAFRAN-SIM (8 km), durée d'insolation déduite des stations qui la mesurent."""
import numpy as np, pandas as pd
from pyproj import Transformer
from commun import *

communes = lire("communes.json")
codes = list(communes)
pos = np.array([[communes[k]["lon"], communes[k]["lat"]] for k in codes])


def alti(bloc):
    r = session.post(f"{GEOPF}/altimetrie/1.0/calcul/alti/rest/elevation.json", timeout=60, json={
        "lon": "|".join(str(p[0]) for p in bloc), "lat": "|".join(str(p[1]) for p in bloc),
        "resource": "ign_rge_alti_wld", "delimiter": "|", "indent": "false", "measures": "false", "zonly": "true"})
    r.raise_for_status()
    return r.json()["elevations"]


f = CACHE / "altitude.json"
if not f.exists():
    z = [a for i in range(0, len(pos), 500) for a in alti(pos[i:i + 500])]
    ecrire("altitude.json", dict(zip(codes, [round(a) for a in z])))
alt = np.array([lire("altitude.json")[k] for k in codes], float)

T = Transformer.from_crs(4326, 2154, always_xy=True)
XY = np.column_stack(T.transform(pos[:, 0], pos[:, 1])) / 1000

# ── Stations
deps = sorted(set(DEPTS) | {"73", "09", "66", "81"})
cols = ["NUM_POSTE", "NOM_USUEL", "LAT", "LON", "ALTI", "AAAAMM", "RR", "NBJRR1", "TX", "TN", "NBJTX30", "NBJTX35", "NBJGELEE", "NBJTNS20", "INST", "GLOT", "NBJNEIG"]
fic = en_parallele(lambda d: telecharge(f"mens_{d}.csv.gz", f"{METEO}/synchro_ftp/BASE/MENS/MENSQ_{d}_previous-1950-2024.csv.gz"), deps, 6)
S = pd.concat([pd.read_csv(x, sep=";", usecols=cols, dtype={"NUM_POSTE": str}) for x in fic])
S = S[S.AAAAMM.between(201501, 202412)]
S["mois"] = S.AAAAMM % 100
st = S.groupby("NUM_POSTE").agg(nom=("NOM_USUEL", "first"), lat=("LAT", "first"), lon=("LON", "first"), alti=("ALTI", "first"))
st["x"], st["y"] = np.array(T.transform(st.lon.values, st.lat.values)) / 1000


def normales(col, mini=6):
    """12 moyennes mensuelles par station, si chaque mois a au moins `mini` années."""
    t = S.dropna(subset=[col]).groupby(["NUM_POSTE", "mois"])[col].agg(["mean", "count"]).reset_index()
    t = t[t["count"] >= mini].pivot(index="NUM_POSTE", columns="mois", values="mean").dropna()
    return st.loc[t.index], t.values


def interpole(col, gradient=0.0, n=8, dz=400.0):
    s, m = normales(col)
    d = np.hypot(XY[:, None, 0] - s.x.values, XY[:, None, 1] - s.y.values)
    h = (alt[:, None] - s.alti.values)
    w = 1 / (d + 4) ** 2 * np.exp(-np.abs(h) / dz)
    k = np.argsort(-w, axis=1)[:, :n]
    ww = np.take_along_axis(w, k, 1)
    corr = np.take_along_axis(h, k, 1) * gradient
    print(col, len(s), "stations")
    return ((m[k] + corr[..., None]) * ww[..., None]).sum(1) / ww.sum(1)[:, None]


tx, tn = interpole("TX", -0.0060), interpole("TN", -0.0045)
j30, gel, jpl = interpole("NBJTX30", dz=150), interpole("NBJGELEE", dz=150), interpole("NBJRR1")

# ── Grille SIM
def grille(a):
    f = telecharge(f"sim_{a}.csv.gz", f"{METEO}/REF_CC/SIM_MENS/MENS_SIM2_{a}.csv.gz")
    d = pd.read_csv(f, sep=";", usecols=["LAMBX", "LAMBY", "DATE", "PRENEI", "PRETOTM"])
    return d[(d.LAMBY < 21500) & (d.LAMBX > 5500)]


G = pd.concat(en_parallele(grille, ANNEES_CLIMAT, 4))
G["mois"] = G.DATE % 100
G = G.groupby(["LAMBX", "LAMBY", "mois"])[["PRENEI", "PRETOTM"]].mean().unstack()
T2 = Transformer.from_crs(4326, 27572, always_xy=True)
X2 = np.column_stack(T2.transform(pos[:, 0], pos[:, 1])) / 100
gx = np.array([list(i) for i in G.index], float)
d = np.hypot(X2[:, None, 0] - gx[:, 0], X2[:, None, 1] - gx[:, 1])
k = np.argsort(d, axis=1)[:, :4]
w = 1 / (np.take_along_axis(d, k, 1) + 10) ** 2
w /= w.sum(1)[:, None]
pluie = (G["PRETOTM"].values[k] * w[..., None]).sum(1)
neige = (G["PRENEI"].values[k] * w[..., None]).sum(1)
print("maille la plus proche, max :", d.min(1).max() / 10, "km")

# ── Insolation : INST est en minutes
s, m = normales("INST", 5)
print("insolation :", {n: round(v) for n, v in zip(s.nom, m.sum(1) / 60)})
d = np.hypot(XY[:, None, 0] - s.x.values, XY[:, None, 1] - s.y.values)
k = np.argsort(d, axis=1)[:, :4]
w = 1 / (np.take_along_axis(d, k, 1) + 8) ** 2
w /= w.sum(1)[:, None]
soleil = (m[k] / 60 * w[..., None]).sum(1)

out = {}
for i, c in enumerate(codes):
    r = lambda v, n=0: [round(float(q), n) if n else round(float(q)) for q in v[i]]
    out[c] = {"alt": int(alt[i]), "tx": r(tx, 1), "tn": r(tn, 1), "rr": r(pluie), "sol": r(soleil), "nei": round(float(neige[i].sum())),
              "j30": round(float(j30[i].sum())), "gel": round(float(gel[i].sum())), "jp": round(float(jpl[i].sum()))}
ecrire("climat.json", out)
for k in ("13041", "04070", "84003", "05061", "48050", "06088"):
    if k in out:
        o = out[k]; print(communes[k]["nom"], o["alt"], "m juil", o["tx"][6], "janv", o["tn"][0], "pluie", sum(o["rr"]), "soleil", sum(o["sol"]), "j30", o["j30"], "gel", o["gel"], "neige", o["nei"])
