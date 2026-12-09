#!/usr/bin/env bash
# UNE commande pour tout lancer : backend + interface + appli mobile (dev.sh),
# puis ouverture de l'interface dans une fenêtre Chromium sur l'écran du Pi.
#
#   ~/evse_ui/scripts/lancer.sh
#
# Fonctionne depuis le terminal du Raspberry comme depuis VS Code / SSH.
# Ctrl + C dans ce terminal arrête tout (la fenêtre Chromium peut rester
# ouverte : la fermer à la main).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
URL="http://localhost:5173"

# Écran du Raspberry (nécessaire quand on lance depuis SSH / VS Code)
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"

# 1) Backend + interface + appli mobile, dans ce terminal
"$ROOT/scripts/dev.sh" &
DEV=$!
trap 'kill $DEV 2>/dev/null; wait $DEV 2>/dev/null' INT TERM EXIT

# 2) Attendre que l'interface réponde (60 s max)
for _ in $(seq 1 120); do
  curl -fs -o /dev/null "$URL" && break
  sleep 0.5
done

# 3) Fenêtre Chromium « application » (sans barre d'adresse)
chromium \
  --app="$URL" \
  --password-store=basic \
  --ozone-platform=wayland \
  --noerrdialogs \
  > /dev/null 2>&1 &

# Les journaux de la borne restent affichés ici jusqu'à Ctrl + C
wait $DEV
