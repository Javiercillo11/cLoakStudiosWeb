#!/usr/bin/env bash
# Lanza scene.py en el Blender de Windows desde WSL. Los argumentos pasan tal cual al script.
#   tools/prerender/render.sh --frames 0,80,160 --width 960 --height 540 --out media/prerender/preview
# Las rutas de --out, --camera y --save-blend se dan en formato WSL y aquí se convierten a Windows.
set -euo pipefail
cd "$(dirname "$0")/../.."
BLENDER="${BLENDER:-/mnt/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
args=()
while [ $# -gt 0 ]; do
  case "$1" in
    --out|--camera|--save-blend) mkdir -p "$(dirname "$2")"; [ "$1" = --out ] && mkdir -p "$2"; args+=("$1" "$(wslpath -w "$2")"); shift 2 ;;
    *) args+=("$1"); shift ;;
  esac
done
# El puente WSL → Windows falla a ratos («accept4 failed 110») cuando Windows va cargado: se reintenta.
log="$(mktemp)"
for attempt in $(seq 1 40); do
  "$BLENDER" -b --factory-startup --python "$(wslpath -w tools/prerender/scene.py)" -- "${args[@]}" 2>&1 | tee "$log" | grep --line-buffered -E "^\[|Error|Traceback|^  File|Exception" || true
  if grep -q "accept4 failed" "$log" && ! grep -q "^\[" "$log"; then sleep 12; continue; fi
  break
done
rm -f "$log"
