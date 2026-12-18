#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DRY_RUN=false

for arg in "$@"; do
  case "$arg" in
    --dry-run)
      DRY_RUN=true
      ;;
  esac
done

echo "[1/5] Executando diagnóstico completo do servidor..."
DIAG_JSON="$(python3 "$ROOT_DIR/scripts/diagnose.py" --json --workspace "$ROOT_DIR")"
python3 "$ROOT_DIR/scripts/diagnose.py" --workspace "$ROOT_DIR"

REDROID_STATUS="$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d["compatibility"]["redroid"]["status"])' <<<"$DIAG_JSON")"
CAN_INSTALL="$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print("true" if d["compatibility"]["redroid"]["canAutoInstall"] else "false")' <<<"$DIAG_JSON")"
GPU_MODE="$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d["gpu"]["recommendedRedroidGpuMode"])' <<<"$DIAG_JSON")"
PSI_OK="$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print("true" if d["androidKernel"]["psiSupported"] else "false")' <<<"$DIAG_JSON")"

if [[ "$CAN_INSTALL" != "true" ]]; then
  echo ""
  echo "ERRO: O ambiente atual não atende aos requisitos mínimos de kernel/Docker/permissões para Redroid."
  echo "Nenhum serviço falso será iniciado e nenhuma restrição do kernel da hospedagem será contornada."
  exit 2
fi

if [[ "$DRY_RUN" == "true" ]]; then
  echo ""
  echo "[DRY-RUN] Ambiente elegível ($REDROID_STATUS). Nenhuma alteração foi aplicada."
  exit 0
fi

SUDO=""
if [[ "$(id -u)" -ne 0 ]]; then
  if command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  else
    echo "ERRO: É necessário executar como root ou com sudo disponível."
    exit 1
  fi
fi

echo "[2/5] Preparando diretórios persistentes (sem apagar dados existentes)..."
mkdir -p "$ROOT_DIR/data/android-data" "$ROOT_DIR/data/apks" "$ROOT_DIR/data/config"

if [[ ! -f "$ROOT_DIR/.env" ]]; then
  cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
  sed -i "s/^REDROID_GPU_MODE=.*/REDROID_GPU_MODE=$GPU_MODE/" "$ROOT_DIR/.env"
  echo "Arquivo .env inicializado a partir de .env.example (REDROID_GPU_MODE=$GPU_MODE)."
fi

echo "[3/5] Verificando dependências do sistema (Docker, ADB, módulos Binder)..."
if ! command -v docker >/dev/null 2>&1; then
  echo "Instalando Docker Engine e Docker Compose plugin..."
  $SUDO apt-get update -y
  $SUDO apt-get install -y ca-certificates curl gnupg android-tools-adb
  curl -fsSL https://get.docker.com | $SUDO sh
fi

if ! command -v adb >/dev/null 2>&1; then
  $SUDO apt-get update -y && $SUDO apt-get install -y android-tools-adb || true
fi

if ! docker info >/dev/null 2>&1; then
  $SUDO systemctl start docker 2>/dev/null || $SUDO service docker start 2>/dev/null || true
fi

echo "[4/5] Verificando e preparando suporte Binder no kernel ($(uname -r))..."
if [[ ! -e /dev/binder && ! -d /dev/binderfs ]]; then
  if ! modinfo binder_linux >/dev/null 2>&1 && command -v apt-get >/dev/null 2>&1; then
    EXTRA_PKG="linux-modules-extra-$(uname -r)"
    if apt-cache show "$EXTRA_PKG" >/dev/null 2>&1; then
      echo "Instalando pacote $EXTRA_PKG para habilitar o módulo binder_linux..."
      $SUDO apt-get update -y
      $SUDO apt-get install -y "$EXTRA_PKG"
    fi
  fi

  if modinfo binder_linux >/dev/null 2>&1; then
    $SUDO modprobe binder_linux devices="binder,hwbinder,vndbinder" || $SUDO modprobe binder_linux || true
  fi

  if [[ ! -e /dev/binder ]] && grep -q binder /proc/filesystems; then
    $SUDO mkdir -p /dev/binderfs
    $SUDO mount -t binder binder /dev/binderfs || true
  fi
fi

if [[ ! -e /dev/binder && ! -e /dev/binderfs/binder ]]; then
  echo "ERRO: Não foi possível disponibilizar /dev/binder nem /dev/binderfs/binder neste kernel ($(uname -r))."
  echo "Verifique se linux-modules-extra-$(uname -r) contém binder_linux ou utilize a alternativa em docker/docker-compose.software.yml."
  exit 3
fi

if [[ "$PSI_OK" != "true" ]]; then
  echo "AVISO: PSI não detectado no kernel. Configure androidboot.redroid_psi=0 no docker-compose caso o boot exija."
fi

echo "[5/5] Delegando provisionamento do container Redroid..."
bash "$ROOT_DIR/scripts/setup_redroid.sh"
