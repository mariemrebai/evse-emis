#!/usr/bin/env bash
# Lance Chromium en plein écran (mode kiosque) sur l'interface de la borne.
# Attend que le backend réponde avant d'ouvrir la page.
set -euo pipefail

URL="${EVSE_URL:-http://localhost:3000}"
# Profil Chromium réservé à la borne (séparé du navigateur de développement)
PROFILE="${HOME}/.config/evse-kiosk"

# Écran du Raspberry (permet aussi le lancement depuis SSH / VS Code)
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"

# Attendre le backend (60 s max)
for _ in $(seq 1 60); do
  curl -fs "$URL/api/settings" > /dev/null && break
  sleep 1
done

# Après une coupure de courant, Chromium croit avoir « planté » et propose de
# restaurer les onglets : on efface cette trace avant de le relancer.
PREFS="$PROFILE/Default/Preferences"
if [ -f "$PREFS" ]; then
  sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' "$PREFS"
fi

exec chromium \
  --ozone-platform=wayland \
  --user-data-dir="$PROFILE" \
  --kiosk \
  --noerrdialogs \
  --password-store=basic \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --disable-features=Translate \
  --no-first-run \
  --disable-pinch \
  --overscroll-history-navigation=0 \
  --check-for-update-interval=31536000 \
  "$URL"
