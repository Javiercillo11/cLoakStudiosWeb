#!/usr/bin/env bash
# Monta una hoja de contactos con las capturas de shots/<prefijo>_*.jpg  →  shots/<prefijo>_sheet.jpg
# Uso: tools/verify/sheet.sh <prefijo> [columnas=3] [ancho de celda=640]
set -e
cd "$(dirname "$0")/../.."
p="$1"; cols="${2:-3}"; w="${3:-640}"
n=$(ls shots/${p}_[0-9]*.jpg | wc -l)
rows=$(( (n + cols - 1) / cols ))
ffmpeg -y -loglevel error -pattern_type glob -i "shots/${p}_[0-9]*.jpg" -vf "scale=${w}:-1,tile=${cols}x${rows}:padding=4:color=black" -frames:v 1 -q:v 3 "shots/${p}_sheet.jpg"
echo "shots/${p}_sheet.jpg ($n capturas)"
