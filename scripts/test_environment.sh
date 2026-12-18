#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
echo "Executando testes de diagnóstico do ambiente..."
python3 "$ROOT_DIR/scripts/diagnose.py" --workspace "$ROOT_DIR"
python3 -m unittest discover -s "$ROOT_DIR/tests" -p "test_*.py" -v
