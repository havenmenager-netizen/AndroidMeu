#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/docker/docker-compose.yml"

echo "=== Atualização segura do Android Cloud Automático ==="
echo "Regra ativa: volumes persistentes e ./data/android-data NUNCA são removidos."

cd "$ROOT_DIR"

if [[ -d .git ]]; then
  git pull --ff-only
fi

if command -v npm >/dev/null 2>&1; then
  npm install
  npm run build
fi

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  # Recria apenas os containers preservando volumes nomeados e bind mounts
  docker compose -f "$COMPOSE_FILE" up -d --no-deps --build control-panel
  echo "Painel atualizado sem remover o volume Android."
fi

echo "Atualização concluída com dados persistentes intactos."
