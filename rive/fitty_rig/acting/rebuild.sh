#!/bin/bash
# rebuild.sh : the ONE way to rebuild the reaction keys (goal 2026-12-16). Passes are not all idempotent across timing changes,
# so always start from the committed round-19 keys (0148865 = 354dde0 keys + closeup.cjs at 300 frames) and apply in order.
cd "$(dirname "$0")/.." || exit 1
git checkout 0148865 -- acting/streak.k acting/chest.k acting/badge.k acting/rank.k acting/workout.k || exit 1
for p in variants heads visor $EXTRA; do node acting/$p.cjs || exit 1; done