#!/bin/bash
# rsheet.sh <reaction> : rebuild only that reaction for D (feet + body + heads + apply), render a judge-style
# 4 fps sheet (20 frames, 180 px wide) to $S/rsheet_<reaction>.png, put the scene flags back
S=${S:-$(pwd)/tmp/sheets}; mkdir -p $S
FF=${FF:-ffmpeg}
cd "$(dirname "$0")/../.." || exit 1
r=$1
[ "$SKIP" = 1 ] || MODE=seq node acting/feet.cjs $r >/dev/null && node acting/body.cjs $r && node acting/drag.cjs $r >/dev/null && node acting/squash.cjs $r >/dev/null && node acting/eyefix.cjs $r >/dev/null && node acting/camera.cjs $r >/dev/null && node acting/inbetween.cjs $r >/dev/null && acting/apply.sh $r >/dev/null || { echo FAIL; exit 1; }
on() { sed -i "s|$1|$2|" scene.rml; }
on 'y="405.2" name="FootTgtR"' 'y="405.2" opacity="0" name="FootTgtR"'; on 'y="405.2" name="FootTgtL"' 'y="405.2" opacity="0" name="FootTgtL"'
on 'rotation="1.4382" name="ThighR"' 'opacity="0" rotation="1.4382" name="ThighR"'; on 'rotation="1.7033" name="ThighL"' 'opacity="0" rotation="1.7033" name="ThighL"'
sed -i 's/scaleY="0.461" originX="0.5" originY="0.07143" opacity="0" assetId="0:300"/scaleY="0.4549" originX="0.5" originY="0.07143" opacity="1" assetId="0:300"/' scene.rml
mkdir -p tmp/strip; rm -f tmp/strip/r-*.png
{ echo "advance 1s"; echo "data react-$r=true"; [ -n "$T0" ] && echo "advance ${T0}s"
  for i in $(seq -f %02g 0 $((${N:-20}-1))); do echo "screenshot tmp/strip/r-$i.png"; echo "advance ${DT:-0.25}s"; done; echo quit; } | rive . --commands 2>&1 | grep -i ' error ' | head -3
$FF -y -loglevel error -framerate ${FR:-15} -i tmp/strip/r-%02d.png -vf "scale=${W:-180}:-1,drawtext=text='%{pts\:hms}':x=4:y=4:fontsize=14:fontcolor=yellow:box=1:boxcolor=black,tile=${TILE:-10x2}" -frames:v 1 $S/${OUT:-rsheet_$r}.png && echo sheet ok
sed -i 's/ opacity="0" rotation="1.4382" name="ThighR"/ rotation="1.4382" name="ThighR"/; s/ opacity="0" rotation="1.7033" name="ThighL"/ rotation="1.7033" name="ThighL"/' scene.rml
sed -i 's/y="405.2" opacity="0" name="FootTgt/y="405.2" name="FootTgt/' scene.rml
sed -i 's/scaleY="0.4549" originX="0.5" originY="0.07143" opacity="1" assetId="0:300"/scaleY="0.461" originX="0.5" originY="0.07143" opacity="0" assetId="0:300"/' scene.rml
echo "flags left: $(grep -c 'opacity="0" rotation="1.[47]\|opacity="0" name="FootTgt\|opacity="1" assetId="0:300"' scene.rml)"
