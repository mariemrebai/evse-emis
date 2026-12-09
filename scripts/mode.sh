#!/usr/bin/env bash
# Bascule le Raspberry entre MODE BORNE (livraison client) et MODE DEV.
#
#   ~/evse_ui/scripts/mode.sh borne    à l'allumage : backend + interface plein
#                                      écran, sans aucune commande ; veille auto
#   ~/evse_ui/scripts/mode.sh dev      bureau Raspberry normal, backend arrêté
#                                      (pour utiliser scripts/dev.sh)
#   ~/evse_ui/scripts/mode.sh status   affiche le mode actuel
#
# Le changement d'affichage prend effet au prochain redémarrage (sudo reboot).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
AUTOSTART="$HOME/.config/labwc/autostart"
UNIT_DIR="$HOME/.config/systemd/user"

case "${1:-status}" in
  borne)
    echo "→ Compilation de l'interface et de l'application mobile…"
    (cd "$ROOT/frontend" && npm run build)
    (cd "$ROOT/mobile" && npm run build)

    echo "→ Arrêt du mode développement…"
    pkill -f "^node --watch src/server.js" 2>/dev/null || true
    pkill -f "node_modules/.bin/vite" 2>/dev/null || true

    echo "→ Backend lancé au démarrage (service evse-backend)…"
    mkdir -p "$UNIT_DIR"
    cp "$ROOT/scripts/evse-backend.service" "$UNIT_DIR/"
    systemctl --user daemon-reload
    systemctl --user enable evse-backend
    systemctl --user restart evse-backend
    loginctl enable-linger "$USER" 2>/dev/null || true

    echo "→ Interface plein écran au démarrage du bureau…"
    mkdir -p "$(dirname "$AUTOSTART")"
    cp "$ROOT/scripts/labwc-autostart" "$AUTOSTART"

    echo
    echo "MODE BORNE activé. Redémarrez le Raspberry : sudo reboot"
    ;;
  dev)
    systemctl --user disable --now evse-backend 2>/dev/null || true
    rm -f "$AUTOSTART"
    echo "MODE DEV activé : backend arrêté. Lancez ~/evse_ui/scripts/dev.sh"
    echo "Le bureau Raspberry normal reviendra au prochain redémarrage (sudo reboot)."
    ;;
  status)
    if [ -f "$AUTOSTART" ] && grep -q start-kiosk "$AUTOSTART"; then
      echo "Mode : BORNE"
    else
      echo "Mode : DEV"
    fi
    echo "Backend (service) : $(systemctl --user is-active evse-backend 2>/dev/null || true)"
    ;;
  *)
    echo "Usage : $0 borne | dev | status" >&2
    exit 1
    ;;
esac
