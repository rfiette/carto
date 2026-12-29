"""Temps et distance en voiture Gardanne → mairie de chaque commune (IGN, itinéraire le plus rapide, sans trafic)."""
from commun import *

communes = lire("communes.json")
f = CACHE / "trajets.json"
faits = json.loads(f.read_text()) if f.exists() else {}


def trajet(code):
    c = communes[code]
    url = (f"{GEOPF}/navigation/itineraire?resource=bdtopo-osrm&profile=car&optimization=fastest&getSteps=false&getBbox=false"
           f"&geometryFormat=polyline&start={MAISON[0]},{MAISON[1]}&end={c['lon']},{c['lat']}")
    try:
        r = get(url).json()
        return code, [round(r["duration"]), round(r["distance"] / 1000)]
    except Exception as e:
        print(code, c["nom"], e)
        return code, None


reste = [c for c in communes if not faits.get(c)]
for i in range(0, len(reste), 200):
    faits.update({k: v for k, v in en_parallele(trajet, reste[i:i + 200], 5) if v})
    ecrire("trajets.json", faits)
