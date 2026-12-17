#!/bin/bash
# eyeshots.sh <rig dir> <out dir> (job 4): full-size screenshots of the eye-light test frames that acting/eyelight.cjs measures,
# with the D-version display flags toggled on for the render and put back afterwards (as wsheet.sh). Heavy: run under heavy.ps1.
# Frames (60 fps): per reaction a neutral frame N, a wide-beat frame W, a happy-beat frame H
# and a between-beats frame B (the FRAMES table is shared with eyelight.cjs). MOOD=<n> sets the app's mood number first (the win
# screens pass 2 happy, 6 determined, 8 proud), to show the reaction's eye acting wins over the mood.
D=$(cd "$(dirname "$0")/.." && pwd -W); R=$1; O=$2; mkdir -p "$O"; cd "$R" || exit 1
FR=$(node -e "console.log(Object.entries(require('$D/eyelight.cjs').FRAMES).map(([r,v])=>r+':'+v.join(',')).join(' '))")
on() { sed -i "s|$1|$2|" scene.rml; }
on 'y="405.2" name="FootTgtR"' 'y="405.2" opacity="0" name="FootTgtR"'; on 'y="405.2" name="FootTgtL"' 'y="405.2" opacity="0" name="FootTgtL"'
on 'rotation="1.4382" name="ThighR"' 'opacity="0" rotation="1.4382" name="ThighR"'; on 'rotation="1.7033" name="ThighL"' 'opacity="0" rotation="1.7033" name="ThighL"'
sed -i 's/scaleY="0.461" originX="0.5" originY="0.07143" opacity="0" assetId="0:300"/scaleY="0.4549" originX="0.5" originY="0.07143" opacity="1" assetId="0:300"/' scene.rml
for e in $FR; do r=${e%%:*}; fl=$(echo ${e#*:} | tr ',' '\n' | sort -n | tr '\n' ' ')
  { [ -n "$MOOD" ] && echo "data mood=$MOOD"; echo "advance 1s"; echo "data react-$r=true"; last=0
    for f in $fl; do d=$((f-last)); [ $d -gt 0 ] && echo "advance $(node -e "console.log(($d/60).toFixed(6))")s"; echo "screenshot $O/$r-$f.png"; last=$f; done; echo quit; } | rive . --commands 2>&1 | grep -i ' error ' | head -3
done
sed -i 's/ opacity="0" rotation="1.4382" name="ThighR"/ rotation="1.4382" name="ThighR"/; s/ opacity="0" rotation="1.7033" name="ThighL"/ rotation="1.7033" name="ThighL"/' scene.rml
sed -i 's/y="405.2" opacity="0" name="FootTgt/y="405.2" name="FootTgt/' scene.rml
sed -i 's/scaleY="0.4549" originX="0.5" originY="0.07143" opacity="1" assetId="0:300"/scaleY="0.461" originX="0.5" originY="0.07143" opacity="0" assetId="0:300"/' scene.rml
echo "eyeshots: $(ls $O | wc -l) frames, flags left: $(grep -c 'opacity="0" rotation="1.[47]\|opacity="0" name="FootTgt\|opacity="1" assetId="0:300"' scene.rml)"
