#!/bin/bash
# usage: strip.sh <trigger> -> tmp/strip/<trigger>.png (12 frames: 0.1 s then every 0.25 s)
T=$1; rm -f tmp/strip/$T-*.png
{ echo "advance 1s"; echo "data $T=true"; echo "advance 0.1s"; echo "screenshot tmp/strip/$T-00.png"
  for i in 01 02 03 04 05 06 07 08 09 10 11; do echo "advance 0.25s"; echo "screenshot tmp/strip/$T-$i.png"; done; echo quit; } | rive . --commands >/dev/null 2>&1
C:/Users/Yugentiran/AppData/Local/Temp/claude/s/671263973806/scratchpad/judge/ffmpeg.exe -y -loglevel error -i tmp/strip/$T-%02d.png -vf "crop=480:600:0:40,scale=200:-1,tile=6x2" tmp/strip/$T.png && echo tmp/strip/$T.png
