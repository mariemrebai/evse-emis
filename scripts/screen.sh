#!/usr/bin/env bash
# Ouvre l'interface de la borne sur l'ÉCRAN DU RASPBERRY (celui visible dans VNC).
# Fonctionne aussi depuis le terminal de VS Code (connexion SSH) : on indique
# à Chromium quel écran utiliser (bureau Wayland du Pi).
#
#   ~/evse_ui/scripts/screen.sh            -> mode développement (port 5173)
#   ~/evse_ui/scripts/screen.sh 3000       -> mode final (port 3000)
#   ~/evse_ui/scripts/screen.sh 3000 kiosk -> mode final en plein écran
set -euo pipefail

PORT="${1:-5173}"
MODE="${2:-window}"
URL="http://localhost:${PORT}"

export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"

if [ ! -S "${XDG_RUNTIME_DIR}/${WAYLAND_DISPLAY}" ]; then
  echo "Aucun bureau graphique ouvert sur le Raspberry (session Wayland introuvable)." >&2
  exit 1
fi

if [ "$MODE" = "kiosk" ]; then
  WINDOW_ARGS=(--kiosk --noerrdialogs --disable-infobars --disable-session-crashed-bubble)
else
  WINDOW_ARGS=(--app="$URL" --window-size=1280,800)
fi

# Lancé en arrière-plan et détaché : le terminal reste libre
setsid chromium --ozone-platform=wayland --password-store=basic "${WINDOW_ARGS[@]}" "$URL" >/dev/null 2>&1 &
echo "Interface ouverte sur l'écran du Raspberry : $URL"
