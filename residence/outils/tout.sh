#!/bin/sh
# Refait toutes les données de residence/data (environ 15 minutes, 1 Go de cache dans outils/cache).
set -e
cd "$(dirname "$0")"
python3 a_communes.py
python3 b_trajets.py & python3 c_dvf_telecharge.py & python3 d_rivieres_telecharge.py & wait
for s in e_eau_prix f_climat g_nature h_vie i_risques j_soleil k_assemble; do python3 $s.py; done
