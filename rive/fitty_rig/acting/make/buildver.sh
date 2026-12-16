#!/bin/bash
# usage: buildver.sh <A|B|C|D> : key the legs for that version in all 5 reactions, verify, publish as demo/fitty_rig_<v>.riv
# C flips IK L (both knees bend the same way) for its build only; D hides the rig legs and shows leg step 0
# at rest for its build only. Both are put back afterwards (KEEP=1 leaves them, for local renders).
cd "$(dirname "$0")/../.." || exit 1
case $1 in A) M=mesh;; B) M=drawn;; C) M=turn;; D) M=seq;; *) echo "unknown version"; exit 1;; esac
IKL='<IKConstraint targetId="8:52" parentBoneCount="1" name'
IKLF='<IKConstraint targetId="8:52" parentBoneCount="1" invertDirection="true" name'
TR='rotation="1.4382" name="ThighR"'; TL='rotation="1.7033" name="ThighL"'
S0R='scaleY="0.461" originX="0.5" originY="0.07143" opacity="0" assetId="0:300" name="leg_s00_r"'
S0L='scaleY="0.461" originX="0.5" originY="0.07143" opacity="0" assetId="0:300" name="leg_s00_l"'
on()  { sed -i "s|$1|$2|" scene.rml; }
# a KEEP=1 run leaves its flags in the scene: refuse to build on top of them (they would be applied twice)
if grep -q 'invertDirection="true" name="IK L"\|opacity="0" rotation="1.[47]\|opacity="1" assetId="0:300"\|opacity="0" name="FootTgt' scene.rml; then
  echo "scene still has version flags from a KEEP=1 run: restore first"; exit 1; fi
# D also hides the old feet (they ride the foot targets, not the thigh bones)
FTR='y="405.2" name="FootTgtR"'; FTL='y="405.2" name="FootTgtL"'
FTRH='y="405.2" opacity="0" name="FootTgtR"'; FTLH='y="405.2" opacity="0" name="FootTgtL"'
[ "$1" = D ] && { on "$FTR" "$FTRH"; on "$FTL" "$FTLH"; }
for r in streak workout chest badge rank streak2 workout2 chest2 badge2 rank2; do MODE=$M node acting/feet.cjs $r >/dev/null && { [ "$1" != D ] || node acting/body.cjs $r; } && node acting/drag.cjs $r >/dev/null && node acting/squash.cjs $r >/dev/null && node acting/eyefix.cjs $r >/dev/null && node acting/camera.cjs $r >/dev/null && node acting/inbetween.cjs $r >/dev/null && acting/apply.sh $r >/dev/null || echo "FAIL $r"; done
cp acting/poke.src acting/poke.k && MODE=$M node acting/feet.cjs poke >/dev/null && node acting/drag.cjs poke >/dev/null && node acting/squash.cjs poke >/dev/null && node acting/eyefix.cjs poke >/dev/null && node acting/inbetween.cjs poke >/dev/null && DUR=54 acting/apply.sh poke >/dev/null || echo "FAIL poke"
[ "$1" = C ] && on "$IKL" "$IKLF"
if [ "$1" = D ]; then
  on "$TR" "${TR/rotation/opacity=\"0\" rotation}"; on "$TL" "${TL/rotation/opacity=\"0\" rotation}"
  on "$S0R" "${S0R/scaleY=\"0.461\"/scaleY=\"0.4549\"}"; on "${S0R/scaleY=\"0.461\"/scaleY=\"0.4549\"}" "${S0R/scaleY=\"0.461\"/scaleY=\"0.4549\"}"
  on "opacity=\"0\" assetId=\"0:300\" name=\"leg_s00_r\"" "opacity=\"1\" assetId=\"0:300\" name=\"leg_s00_r\""
  on "$S0L" "${S0L/scaleY=\"0.461\"/scaleY=\"0.4549\"}"
  on "opacity=\"0\" assetId=\"0:300\" name=\"leg_s00_l\"" "opacity=\"1\" assetId=\"0:300\" name=\"leg_s00_l\""
fi
rive . --verify 2>&1 | tail -1
rive inspect . --summary 2>&1 | grep -c '"severity": "error"' | sed 's/^/inspect errors: /'
O=../../public/animations/demo
rive . --publish --output-dir=$O 2>&1 | tail -1
cp $O/fitty_rig.riv $O/fitty_rig_$1.riv && ls -la $O/fitty_rig_$1.riv | awk '{print $5, $NF}'
if [ "$KEEP" != 1 ]; then
  [ "$1" = C ] && on "$IKLF" "$IKL"
  if [ "$1" = D ]; then
    on "$FTRH" "$FTR"; on "$FTLH" "$FTL"
    on "${TR/rotation/opacity=\"0\" rotation}" "$TR"; on "${TL/rotation/opacity=\"0\" rotation}" "$TL"
    on 'scaleY="0.4549" originX="0.5" originY="0.07143" opacity="1" assetId="0:300" name="leg_s00_r"' "$S0R"
    on 'scaleY="0.4549" originX="0.5" originY="0.07143" opacity="1" assetId="0:300" name="leg_s00_l"' "$S0L"
  fi
fi
echo "scene flags: IK-inverted $(grep -c invertDirection scene.rml), legs hidden $(grep -c 'opacity="0" rotation="1.[47]' scene.rml), step0 shown $(grep -c 'opacity="1" assetId="0:300"' scene.rml)"
