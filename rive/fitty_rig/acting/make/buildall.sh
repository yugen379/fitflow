#!/bin/bash
# buildall.sh : rebuild every reaction (5 + 5 variants + poke) into scene.rml, then verify
cd "$(dirname "$0")/../.." || exit 1
[ "$NOREBUILD" = 1 ] || bash acting/rebuild.sh >/dev/null || { echo REBUILD FAIL; exit 1; }
for r in workout streak badge chest rank workout2 streak2 badge2 chest2 rank2 poke; do
  d=300; if [ $r = poke ]; then cp acting/poke.src acting/poke.k; MODE=seq node acting/feet.cjs poke >/dev/null && node acting/drag.cjs poke >/dev/null && node acting/squash.cjs poke >/dev/null && node acting/eyefix.cjs poke >/dev/null && node acting/inbetween.cjs poke >/dev/null && DUR=54 acting/apply.sh poke >/dev/null || { echo FAIL poke; exit 1; }; continue; fi
  MODE=seq node acting/feet.cjs $r >/dev/null && node acting/body.cjs $r >/dev/null && node acting/drag.cjs $r >/dev/null && node acting/squash.cjs $r >/dev/null && node acting/eyefix.cjs $r >/dev/null && node acting/camera.cjs $r >/dev/null && node acting/inbetween.cjs $r >/dev/null && DUR=$d acting/apply.sh $r >/dev/null || { echo "FAIL $r"; exit 1; }
done
rive . --verify 2>&1 | tail -1