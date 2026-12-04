#!/usr/bin/env bash
# Render completo de los tres tramos, empaquetado para la web y máscaras de nube (movimiento de las nubes).
# Se puede interrumpir y relanzar: los fotogramas ya hechos se saltan.
#   tools/prerender/all.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
for c in cima ladera valle; do
  tools/prerender/chunks.sh full "$c" 2>&1 | grep --line-buffered -v WARNING
  node tools/prerender/pack.mjs "$c"
done
# máscaras al final (baratas): con ellas la nube se mueve aunque no se haga scroll
for c in cima ladera valle; do
  tools/prerender/chunks.sh mask "$c" 2>&1 | grep --line-buffered -v WARNING
  node tools/prerender/pack.mjs "$c"
done
echo "== todo listo"
