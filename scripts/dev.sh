#!/usr/bin/env bash
# Mode développement : chaque modification est appliquée automatiquement.
#   - backend  : redémarre tout seul quand un fichier change (node --watch)
#   - frontend : l'écran se met à jour instantanément (Vite, rechargement à chaud)
# Interface : http://localhost:5173   ·   Arrêt : Ctrl + C
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Libère les ports si une ancienne instance tourne encore
pkill -f "^node --watch src/server.js" 2>/dev/null || true
pkill -f "^node src/server.js" 2>/dev/null || true
pkill -f "node_modules/.bin/vite" 2>/dev/null || true

(cd "$ROOT/backend" && npm run dev) &
BACKEND=$!
(cd "$ROOT/frontend" && npm run dev) &
FRONTEND=$!

# Ctrl + C arrête les deux
trap 'kill $BACKEND $FRONTEND 2>/dev/null' INT TERM EXIT
wait
