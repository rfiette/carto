"""Ventes immobilières (DVF géolocalisé, data.gouv.fr) : un fichier par département et par année."""
from commun import *

en_parallele(lambda x: telecharge(f"dvf_{x[0]}_{x[1]}.csv.gz",
             f"https://files.data.gouv.fr/geo-dvf/latest/csv/{x[0]}/departements/{x[1]}.csv.gz"),
             [(a, d) for a in ANNEES_DVF for d in DEPTS], 6)
