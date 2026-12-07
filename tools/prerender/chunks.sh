#!/usr/bin/env bash
# Renderiza los tramos prerrenderizados del recorrido (CHUNKS en src/world/journey.ts) por segmentos.
# Cada segmento es un Blender aparte con su propia cámara de troceado y, en ladera y valle, su propio recorte de
# montaña: solo la cara que ven esos fotogramas, a resolución completa (--crop-auto).
#
#   tools/prerender/chunks.sh full [cima|ladera|valle|fondo]   1080p, todos los fotogramas (se puede interrumpir: retoma)
#   tools/prerender/chunks.sh animatic [tramo]          baja calidad: 384×216, uno de cada 6
#   tools/prerender/chunks.sh mask [tramo]              máscaras de nube (480×270) para el movimiento de las nubes
#   tools/prerender/chunks.sh test [tramo]              un fotograma 1080p por tramo (tiempo y aspecto)
#
# Tramos (iguales que en la web):
#   cima   0,022–0,25  cada 0,0005: la cima y la bajada hasta dentro del mar de nubes (cambio dentro de la nube)
#   ladera 0,25–0,5    cada 0,0007: bajo el techo de nubes, que se abre desde el 40 % (como en main)
#   valle  0,5–0,78    cada 0,001 : laderas bajas y bosque, hasta un banco de niebla del valle
#   fondo  0,78–0,97   cada 0,001 : del banco de niebla al fondo del valle y la niebla del bucle (vuelve a la cima)
# Ladera y valle son un mismo render continuo (mismas nubes, luz y escena): entre ellos el cambio no se ve.
set -euo pipefail
cd "$(dirname "$0")/../.."
export WSL_INTEROP="${WSL_INTEROP:-/run/WSL/1_interop}"
mode="${1:-full}"; only="${2:-}"
node="node --no-warnings --experimental-transform-types"
M=media/prerender

[ -f $M/cima.json ] || $node tools/prerender/camera.mjs 0.022 0.25 457 $M/cima.json
[ -f $M/ladera.json ] || $node tools/prerender/camera.mjs 0.25 0.5 358 $M/ladera.json
[ -f $M/valle.json ] || $node tools/prerender/camera.mjs 0.5 0.78 281 $M/valle.json
[ -f $M/fondo.json ] || $node tools/prerender/camera.mjs 0.78 0.97 191 $M/fondo.json

case "$mode" in
  animatic) size=(--width 384 --height 216 --samples 8); stride=6; sfx=-animatic ;;
  # en la CPU: en la GPU (Arc) la escena de ladera y valle con las nubes como superficie se queda sin memoria
  mask) size=(--width 480 --height 270 --mask --device CPU); stride=1; sfx=-mask ;;
  test) size=(--width 1920 --height 1080 --samples 24); stride=1; sfx=-test ;;
  *) size=(--width 1920 --height 1080 --samples 24); stride=1; sfx="" ;;
esac

# Bancos seguros (los cambios de tramo con nube ocurren dentro de ella): la posición de la cámara al final de la
# cima (dentro del mar de nubes) y al final del valle (niebla del valle), en coordenadas de la web.
last() { node -e "const s=require('./$1').samples;console.log(s[s.length-1].pos.map(v=>v.toFixed(1)).join(';'))"; }
BANKS="mar:$(last $M/cima.json),valle:$(last $M/valle.json)"
# Ladera y valle: el mar de nubes se abre como coverSea en la web (src/world/Clouds.ts) y la luz pasa de cielo
# cubierto (bajo el mar cerrado) al sol.
SCENE=(--cloud-radius 25000 --volume-bounces 4 --samples 16 --noise 0.05 --no-sea-shadow --open-keys "0.395:1,0.43:0.52,0.47:0.26" --sun-keys "0.395:0,0.47:1"
       --valley-fog --valley-cover 0.4 --forest --banks "$BANKS")

