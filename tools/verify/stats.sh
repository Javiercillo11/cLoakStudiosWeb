#!/usr/bin/env bash
# Luminancia media, saturación media/máxima y % de píxeles recortados (Y ≥ 250) de cada captura.
# Uso: tools/verify/stats.sh shots/x_*.jpg
for f in "$@"; do
  s=$(ffmpeg -loglevel error -i "$f" -vf "signalstats,metadata=print:file=-" -f null - | tr '\n' ' ')
  y=$(echo "$s" | grep -o "YAVG=[0-9.]*" | cut -d= -f2); ymin=$(echo "$s" | grep -o "YLOW=[0-9.]*" | cut -d= -f2); yhi=$(echo "$s" | grep -o "YHIGH=[0-9.]*" | cut -d= -f2)
  sa=$(echo "$s" | grep -o "SATAVG=[0-9.]*" | cut -d= -f2); sm=$(echo "$s" | grep -o "SATHIGH=[0-9.]*" | cut -d= -f2)
  clip=$(ffmpeg -loglevel error -i "$f" -vf "format=gray,lutyuv=y='if(gte(val,250),255,0)',signalstats,metadata=print:file=-" -f null - | grep -o "YAVG=[0-9.]*" | cut -d= -f2)
  printf "%-22s Y media %6.1f  p10 %5.0f  p90 %5.0f  sat media %4.1f  sat p90 %4.1f  recorte %5.2f %%\n" "$(basename $f)" "$y" "$ymin" "$yhi" "$sa" "$sm" "$(echo "$clip*100/255" | bc -l)"
done
