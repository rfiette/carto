"""Heures de soleil direct possibles au village le 21 décembre et le 21 juin, relief compris (ciel dégagé).
Relief : tuiles d'altitude « Terrarium » (AWS Open Data / Mapzen), environ 55 m de résolution."""
import io, math
import numpy as np
from PIL import Image
from commun import *

Z = 11
communes = lire("communes.json")
lon = np.array([c["lon"] for c in communes.values()])
lat = np.array([c["lat"] for c in communes.values()])


def px(lon, lat):
    n = 256 * 2 ** Z
    return (lon + 180) / 360 * n, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n


X, Y = px(lon, lat)
tx0, tx1, ty0, ty1 = int(X.min() // 256) - 2, int(X.max() // 256) + 2, int(Y.min() // 256) - 2, int(Y.max() // 256) + 2


def tuile(t):
    f = telecharge(f"terr_{Z}_{t[0]}_{t[1]}.png", f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{t[0]}/{t[1]}.png")
    a = np.asarray(Image.open(io.BytesIO(f.read_bytes())).convert("RGB"), dtype=np.float32)
    return t, a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


M = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256), np.float32)
for (x, y), a in en_parallele(tuile, [(x, y) for x in range(tx0, tx1 + 1) for y in range(ty0, ty1 + 1)], 24):
    M[(y - ty0) * 256:(y - ty0 + 1) * 256, (x - tx0) * 256:(x - tx0 + 1) * 256] = a
X -= tx0 * 256
Y -= ty0 * 256
res = 40075016.7 * np.cos(np.radians(lat)) / (256 * 2 ** Z)
z0 = M[Y.astype(int), X.astype(int)] + 2
AZ = np.arange(0, 360, 3)
D = np.concatenate([np.arange(120, 3000, 60), np.arange(3000, 30000, 250)])
H = np.zeros((len(lon), len(AZ)))
for i, a in enumerate(np.radians(AZ)):
    for d in D:
        xx = np.clip(X + math.sin(a) * d / res, 0, M.shape[1] - 1).astype(int)
        yy = np.clip(Y - math.cos(a) * d / res, 0, M.shape[0] - 1).astype(int)
        H[:, i] = np.maximum(H[:, i], np.degrees(np.arctan((M[yy, xx] - z0 - d * d / 14_600_000) / d)))


def heures(decl):
    phi, dl = np.radians(lat), math.radians(decl)
    tot = np.zeros(len(lat))
    for h in np.arange(-8.5, 8.5, 1 / 12):
        w = math.radians(15 * h)
        haut = np.degrees(np.arcsin(np.sin(phi) * math.sin(dl) + np.cos(phi) * math.cos(dl) * math.cos(w)))
        az = (np.degrees(np.arctan2(math.sin(w), math.cos(w) * np.sin(phi) - math.tan(dl) * np.cos(phi))) + 180) % 360
        hor = H[np.arange(len(lat)), np.round(az / 3).astype(int) % 120]
        tot += (haut > np.maximum(hor, 0)) / 12
    return tot


hiv, ete = heures(-23.44), heures(23.44)
ecrire("soleil.json", {c: [round(float(a), 1), round(float(b), 1)] for c, a, b in zip(communes, hiv, ete)})
print("hiver", np.percentile(hiv, [0, 5, 50, 95, 100]), "été", np.percentile(ete, [0, 5, 50, 100]))