# segmento: tramo primero último extra...
run() {
  local name=$1 first=$2 last=$3; shift 3
  local dice=$(( (first + last) / 2 ))
  local out=$M/$([ "$name" = cima ] && echo frames || echo "$name")$sfx
  # Máscaras solo con el mar de nubes cerrado: abierto, la máscara pinta como nube la losa aplanada (cielo y valle
  # saldrían negros) y cada fotograma rehace el mar entero. La web usa las máscaras que haya al principio del tramo.
  if [ "$mode" = mask ] && [ "$name" != cima ]; then
    local shut=$(node -e "const s=require('./$M/$name.json').samples;const i=s.findIndex(x=>x.p>=0.395);console.log((i<0?s.length:i)-1)")
    [ "$last" -le "$shut" ] || last=$shut
  fi
  local f0=$(( (first + stride - 1) / stride * stride ))
  [ "$f0" -le "$last" ] || return 0
  local frames="$f0-$last:$stride"
  [ "$mode" = test ] && frames="$dice"
  echo "== $name $first–$last (troceado en $dice)"
  tools/prerender/render.sh --camera "$M/$name.json" --out "$out" --frames "$frames" \
    --dice-frame "$dice" --skip-existing "${size[@]}" "$@" < /dev/null
}
segments() { local n=$1 w=$2 a=0 b; while [ $a -lt $n ]; do b=$(( a + w - 1 )); [ $b -ge $n ] && b=$(( n - 1 )); echo "$a $b"; a=$(( b + 1 )); done; }

if [ -z "$only" ] || [ "$only" = cima ]; then
  # 0–140 con el recorte original (la cima de cerca); después uno mayor (la cámara se aleja)
  if [ "$mode" != test ]; then run cima 0 140; fi
  # (recorte con detalle completo mientras la cima está cerca; al alejarse, celdas de 4,9 m: el relieve fino lo pone
  # el desplazamiento por micropolígonos)
  for seg in "141 220" "221 300"; do run cima $seg --crop 1800; if [ "$mode" = test ]; then break; fi; done
  if [ "$mode" != test ]; then for seg in "301 380" "381 456"; do run cima $seg --crop 2400 --step 2; done; fi
fi
# Ladera, valle y fondo: solo el relieve y el bosque, sin nubes ni niebla del valle y con el cielo transparente. El cielo,
# las nubes y la niebla los pone la web en tiempo real encima (como en main). Las nubes de Blender dejaban paredes:
# los bancos de la niebla del valle alrededor de la cámara y bordes rectos de las capas altas en el cielo.
CLEAR=(); skip=0
for a in "${SCENE[@]}"; do
  if [ $skip -gt 0 ]; then skip=$((skip - 1)); continue; fi
  case "$a" in --valley-fog) continue ;; --valley-cover) skip=1; continue ;; esac
  CLEAR+=("$a")
done
CLEAR+=(--clouds none --transparent)
if [ -z "$only" ] || [ "$only" = ladera ]; then
  while read -r a b; do run ladera $a $b --crop 3400 --step 2 --dice 2 --base-step 2 --crop-auto "${CLEAR[@]}"; if [ "$mode" = test ]; then break; fi; done < <(segments 358 40)
fi
if [ -z "$only" ] || [ "$only" = valle ]; then
  while read -r a b; do run valle $a $b --crop 3400 --step 2 --dice 2 --base-step 2 --crop-auto "${CLEAR[@]}"; if [ "$mode" = test ]; then break; fi; done < <(segments 281 40)
fi
if [ -z "$only" ] || [ "$only" = fondo ]; then
  # La cámara baja al fondo del valle, fuera del recorte: relieve grueso a resolución completa y bosque a su alrededor.
  while read -r a b; do run fondo $a $b --crop 3400 --step 2 --dice 2 --base-step 1 --forest-near 2500 --crop-auto "${CLEAR[@]}"; if [ "$mode" = test ]; then break; fi; done < <(segments 191 40)
fi
# Animación del formulario (solo si se pide: chunks.sh full form): de la estación de contacto a la panorámica.
# Más ancha que 16:9 (2340 px): en pantallas anchas la web desplaza el encuadre a la derecha (FORM_TURN).
# (uso: tools/prerender/chunks.sh full form; no entra en «todos»)
if [ "$only" = form ]; then
  [ -f $M/form.json ] || $node tools/prerender/formcam.mjs 72 $M/form.json
  while read -r a b; do run form $a $b --width 2340 --crop 3400 --step 2 --dice 2 --base-step 1 --forest-near 2500 --crop-auto "${CLEAR[@]}"; if [ "$mode" = test ]; then break; fi; done < <(segments 72 36)
fi
echo "== fin"
