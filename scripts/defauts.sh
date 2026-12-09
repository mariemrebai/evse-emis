#!/usr/bin/env bash
# Simulateur de la STM32 et des 2 MFM, pour tester les défauts À LA MAIN.
#
# Utilisation (scripts/dev.sh doit tourner dans un autre terminal) :
#   scripts/defauts.sh
# puis taper les commandes dans ce terminal :
#   fault 5      arrêt d'urgence          fault 4   différentiel (fuite)
#   fault 2      contacteur soudé         fault 9   surchauffe
#   cp E / cp F  pilote à 0 V / -12 V     jam       verrou bloqué
#   mute 14      STM32 muette             mute 10   MFM installation muette
#   temp 70      température élevée       load 30 30 30   maison très chargée
#   unplug/plug  débrancher / brancher le câble
#   clear, cp ok, unmute 14   retour à la normale      help   toutes les commandes
# Ctrl + C (ou quit) arrête le simulateur : la borne affiche alors
# « la carte ne répond pas ».
#
# Il faut "mode": "hardware" et "rs485.path": "/run/user/1000/evse-rs485"
# dans backend/data/config.json.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SIM="$ROOT/tools/modbus-sim"

if [ ! -x "$SIM/.venv/bin/python" ]; then
  echo "Simulateur non installé : voir tools/modbus-sim/README.md" >&2
  exit 1
fi

# Un seul simulateur à la fois sur le port virtuel
if pgrep -f "[s]imulator.py" > /dev/null; then
  echo "Un simulateur tourne déjà : arrêtez-le d'abord (Ctrl + C dans son terminal)." >&2
  exit 1
fi

cd "$SIM"
exec .venv/bin/python simulator.py --auto "$@"
