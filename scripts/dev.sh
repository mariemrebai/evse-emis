#!/usr/bin/env bash
# Mode développement : chaque modification est appliquée automatiquement.
#   - backend  : redémarre tout seul quand un fichier change (node --watch)
#   - frontend : l'écran se met à jour instantanément (Vite, rechargement à chaud)
# Interface : http://localhost:5173   ·   Appli mobile : http://localhost:5174/m/
# Arrêt : Ctrl + C
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Libère les ports si une ancienne instance tourne encore
# (le service du mode borne se relancerait tout seul et reprendrait le port 3000)
systemctl --user stop evse-backend 2>/dev/null || true
pkill -f "^node --watch src/server.js" 2>/dev/null || true
pkill -f "^node src/server.js" 2>/dev/null || true
pkill -f "node_modules/.bin/vite" 2>/dev/null || true

(cd "$ROOT/backend" && npm run dev) &
BACKEND=$!

# Attendre que le backend réponde avant de lancer Vite (sinon « http proxy error »
# pendant les premières secondes, le temps que l'API démarre)
for _ in $(seq 1 30); do
  curl -s -o /dev/null http://127.0.0.1:3000/api/session && break
  sleep 0.5
done

(cd "$ROOT/frontend" && npm run dev) &
FRONTEND=$!
(cd "$ROOT/mobile" && npm run dev) &
MOBILE=$!

# Ctrl + C arrête les trois
trap 'kill $BACKEND $FRONTEND $MOBILE 2>/dev/null' INT TERM EXIT
wait
