#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/docker/docker-compose.yml"

if ! command -v docker >/dev/null 2>&1; then
  echo "ERRO: Docker não encontrado. Execute scripts/install.sh primeiro."
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "ERRO: Daemon Docker não está em execução ou o usuário atual não tem permissão."
  exit 1
fi

mkdir -p "$ROOT_DIR/data/android-data" "$ROOT_DIR/data/apks" "$ROOT_DIR/data/config"

if [[ -f "$ROOT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT_DIR/.env"
  set +a
fi

IMAGE="${REDROID_IMAGE:-redroid/redroid:13.0.0-latest}"
RES="${ANDROID_RESOLUTION:-720x1280}"
export ANDROID_WIDTH="${ANDROID_WIDTH:-${RES%x*}}"
export ANDROID_HEIGHT="${ANDROID_HEIGHT:-${RES#*x}}"
export ANDROID_DATA_DIR="${ANDROID_DATA_DIR:-$ROOT_DIR/data/android-data}"

echo "Baixando imagem Redroid: $IMAGE"
docker pull "$IMAGE"

echo "Subindo container Redroid com armazenamento persistente preservado..."
if [[ "${1:-}" == "--with-panel" ]]; then
  docker compose -f "$COMPOSE_FILE" up -d
else
  docker compose -f "$COMPOSE_FILE" up -d redroid
fi

echo "Aguardando ADB ficar acessível em ${ANDROID_ADB_HOST:-127.0.0.1}:${ANDROID_ADB_PORT:-5555}..."
if command -v adb >/dev/null 2>&1; then
  for _ in $(seq 1 20); do
    if adb connect "${ANDROID_ADB_HOST:-127.0.0.1}:${ANDROID_ADB_PORT:-5555}" >/dev/null 2>&1; then
      echo "ADB conectado com sucesso."
      break
    fi
    sleep 2
  done
fi

docker compose -f "$COMPOSE_FILE" ps
