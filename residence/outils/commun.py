"""Réglages et petites fonctions partagées par les scripts de préparation des données."""
import json, os, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import requests

# Centre-ville de Gardanne (volontairement pas une adresse précise : le dépôt est public).
MAISON = (5.4667, 43.4545)
DUREES_ISO = [60, 90, 120, 150, 180]           # minutes
DEPTS = ["04", "05", "06", "07", "11", "12", "13", "26", "30", "34", "38", "48", "83", "84"]
ANNEES_DVF = [2021, 2022, 2023, 2024, 2025]
ANNEES_CLIMAT = range(2015, 2025)              # 10 ans complets

ICI = Path(__file__).resolve().parent
SORTIE = ICI.parent / "data"
CACHE = Path(os.environ.get("RESIDENCE_CACHE", ICI / "cache"))
BRUT = CACHE / "brut"
BRUT.mkdir(parents=True, exist_ok=True)
SORTIE.mkdir(parents=True, exist_ok=True)

GEOPF = "https://data.geopf.fr"
METEO = "https://meteofrance.s3.sbg.io.cloud.ovh.net/data"
session = requests.Session()
session.headers["User-Agent"] = "Mozilla/5.0 (choix-residence)"


def get(url, essais=5, **kw):
    for i in range(essais):
        try:
            r = session.get(url, timeout=kw.pop("timeout", 90), **kw)
            if r.status_code == 200:
                return r
            if r.status_code in (400, 404):
                r.raise_for_status()
        except requests.HTTPError:
            raise
        except requests.RequestException:
            pass
        time.sleep(1.5 * 2 ** i)
    raise RuntimeError(f"Échec : {url}")


def telecharge(nom, url):
    """Télécharge une fois dans le cache, renvoie le chemin."""
    f = BRUT / nom
    if not f.exists() or f.stat().st_size == 0:
        r = get(url)
        tmp = f.with_name(f.name + ".part")
        tmp.write_bytes(r.content)
        tmp.rename(f)
    return f


def en_parallele(fn, items, n=8):
    with ThreadPoolExecutor(n) as ex:
        return list(ex.map(fn, items))


def lire(nom):
    return json.loads((CACHE / nom).read_text())


def ecrire(nom, obj, dossier=None):
    f = (dossier or CACHE) / nom
    f.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))
    print(f"{f.name} : {f.stat().st_size/1024:.0f} Ko")
